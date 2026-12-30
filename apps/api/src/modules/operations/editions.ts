import {
  BadRequestException,
  Controller,
  Get,
  Injectable,
  Param,
  ParseIntPipe,
  Query,
} from '@nestjs/common'
import { Interval } from '@nestjs/schedule'
import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { audit, db, type Tx } from '../../db'
import { minute } from '../../jobs/state'
import { report, range, today, type Filters } from './reports'

const day = 86400000

// Coalesce financial events by business day, including commits crossing midnight.
export async function refreshEdition(tx: Tx, date: Date) {
  const kind = 'edition:day:' + today(date)
  // Writers can share a queued day. The scheduler skips it until they commit.
  const queued = await tx.$queryRaw<{ kind: string }[]>`
    SELECT kind FROM "Job" WHERE kind = ${kind} AND state = 'QUEUED' FOR SHARE`
  if (queued.length) return
  await tx.$executeRaw`
    INSERT INTO "Job" (kind,run,result,due)
    VALUES (${kind},${randomUUID()},${JSON.stringify([date.toISOString()])}::jsonb,timezone('UTC',statement_timestamp()))
    ON CONFLICT (kind) DO UPDATE SET run=excluded.run, state='QUEUED',
      due=excluded.due, lease=NULL, until=NULL
    WHERE "Job".state NOT IN ('FAILED','QUEUED')`
}

async function publish(tx: Tx, startDay: string, endDay: string, at: Date) {
  const last = await tx.reportEdition.findFirst({
    where: { startDay, endDay },
    orderBy: { revision: 'desc' },
  })
  const { totals, estimated, feeDifference } = await report(
    tx,
    { from: startDay, to: endDay },
    at,
  )
  const { cases: _, ...amounts } = totals
  const summary = {
    ...Object.fromEntries(
      Object.entries(amounts).map(([k, v]) => [
        k,
        v === null ? null : String(v),
      ]),
    ),
    estimatedContribution: estimated,
    feeDifference: String(feeDifference),
  }
  if (isDeepStrictEqual(last?.summary, summary)) return
  const revision = (last?.revision ?? 0) + 1
  const entry = await tx.reportEdition.create({
    data: { startDay, endDay, at, revision, summary },
  })
  await audit(tx, 'scheduler', 'REPORT_EDITION', String(entry.id), {
    startDay,
    endDay,
    revision,
    previous: last?.id ?? null,
  })
}

@Injectable()
export class Editions {
  private running = false

  @Interval(minute)
  async tick() {
    // An empty concurrent batch must not take the publication lock first.
    if (this.running) return
    this.running = true
    try {
      await this.processBatch()
    } finally {
      this.running = false
    }
  }

