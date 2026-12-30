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
  await tx.job.upsert({
    where: { kind },
    create: { kind, result: [date.toISOString()] },
    update: { run: randomUUID(), state: 'QUEUED', due: new Date() },
  })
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
    const currentDay = today(at)
    const boundary = +range({}, currentDay)!.gte
    // Claim before taking the report snapshot. Interrupted runs are safe to replay.
    // Settlement jobs use numeric IDs and can refer to multiple closed days.
    const jobs = await db.$queryRaw<{ run: string; result: string[] }[]>`
      WITH batch AS (
        SELECT kind FROM "Job"
        WHERE state IN ('QUEUED', 'RUNNING') AND kind LIKE 'edition:%'
          AND (kind NOT LIKE 'edition:day:%' OR kind < ${'edition:day:' + currentDay})
        ORDER BY due, kind LIMIT 20 FOR UPDATE SKIP LOCKED
      )
      UPDATE "Job" AS j SET state = 'RUNNING'
      FROM batch WHERE j.kind = batch.kind
      RETURNING j.run, j.result`
    const published = await db.$transaction(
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
    // A refresh during publication has a new run, even within the same millisecond.
    if (published && jobs.length)
      await db.job.updateMany({
        where: { state: 'RUNNING', run: { in: jobs.map((job) => job.run) } },
        data: { state: 'DONE' },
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
