import { BadRequestException, Controller, Get, Query } from '@nestjs/common'
import { db, type Tx } from '../../db'
import { Prisma } from '@prisma/client'
import { bills, fixture } from '../catalog/provider'
import {
  contribution,
  costs,
  range,
  sales,
  today,
  type Filters,
} from './reports'

function period(q: Filters, at: Date) {
  const dates = range(q, today(at))!
  if (+dates.lt - +dates.gte > 92 * 86400000)
    throw new BadRequestException('Pilih rentang hingga 92 hari.')
  return dates
}

export async function performanceRows(
  samples: Prisma.Sql,
  at: Date,
  byProvider = false,
  includeSupplier: boolean | 'account' = false,
  tx: Tx = db,
) {
  const providers = Object.fromEntries(bills.map((b) => [b.code, b.brand]))
  const simulation = fixture()
  const supplierGroup =
    includeSupplier === 'account'
      ? Prisma.sql`supplier`
      : Prisma.sql`CASE WHEN ${includeSupplier ? Prisma.sql`supplier='nusademo'` : Prisma.sql`false`} THEN 'Nusa Demo'
                  WHEN ${simulation} THEN coalesce(${JSON.stringify(providers)}::jsonb ->> sku, 'Simulasi')
                  ELSE 'DigiFlazz' END`
  return tx.$queryRaw<
    {
      supplier: string
      sku: string | null
      count: number
      success: number
      failed: number
      pending: number
      oldestMs: number
      p95Ms: number | null
      avgMs: number | null
      recent: boolean[]
      timed: number
      causes: Record<string, number>
      latest: Date
    }[]
  >(Prisma.sql`
    WITH samples AS (${samples}), grouped AS (
      SELECT ${supplierGroup} AS supplier,
             CASE WHEN ${byProvider} THEN '' ELSE sku END AS code,
             started, finished, status, ARRAY(SELECT DISTINCT unnest(reasons)) AS reasons,
             CASE WHEN finished >= started THEN extract(epoch FROM finished-started)*1000 END AS duration
      FROM samples
    ), counts AS (
      SELECT supplier, code, reason, count(*) AS n FROM grouped
      CROSS JOIN LATERAL unnest(reasons) AS reason GROUP BY 1,2,3
    ), causes AS (
      SELECT supplier, code, jsonb_object_agg(reason,n) AS reasons FROM counts GROUP BY 1,2
    ), stats AS (
      SELECT supplier, code, max(started) AS latest, count(*)::int AS count,
        count(*) FILTER (WHERE finished IS NOT NULL AND status='SUCCESS')::int AS success,
        count(*) FILTER (WHERE finished IS NOT NULL AND status<>'SUCCESS')::int AS failed,
        count(*) FILTER (WHERE finished IS NULL)::int AS pending,
        greatest(0,extract(epoch FROM ${at.toISOString()}::timestamp - min(started) FILTER (WHERE finished IS NULL))*1000)::float8 AS "oldestMs",
        percentile_disc(0.95) WITHIN GROUP (ORDER BY duration)::float8 AS "p95Ms",
        avg(duration)::float8 AS "avgMs",
        coalesce((array_agg(status='SUCCESS' ORDER BY finished DESC, started DESC, status)
          FILTER (WHERE finished IS NOT NULL AND (status='SUCCESS' OR 'SUPPLIER_FAILED'=ANY(reasons))))[1:5], '{}') AS recent,
        count(duration)::int AS timed FROM grouped GROUP BY 1,2
    )
    SELECT supplier, latest, count, success, failed, pending, "oldestMs", "p95Ms", "avgMs", recent, timed, nullif(code,'') AS sku, coalesce(reasons,'{}'::jsonb) AS causes
    FROM stats LEFT JOIN causes USING(supplier,code) ORDER BY latest DESC, supplier, code
  `)
}

export function deliverySamples(started: { gte: Date; lt: Date }) {
  return Prisma.sql`
      SELECT o.supplier, d.started, s.finished, s.sku, s.status,
        ARRAY(SELECT r.reason FROM "Review" r WHERE r."orderId"=o.id
          AND r.reason IN ('CHECK_BLOCKED','DELIVERY_PENDING','SUPPLIER_MISMATCH',
            'CONFLICTING_RESULT','MISSING_RESULT','SUPPLIER_COST'))
        || CASE WHEN s.status='FAILED' THEN ARRAY[CASE
          WHEN s.sku IN (${Prisma.join(bills.map((b) => b.code))}) THEN 'BILL_CHANGED'
          WHEN s.failure IS NULL THEN 'FAILURE_UNREVIEWED'
          WHEN s.failure THEN 'SUPPLIER_FAILED' ELSE 'INPUT_ERROR' END]
          ELSE ARRAY[]::text[] END AS reasons
      FROM "Delivery" d JOIN "Order" o ON o.id=d."orderId"
      LEFT JOIN "OrderLine" l ON l."orderId"=o.id
      CROSS JOIN LATERAL (SELECT coalesce(l."supplierCode",o."supplierCode") AS sku,
        coalesce(l.status,o."fulfillmentStatus") AS status,
        CASE WHEN l.ref IS NULL THEN d.finished ELSE l.finished END AS finished,
        CASE WHEN l.ref IS NULL THEN d."supplierFailure" ELSE l."supplierFailure" END AS failure) s
      WHERE d.started>=${started.gte.toISOString()}::timestamp AND d.started<${started.lt.toISOString()}::timestamp
      UNION ALL
      SELECT initial, "switchedAt", "switchedAt", 'GAME170', 'FAILED', ARRAY['SUPPLIER_FAILED']
      FROM "SupplierRoute" WHERE "rejectedRef" IS NOT NULL
      AND "switchedAt">=${started.gte.toISOString()}::timestamp AND "switchedAt"<${started.lt.toISOString()}::timestamp
    `
}

