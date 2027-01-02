import { BadRequestException, Controller, Get, Query } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { db, type Tx } from '../../db'
import { balance, view } from '../catalog/rules'
import { fixture } from '../catalog/provider'
import { minute } from '../../jobs/state'

export type Filters = Record<string, string>
export const today = (d = new Date()) =>
  new Date(+d + 7 * 60 * minute).toISOString().slice(0, 10)
export function range(q: Filters, defaultDay?: string) {
  if (Object.values(q).some((v) => typeof v !== 'string' || v.length > 128))
    throw new BadRequestException()
  function day(s: string) {
    const d = new Date(s + 'T00:00:00+07:00')
    if (!Number.isFinite(+d) || today(d) !== s)
      throw new BadRequestException('Tanggal WIB tidak valid.')
    return d
  }
  const start = q.from || q.to || defaultDay,
    end = q.to || q.from || defaultDay
  if (!start || !end) return undefined
  if (start > end) throw new BadRequestException('Periksa rentang tanggal.')
  return { gte: day(start), lt: new Date(+day(end) + 86400000) }
}
export const pending = {
  paymentStatus: 'PAID',
  fulfillmentStatus: { in: ['QUEUED', 'PROCESSING', 'WAITING_PAYMENT'] },
}
export const aged = (at: Date) => ({
  resolved: null,
  opened: { lt: new Date(+at - 15 * minute) },
})
export const openRefund = { confirmed: null }
export const metrics = [
  'receipts',
  'sales',
  'cost',
  'fees',
  'estimated',
  'refunds',
  'contribution',
  'cases',
] as const
type Metric = (typeof metrics)[number]
type Entry = {
  metric: Metric
  invoice: string | null
  sku: string | null
  at: Date
  value: bigint | null
  estimated: boolean
  reference: string
}
export const costs = {
  lines: {
    where: { status: 'SUCCESS' },
    orderBy: { position: 'asc' },
    select: {
      supplierCode: true,
      category: true,
      actualCost: true,
      total: true,
      discount: true,
      finished: true,
    },
  },
  commission: true,
  commissionState: true,
  total: true,
  fee: true,
  delivery: { select: { actualCost: true, finished: true } },
  payment: {
    select: {
      estimatedFee: true,
      receipts: {
        where: { currency: 'IDR' },
        select: {
          primary: true,
          channel: true,
          settlements: {
            orderBy: { id: 'desc' },
            take: 1,
            select: { fee: true },
          },
        },
      },
    },
  },
} satisfies Prisma.OrderSelect
type CostRow = Prisma.OrderGetPayload<{ select: typeof costs }>
export function sales(o: CostRow) {
  return o.lines.length
    ? o.lines.reduce((sum, l) => sum + l.total, 0n)
    : o.total
}
export function contribution(o: CostRow) {
  const cost = o.delivery?.actualCost
  const funds = o.payment?.receipts ?? []
  const primary = funds.find((r) => r.primary)
  const estimatedFee =
    primary && !primary.settlements.length
      ? (o.payment?.estimatedFee ?? o.fee)
      : 0n
  const actualFee = funds.reduce(
    (sum, r) => sum + (r.settlements[0]?.fee ?? 0n),
    0n,
  )
  const commission = ['PENDING', 'VALID', 'PAID'].includes(
    o.commissionState ?? '',
  )
    ? o.commission
    : 0n
  return {
    actualFee,
    estimatedFee,
    channel: primary?.channel,
    commission,
    estimated: funds.some((r) => !r.settlements.length),
    value:
      cost == null || !primary
        ? null
        : sales(o) - cost - actualFee - estimatedFee - commission,
  }
}
export async function report(tx: Tx, q: Filters, at: Date) {
  const period = range(q, today(at))!
  const category = q.category || undefined
  const entries: Entry[] = []
  let feeDifference = 0n
  const order = { invoice: true, supplierCode: true, fee: true } as const
  const receipts = await tx.receipt.findMany({
    where: {
      currency: 'IDR',
      payment: category ? { order: { category } } : undefined,
      OR: [
        { paidAt: period },
        { refund: { confirmed: period } },
        { settlements: { some: { settledAt: period } } },
      ],
    },
    select: {
      reference: true,
      amount: true,
      primary: true,
      paidAt: true,
      payment: { select: { estimatedFee: true, order: { select: order } } },
      refund: {
        select: {
          confirmed: true,
          amount: true,
          lines: { select: { supplierCode: true } },
        },
      },
      settlements: {
        orderBy: { id: 'desc' },
        take: 1,
        select: { fee: true, settledAt: true },
      },
    },
  })
  const within = (d: Date) => d >= period.gte && d < period.lt
  for (const r of receipts) {
    const o = r.payment?.order,
      s = r.settlements[0]
    const base = {
      invoice: o?.invoice ?? null,
      sku: o?.supplierCode ?? null,
      reference: '…' + r.reference.slice(-8),
      estimated: false,
    }
    if (within(r.paidAt)) {
      entries.push({
        ...base,
        metric: 'receipts',
        at: r.paidAt,
        value: r.amount,
      })
      if (!s && o && r.primary)
        entries.push({
          ...base,
          metric: 'estimated',
          at: r.paidAt,
          value: r.payment?.estimatedFee ?? o.fee,
          estimated: true,
        })
    }
    if (s && within(s.settledAt)) {
      feeDifference +=
        s.fee - (r.primary && o ? (r.payment?.estimatedFee ?? o.fee) : 0n)
      entries.push({ ...base, metric: 'fees', at: s.settledAt, value: s.fee })
    }
    if (r.refund?.confirmed && within(r.refund.confirmed))
      entries.push({
        ...base,
        metric: 'refunds',
        sku: r.refund.lines.length
          ? r.refund.lines.map((l) => l.supplierCode).join(' + ')
          : base.sku,
        at: r.refund.confirmed,
        value: r.refund.amount ?? r.amount,
      })
  }
  const delivered = await tx.order.findMany({
    where: {
      category,
      fulfillmentStatus: { in: ['SUCCESS', 'PARTIAL'] },
      delivery: { finished: period },
    },
    select: {
      ...order,
      ...costs,
    },
  })
  for (const o of delivered) {
    const base = {
      invoice: o.invoice,
      sku: o.supplierCode,
      at: o.delivery!.finished!,
      reference: '',
      estimated: false,
    }
    const cost = o.delivery!.actualCost
    // Close the invoice once all results are final. Only fulfilled components are sales.
    for (const l of o.lines.length
      ? o.lines
      : [{ supplierCode: o.supplierCode, total: o.total, actualCost: cost }])
      entries.push(
        { ...base, sku: l.supplierCode, metric: 'sales', value: l.total },
        { ...base, sku: l.supplierCode, metric: 'cost', value: l.actualCost },
      )
    const { value, estimated } = contribution(o)
    entries.push({
      ...base,
      metric: 'contribution',
      sku: o.lines.length
        ? o.lines.map((l) => l.supplierCode).join(' + ')
        : base.sku,
      value,
      estimated,
    })
  }
  const cases = await tx.review.findMany({
    where: {
      opened: period,
      resolved: null,
      order: category ? { category } : undefined,
    },
    select: { id: true, opened: true, order: { select: order } },
  })
  for (const c of cases)
    entries.push({
      metric: 'cases',
      invoice: c.order?.invoice ?? null,
      sku: c.order?.supplierCode ?? null,
      at: c.opened,
      value: 1n,
      reference: c.id,
      estimated: false,
    })
  const totals = Object.fromEntries(
    metrics.map((m) => {
      const rows = entries.filter((e) => e.metric === m)
      return [
        m,
        rows.some((e) => e.value === null)
          ? null
          : rows.reduce((v, e) => v + e.value!, 0n),
      ]
    }),
  )
  return {
    at,
    totals,
    feeDifference,
    estimated: entries.some((e) => e.metric === 'contribution' && e.estimated),
    entries,
  }
}
@Controller('admin')
export class Reports {
  @Get('reports/campaigns') campaigns(@Query() q: Filters) {
    const createdAt = range(q, today())!
    if (+createdAt.lt - +createdAt.gte > 92 * 86400000)
      throw new BadRequestException('Pilih rentang hingga 92 hari.')
    return db.$transaction(
      async (tx) => {
        const sources = await tx.campaign.findMany({ orderBy: { code: 'asc' } })
        const stats = (code: string) => ({
          code,
          visits: 0,
          selected: 0,
          invoices: 0,
          paid: 0,
          expired: 0,
          delivered: 0,
          discount: 0n,
          sales: 0n,
          contribution: 0n as bigint | null,
          estimated: false,
        })
        const rows = new Map(sources.map(({ code }) => [code, stats(code)]))
        const direct = stats(''),
          promo = stats('')
        const visits = await tx.campaignVisit.groupBy({
          by: ['code'],
          where: { createdAt },
          _count: { id: true, skuId: true },
        })
        for (const v of visits) {
          const row = rows.get(v.code)!
          row.visits = v._count.id
          row.selected = v._count.skuId
        }
        for (const archived of await tx.visitDay.findMany({
          where: { day: createdAt },
        })) {
          const row = rows.get(archived.code)!
          row.visits += archived.visits
          row.selected += archived.selected
        }
        const orders = await tx.order.findMany({
          where: { createdAt },
          select: {
            ...costs,
            campaign: true,
            paymentStatus: true,
            fulfillmentStatus: true,
            discount: true,
          },
        })
        for (const o of orders) {
          const row = o.campaign
            ? rows.get(o.campaign)!
            : o.discount
              ? promo
              : direct
          row.invoices++
          if (o.paymentStatus === 'EXPIRED') row.expired++
          if (o.paymentStatus === 'PAID') row.paid++
          if (!['SUCCESS', 'PARTIAL'].includes(o.fulfillmentStatus)) continue
          if (o.fulfillmentStatus === 'SUCCESS') row.delivered++
          row.discount += o.lines.length
            ? o.lines.reduce((s, l) => s + l.discount, 0n)
            : o.discount
          row.sales += sales(o)
          const result = contribution(o)
          row.estimated ||= result.estimated
          row.contribution =
            row.contribution === null || result.value === null
              ? null
              : row.contribution + result.value
        }
        return [
          ...rows.values(),
          { ...direct, label: 'Tanpa kampanye dan promo' },
          { ...promo, label: 'Promo tanpa kampanye' },
        ]
      },
      { isolationLevel: 'RepeatableRead' },
    )
  }

