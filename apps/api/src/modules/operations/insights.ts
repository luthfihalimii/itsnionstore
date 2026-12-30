import { dashboard } from './suppliers'
import { Controller, Get } from '@nestjs/common'
import { db } from '../../db'
import { balance } from '../catalog/rules'
import { range, today } from './reports'

const day = 86400000
const hour = day / 24
type Usage = { at: Date; cost: bigint | null }

export function forecast(rows: Usage[], at: Date, effective: bigint | null) {
  const end = +range({}, today(at))!.gte
  const days = Array.from({ length: 28 }, (_, i) => ({
    start: end - (28 - i) * day,
    hours: Array<bigint>(24).fill(0n),
    total: 0n,
  }))
  if (effective === null)
    return { reason: 'Saldo belum terverifikasi atau sudah usang.' }
  for (const row of rows) {
    if (row.cost === null) return { reason: 'Modal pengiriman belum lengkap.' }
    const offset = +row.at - days[0]!.start
    const bucket = days[Math.floor(offset / day)]!
    bucket.hours[Math.floor(offset / hour) % 24]! += row.cost
    bucket.total += row.cost
  }
  const history = days.slice(days.findIndex((d) => d.total > 0n))
  if (history.filter((d) => d.total > 0n).length < 8)
    return {
      reason:
        'Perlu minimal delapan hari dengan penggunaan saldo dalam 28 hari terakhir.',
    }
  const weekend = (time: number) =>
    [0, 6].includes(new Date(time + 7 * hour).getUTCDay())
  const peers = (time: number, source: typeof history) => {
    const similar = source.filter((d) => weekend(time) === weekend(d.start))
    return similar.length >= 4 ? similar : source
  }
  const average = (values: bigint[]) =>
    values.reduce((sum, v) => sum + v, 0n) / BigInt(values.length)
  const yesterday = history[history.length - 1]!
  const predicted = average(
    peers(yesterday.start, history.slice(0, -1)).map((d) => d.total),
  )
  const sample = peers(end, history)
  const totals = sample
    .map((d) => d.total)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  const hourly = sample[0]!.hours.map((_, i) =>
    average(sample.map((d) => d.hours[i]!)),
  )
  let left = effective
  let depletedAt: Date | null = left <= 0n ? at : null
  // Estimate only to the end of each hour, using the remaining fraction of the first hour.
  for (let t = +at; !depletedAt && t < end + 28 * day;) {
    const next = (Math.floor(t / hour) + 1) * hour
    const i = new Date(t + 7 * hour).getUTCHours()
    left -=
      (average(peers(t, history).map((d) => d.hours[i]!)) * BigInt(next - t)) /
      BigInt(hour)
    if (left <= 0n) depletedAt = new Date(next)
    t = next
  }
  return {
    days: sample.length,
    group:
      sample === history
        ? 'Semua hari'
        : weekend(end)
          ? 'Akhir pekan'
          : 'Hari kerja',
    daily: average(totals),
    hourly,
    low: totals[0],
    high: totals[totals.length - 1],
    depletedAt,
    predicted,
    actual: yesterday.total,
    error: yesterday.total - predicted,
  }
}

@Controller('admin/reports')
export class Insights {
  @Get('supplier-overview') overview() {
    return db.$transaction(dashboard, { isolationLevel: 'RepeatableRead' })
  }

  @Get('customers') async cohorts() {
    const at = new Date()
    const rows = await db.$queryRaw`
      WITH ranked AS (
        SELECT o."customerId" IS NULL AS guest, d.finished,
          row_number() OVER w AS n, lead(d.finished) OVER w AS next
        FROM "Order" o JOIN "Delivery" d ON d."orderId"=o.id
        WHERE o."paymentStatus"='PAID' AND o."fulfillmentStatus"='SUCCESS' AND o.supplier='digiflazz' AND d.finished<=${at.toISOString()}::timestamp
        WINDOW w AS (PARTITION BY o."customerId" IS NULL, coalesce(o."customerId",o."guestId") ORDER BY d.finished,o.id)
      )
      SELECT to_char(finished+interval '7 hours','YYYY-MM') AS month, guest,
        count(*)::int AS total,
        count(*) FILTER (WHERE finished+interval '30 days'<=${at.toISOString()}::timestamp)::int AS eligible,
        count(*) FILTER (WHERE finished+interval '30 days'<=${at.toISOString()}::timestamp AND next<=finished+interval '30 days')::int AS "returning"
      FROM ranked WHERE n=1 GROUP BY 1,2 ORDER BY 1 DESC,2`
    return { at, rows }
  }

  @Get('deposit') deposit() {
    const at = new Date()
    const end = range({}, today(at))!.gte
    const start = new Date(+end - 28 * day)
    return db.$transaction(
      async (tx) => {
        const funds = await balance(tx)
        const rows = await tx.$queryRaw<Usage[]>`
        WITH usage AS (
          SELECT d.finished,d."actualCost" AS cost FROM "Delivery" d JOIN "Order" o ON o.id=d."orderId"
          WHERE d.finished>=${start.toISOString()}::timestamp AND d.finished<${end.toISOString()}::timestamp AND o."fulfillmentStatus"='SUCCESS'
          AND NOT EXISTS (SELECT 1 FROM "OrderLine" l WHERE l."orderId"=o.id)
          UNION ALL
          SELECT finished,"actualCost" FROM "OrderLine" WHERE status='SUCCESS' AND finished>=${start.toISOString()}::timestamp AND finished<${end.toISOString()}::timestamp
        )
        SELECT date_trunc('hour',finished) AS at,
          CASE WHEN count(*)=count(cost) THEN sum(cost)::bigint END AS cost
        FROM usage GROUP BY 1 ORDER BY 1`
        return {
          at,
          observed: funds.observed,
          effective: funds.effective,
          through: today(new Date(+end - 1)),
          ...forecast(rows, at, funds.valid ? funds.effective : null),
        }
      },
      { isolationLevel: 'RepeatableRead' },
    )
  }
}