function totals() {
  return {
    count: 0,
    sales: 0n,
    discount: 0n,
    cost: 0n as bigint | null,
    actualFee: 0n,
    estimatedFee: 0n,
    estimated: false,
    commission: 0n,
    contribution: 0n as bigint | null,
  }
}
type Detail = Omit<ReturnType<typeof totals>, 'count'> & {
  invoice: string
  sku: string
  at: Date
}

@Controller('admin/reports')
export class Analytics {
  @Get('suppliers') async suppliers(@Query() q: Filters) {
    const at = new Date()
    const started = period(q, at)
    if (q.group && !['supplier', 'provider'].includes(q.group))
      throw new BadRequestException()
    const samples = deliverySamples(started)
    const rows = await performanceRows(
      samples,
      at,
      q.group === 'provider',
      true,
    )
    return { at, latest: rows[0]?.latest ?? null, rows }
  }

  @Get('contribution') async byProduct(@Query() q: Filters) {
    const at = new Date()
    const dates = period(q, at)
    const group = q.group || 'sku'
    if (
      group !== 'sku' &&
      group !== 'category' &&
      group !== 'channel' &&
      group !== 'campaign'
    )
      throw new BadRequestException()
    const previous = new Date(+dates.gte - (+dates.lt - +dates.gte))
    const orders = await db.$transaction(
      (tx) =>
        tx.order.findMany({
          where: {
            fulfillmentStatus: { in: ['SUCCESS', 'PARTIAL'] },
            delivery: { finished: { gte: previous, lt: dates.lt } },
          },
          select: {
            ...costs,
            invoice: true,
            supplierCode: true,
            discount: true,
            category: true,
            campaign: true,
          },
          orderBy: { delivery: { finished: 'desc' } },
        }),
      { isolationLevel: 'RepeatableRead' },
    )
    const rows = new Map<
      string,
      {
        current: ReturnType<typeof totals>
        previous: ReturnType<typeof totals>
      }
    >()
    const entries: Detail[] = []
    for (const o of orders) {
      const finished = o.delivery!.finished!
      const result = contribution(o)
      const { channel } = result
      const lines = o.lines.length
        ? o.lines
        : [{ ...o, actualCost: o.delivery!.actualCost }]
      const net = sales(o)
      let actualLeft = result.actualFee
      let estimateLeft = result.estimatedFee
      for (const [i, l] of lines.entries()) {
        // Split each fee over successful lines only. The last absorbs rounding.
        const last = i === lines.length - 1
        const actualFee = last ? actualLeft : (result.actualFee * l.total) / net
        const estimatedFee = last
          ? estimateLeft
          : (result.estimatedFee * l.total) / net
        actualLeft -= actualFee
        estimateLeft -= estimatedFee
        const commission = i === 0 ? result.commission : 0n
        const value =
          l.actualCost === null || !channel
            ? null
            : l.total - l.actualCost - actualFee - estimatedFee - commission
        const key = {
          category: l.category,
          campaign: o.campaign ?? 'Tanpa kampanye',
          channel: channel ?? 'Tanpa kanal',
          sku: l.supplierCode,
        }[group]
        const row = rows.get(key) ?? { current: totals(), previous: totals() }
        rows.set(key, row)
        const target = finished >= dates.gte ? row.current : row.previous
        target.count++
        target.sales += l.total
        target.discount += l.discount
        target.actualFee += actualFee
        target.estimatedFee += estimatedFee
        target.estimated ||= result.estimated
        target.commission += commission
        target.cost =
          target.cost === null || l.actualCost === null
            ? null
            : target.cost + l.actualCost
        target.contribution =
          target.contribution === null || value === null
            ? null
            : target.contribution + value
        if (q.detail === key)
          entries.push({
            invoice: o.invoice,
            sku: l.supplierCode,
            at: finished,
            sales: l.total,
            discount: l.discount,
            cost: l.actualCost,
            actualFee,
            estimatedFee,
            commission,
            estimated: result.estimated,
            contribution: value,
          })
      }
    }
    return {
      at,
      latest: orders[0]?.delivery?.finished ?? null,
      previousFrom: today(previous),
      previousTo: today(new Date(+dates.gte - 1)),
      rows: Array.from(rows, ([key, row]) => ({ key, ...row })).sort((a, b) =>
        a.current.sales === b.current.sales
          ? a.key.localeCompare(b.key)
          : a.current.sales > b.current.sales
            ? -1
            : 1,
      ),
      entries,
    }
  }
}
