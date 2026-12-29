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
import { isDeepStrictEqual } from 'node:util'
import { audit, db, type Tx } from '../../db'
import { minute } from '../../jobs/state'
import { report, range, today, type Filters } from './reports'

const day = 86400000

// Coalesce receipts and cost corrections by business day, including commits crossing midnight.
export async function refreshEdition(tx: Tx, date: Date) {
  const kind = 'edition:day:' + today(date)
  await tx.job.upsert({
    where: { kind },
    create: { kind, result: [date.toISOString()] },
    update: { state: 'QUEUED', due: new Date() },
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
  @Interval(minute)
  async tick() {
    const at = new Date()
    const boundary = +range({}, today(at))!.gte
    await db.$transaction(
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
        const jobs = await tx.job.findMany({
          where: { kind: { startsWith: 'edition:' }, state: 'QUEUED' },
          take: 20,
          orderBy: { due: 'asc' },
        })
        for (const job of jobs)
          for (const value of job.result as string[])
            includeDay(+range({}, today(new Date(value)))!.gte)
        for (const [key, to] of periods)
          await publish(tx, key.replace('week:', ''), to, at)
        if (jobs.length)
          await tx.job.updateMany({
            where: { kind: { in: jobs.map((j) => j.kind) } },
            data: { state: 'DONE' },
          })
      },
      { isolationLevel: 'RepeatableRead', timeout: 60000 },
    )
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