  @Get('overview') overview() {
    return db.$transaction(
      async (tx) => {
        const at = new Date()
        const { totals, estimated } = await report(tx, {}, at)
        const funds = await balance(tx)
        const skus = await tx.sku.findMany({
          where: { productId: { not: null } },
        })
        const available =
          !funds.valid || !funds.catalogValid
            ? null
            : skus.filter((s) => view(s, funds).available).length
        const days = Array.from({ length: 7 }, (_, i) =>
          today(new Date(+at - (6 - i) * 86400000)),
        )
        const period = range({ from: days[0], to: days[6] })!
        const sales = await tx.$queryRaw<
          { day: string; total: bigint; count: number }[]
        >`
        SELECT to_char(d.finished + interval '7 hours','YYYY-MM-DD') AS day,sum(CASE WHEN o."fulfillmentStatus"='PARTIAL' THEN (SELECT sum(l.total) FROM "OrderLine" l WHERE l."orderId"=o.id AND l.status='SUCCESS') ELSE o.total END)::bigint AS total,count(*)::int AS count
        FROM "Order" o JOIN "Delivery" d ON d."orderId"=o.id
        WHERE o."fulfillmentStatus" IN ('SUCCESS','PARTIAL') AND d.finished>=${period.gte.toISOString()}::timestamp AND d.finished<${period.lt.toISOString()}::timestamp GROUP BY 1`
        const chart = days.map(
          (day) =>
            sales.find((r) => r.day === day) ?? { day, total: 0n, count: 0 },
        )
        return {
          at,
          chart,
          day: today(at),
          balance: { ...funds, fixture: fixture() },
          available,
          mapped: skus.length,
          cases: totals.cases,
          pending: await tx.order.count({ where: pending }),
          aged: await tx.review.count({ where: aged(at) }),
          refunds: await tx.refund.count({ where: openRefund }),
          contribution: totals.contribution,
          estimated,
          queue: await tx.review.findMany({
            where: { resolved: null },
            orderBy: [{ opened: 'asc' }, { id: 'asc' }],
            take: 5,
            select: {
              id: true,
              opened: true,
              reason: true,
              assignee: true,
              order: {
                select: {
                  invoice: true,
                  product: true,
                  total: true,
                  paymentStatus: true,
                  fulfillmentStatus: true,
                },
              },
            },
          }),
        }
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    )
  }
  @Get('reports') async summary(@Query() q: Filters) {
    const { at, totals, estimated } = await db.$transaction(
      (tx) => report(tx, q, new Date()),
      { isolationLevel: 'RepeatableRead' },
    )
    return { at, totals, estimated }
  }
  @Get('reports/entries') async entries(@Query() q: Filters) {
    if (!metrics.some((m) => m === q.metric)) throw new BadRequestException()
    const { entries } = await db.$transaction(
      (tx) => report(tx, q, new Date()),
      { isolationLevel: 'RepeatableRead' },
    )
    return entries
      .filter((e) => e.metric === q.metric)
      .sort((a, b) => +b.at - +a.at)
  }
}