  private async processBatch() {
    const at = new Date()
    const lease = randomUUID()
    const currentDay = today(at)
    const boundary = +range({}, currentDay)!.gte
    // Claim before taking the report snapshot. Interrupted runs are safe to replay.
    // Settlement jobs use numeric IDs and can refer to multiple closed days.
    const jobs = await db.$queryRaw<{ run: string; result: string[] }[]>`
      WITH candidates AS (
        SELECT kind, attempts, due FROM "Job"
        WHERE state IN ('QUEUED', 'RUNNING') AND kind LIKE 'edition:%'
          AND (until IS NULL OR until <= timezone('UTC', statement_timestamp()))
          AND (kind NOT LIKE 'edition:day:%' OR kind < ${'edition:day:' + currentDay})
        ORDER BY due, kind LIMIT 20 FOR UPDATE SKIP LOCKED
      ), batch AS (
        SELECT kind FROM candidates
        WHERE attempts=0 OR kind=(SELECT kind FROM candidates ORDER BY due,kind LIMIT 1)
        ORDER BY due,kind
        LIMIT CASE WHEN (SELECT attempts FROM candidates ORDER BY due,kind LIMIT 1)>0 THEN 1
          WHEN EXISTS (SELECT 1 FROM "Job" WHERE state='QUEUED' AND (kind LIKE 'pay:%' OR kind LIKE 'event:%')
             AND due <= timezone('UTC',statement_timestamp()) - interval '30 seconds') THEN 10
          ELSE 20 END
      )
      UPDATE "Job" AS j SET state = 'RUNNING', lease=${lease},
        until=timezone('UTC',statement_timestamp()) + interval '90 seconds'
      FROM batch WHERE j.kind = batch.kind
      RETURNING j.run, j.result`
    const claimed = {
      state: 'RUNNING',
      lease,
      run: { in: jobs.map((job) => job.run) },
    }
    const published = await db
      .$transaction(
        async (tx) => {
          const [lock] = await tx.$queryRaw<
            { available: boolean }[]
          >`SELECT pg_try_advisory_xact_lock(782905) AS available`
          if (!lock?.available) return
          const last = await tx.job.findFirst({
            where: { kind: { startsWith: 'close:' } },
            orderBy: { kind: 'desc' },
          })
          const end = last ? +range({}, last.kind.slice(6))!.lt : boundary - day
          const periods = new Map<string, string>()
          function includeDay(time: number, weeklyOnly = false) {
            const date = today(new Date(time))
            if (time >= boundary) return
            if (!weeklyOnly) periods.set(date, date)
            const monday = time - ((new Date(date).getUTCDay() + 6) % 7) * day
            if (monday + 7 * day <= boundary)
              periods.set(
                'week:' + today(new Date(monday)),
                today(new Date(monday + 6 * day)),
              )
          }
          if (end < boundary) {
            includeDay(end)
            if (!last && periods.size === 1) includeDay(end - 7 * day, true)
            await tx.job.create({
              data: { kind: 'close:' + today(new Date(end)), state: 'DONE' },
            })
          }
          for (const job of jobs)
            for (const value of job.result)
              includeDay(+range({}, today(new Date(value)))!.gte)
          for (const [key, to] of periods)
            await publish(tx, key.replace('week:', ''), to, at)
          return true
        },
        { isolationLevel: 'RepeatableRead', timeout: 60000 },
      )
      .catch(async (error) => {
        // Retry a failed batch one job at a time before quarantining any member.
        if (jobs.length)
          await db.$transaction(async (tx) => {
            const failed =
              jobs.length === 1
                ? await tx.job.updateMany({
                    where: { ...claimed, attempts: { gte: 4 } },
                    data: {
                      state: 'FAILED',
                      attempts: { increment: 1 },
                      lease: null,
                      until: null,
                    },
                  })
                : null
            if (failed?.count)
              await audit(tx, 'scheduler', 'EDITION_FAILED', jobs[0].run)
            else
              await tx.job.updateMany({
                where: claimed,
                data: {
                  attempts: { increment: 1 },
                  due: new Date(),
                  lease: null,
                  until: null,
                },
              })
          })
        throw error
      })
    // A refresh during publication has a new run, even within the same millisecond.
    if (jobs.length)
      await db.job.updateMany({
        where: claimed,
        data: {
          lease: null,
          until: null,
          ...(published ? { state: 'DONE', attempts: 0 } : {}),
        },
      })
  }
}

@Controller('admin/reports/editions')
export class Archive {
  @Get() list(@Query() q: Filters) {
    if (
      q.before !== undefined &&
      (typeof q.before !== 'string' ||
        !/^[1-9]\d{0,9}$/.test(q.before) ||
        Number(q.before) > 2147483647)
    )
      throw new BadRequestException()
    return db.reportEdition.findMany({
      where: { id: q.before ? { lt: Number(q.before) } : undefined },
      orderBy: { id: 'desc' },
      take: 30,
    })
  }
  @Get(':id') download(@Param('id', ParseIntPipe) id: number) {
    if (id < 1 || id > 2147483647) throw new BadRequestException()
    return db.reportEdition.findUniqueOrThrow({ where: { id } })
  }
}
