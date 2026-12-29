import { BadRequestException, Controller, Get, Query } from '@nestjs/common'
import { db } from '../../db'
import { demoBill, fixture } from '../catalog/provider'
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

function failureReason(code: string, supplierFailure: boolean | null) {
  if (demoBill(code)) return 'BILL_CHANGED'
  if (supplierFailure === null) return 'FAILURE_UNREVIEWED'
  return supplierFailure ? 'SUPPLIER_FAILED' : 'INPUT_ERROR'
}

type Sample = {
  sku: string
  status: string
  started: Date
  finished: Date | null
  reasons: string[]
}

export function performanceRows(
  samples: Sample[],
  at: Date,
  byProvider = false,
) {
  const simulation = fixture()
  const supplier = (sku: string) =>
    simulation ? (demoBill(sku)?.brand ?? 'Simulasi') : 'DigiFlazz'
  const groups = new Map<string, Sample[]>()
  for (const s of samples) {
    const key = byProvider ? supplier(s.sku) : s.sku
    const group = groups.get(key) ?? []
    group.push(s)
    groups.set(key, group)
  }
  return Array.from(groups, ([key, group]) => {
    const times: number[] = []
    const causes = new Map<string, number>()
    let success = 0,
      failed = 0,
      oldestMs = 0
    for (const s of group) {
      if (s.finished) {
        if (s.status === 'SUCCESS') success++
        else failed++
        if (s.finished >= s.started) times.push(+s.finished - +s.started)
      } else oldestMs = Math.max(oldestMs, +at - +s.started)
      for (const reason of new Set(s.reasons))
        causes.set(reason, (causes.get(reason) ?? 0) + 1)
    }
    times.sort((a, b) => a - b)
    return {
      supplier: byProvider ? key : supplier(key),
      sku: byProvider ? null : key,
      count: group.length,
      success,
      failed,
      pending: group.length - success - failed,
      oldestMs,
      p95Ms: times[Math.ceil(times.length * 0.95) - 1] ?? null,
      timed: times.length,
      causes: Object.fromEntries(causes),
    }
  })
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
    const deliveries = await db.$transaction(
      (tx) =>
        tx.delivery.findMany({
          where: { started },
          orderBy: { started: 'desc' },
          select: {
            started: true,
            finished: true,
            supplierFailure: true,
            order: {
              select: {
                supplierCode: true,
                fulfillmentStatus: true,
                cases: {
                  where: {
                    reason: {
                      in: [
                        'CHECK_BLOCKED',
                        'DELIVERY_PENDING',
                        'SUPPLIER_MISMATCH',
                        'CONFLICTING_RESULT',
                        'MISSING_RESULT',
                        'SUPPLIER_COST',
                      ],
                    },
                  },
                  select: { reason: true },
                },
                lines: {
                  select: {
                    supplierCode: true,
                    status: true,
                    finished: true,
                    supplierFailure: true,
                  },
                },
              },
            },
          },
        }),
      { isolationLevel: 'RepeatableRead' },
    )
    const samples = deliveries.flatMap((delivery) => {
      const { started, finished, order, supplierFailure } = delivery
      const lines = order.lines.length
        ? order.lines
        : [
            {
              supplierCode: order.supplierCode,
              status: order.fulfillmentStatus,
              finished,
              supplierFailure,
            },
          ]
      return lines.map((l) => ({
        started,
        finished: l.finished,
        sku: l.supplierCode,
        status: l.status,
        reasons: [
          ...order.cases.map((c) => c.reason),
          ...(l.status === 'FAILED'
            ? [failureReason(l.supplierCode, l.supplierFailure)]
            : []),
        ],
      }))
    })
    return {
      at,
      latest: deliveries[0]?.started ?? null,
      rows: performanceRows(samples, at, q.group === 'provider'),
    }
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
