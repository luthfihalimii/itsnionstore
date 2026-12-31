import type { Sku } from '@prisma/client'
import type { Locked } from '../../jobs/state'
import { minute } from '../../jobs/state'
import type { Tx } from '../../db'
import { canRoute, pilot } from '../catalog/offers'
import { balance, price, view } from '../catalog/rules'
import { fixture } from '../catalog/provider'
import { deliverySamples, performanceRows } from './analytics'

export function health(
  wallet: { enabled: boolean; valid: boolean; catalogValid: boolean },
  stats?: { recent: boolean[] },
  overdue = false,
) {
  if (!wallet.enabled) return 'Dihentikan sementara'
  if (stats && stats.recent.filter((ok) => !ok).length >= 3) return 'Terganggu'
  if (!wallet.valid || !wallet.catalogValid || overdue)
    return 'Perlu verifikasi'
  if (!stats || stats.recent.length < 5) return 'Data belum cukup'
  return stats.recent.every(Boolean) ? 'Normal' : 'Perlu verifikasi'
}

export async function providerStats(tx: Tx, at: Date) {
  const samples = deliverySamples({ gte: new Date(+at - 86400000), lt: at })
  const rows = await performanceRows(samples, at, true, 'account', tx)
  // A bundle's delivery stays open until all components are final.
  const pending = await tx.$queryRaw<{ supplier: string }[]>`
    SELECT DISTINCT o.supplier FROM "Delivery" d JOIN "Order" o ON o.id=d."orderId"
    WHERE d.finished IS NULL AND d.started <= ${new Date(+at - 15 * minute).toISOString()}::timestamp`
  return { rows, overdue: new Set(pending.map((p) => p.supplier)) }
}

type Candidate = {
  provider: string
  cost: bigint
  status: string
  reasons: string[]
}
export function rankOffers<T extends Candidate>(offers: T[], priority: string) {
  return offers
    .filter((o) => !o.reasons.length)
    .sort(
      (a, b) =>
        Number(b.status === 'Normal') - Number(a.status === 'Normal') ||
        Number(b.provider === priority) - Number(a.provider === priority) ||
        Number(a.cost - b.cost) ||
        a.provider.localeCompare(b.provider),
    )
}

// Share only historical statistics between storefront previews. Never cache funds or checkout decisions.
let cached:
  { until: number; stats: ReturnType<typeof providerStats> } | undefined
function previewStats(tx: Tx, at: Date) {
  if (cached && cached.until > +at) return cached.stats
  const stats = providerStats(tx, at)
  cached = { until: +at + 10000, stats }
  stats.catch(() => {
    if (cached?.stats === stats) cached = undefined
  })
  return stats
}

export async function overview(tx: Tx, mode?: Locked | 'preview') {
  const held = mode === 'preview' ? undefined : mode
  const at = new Date()
  const funds = await balance(tx)
  if (held) {
    const account = held.supplier === 'digiflazz' ? funds : funds.secondary
    // Only this order may count its own active reservation as spendable.
    if (
      account &&
      account.effective !== null &&
      held.reservation.supplier === account.supplier &&
      !held.reservation.releasedAt
    )
      account.effective += held.reservation.amount
  }
  const { rows, overdue } = await (mode === 'preview'
    ? previewStats(tx, at)
    : providerStats(tx, at))
  const providers = [funds, funds.secondary].flatMap((wallet) => {
    if (!wallet) return []
    const {
      supplier: provider,
      catalogAt,
      catalogValid,
      observed,
      valid,
      effective,
      low,
    } = wallet
    const stats = rows.find((r) => r.supplier === provider)
    return [
      {
        provider,
        catalogAt,
        catalogValid,
        observed,
        valid,
        effective,
        low,
        status: health(wallet, stats, overdue.has(provider)),
        stats,
      },
    ]
  })
  const sku = funds.secondary
    ? await tx.sku.findUnique({
        where: { code: pilot },
        include: { offers: { orderBy: { provider: 'asc' } }, product: true },
      })
    : null
  if (!sku)
    return {
      at,
      providers,
      simulation: fixture(),
      offers: [],
      recommended: null,
    }
  const { total, fee, minimum } = price(sku)
  const comparable =
    (!held ||
      (sku.id === held.reservation.skuId &&
        sku.product?.slug === held.slug &&
        sku.product.version === held.mappingVersion &&
        held.mapping === 'ID_ZONE')) &&
    canRoute(sku)
  const offers = await Promise.all(
    sku.offers.map(async (offer) => {
      const { provider, code, cost, region, nominal, bonus, mapping } = offer
      const wallet = providers.find((p) => p.provider === provider)
      const history = await tx.supplierPrice.findMany({
        where: { provider, code },
        orderBy: { id: 'desc' },
        take: mode === 'preview' ? 1 : 10,
        select: { at: true, cost: true },
      })
      const reasons = view(
        {
          ...sku,
          // Closing storefront sales must not stop a paid reservation.
          active: held ? true : sku.active,
          supplier: provider,
          cost,
          autoTotal: held ? held.maxCost + fee + minimum : total,
        },
        funds,
      ).reasons
      if (held && cost > held.maxCost)
        reasons.push('Melebihi batas modal invoice')
      if (!comparable)
        reasons.push('Periksa kesetaraan penawaran dan pemetaan GAME170')
      if (!offer.enabled) reasons.push('Penawaran nonaktif')
      if (!wallet?.catalogValid || history[0]?.cost !== cost)
        reasons.push('Harga usang atau belum terverifikasi')
      if (
        wallet?.status === 'Terganggu' ||
        wallet?.status === 'Perlu verifikasi'
      )
        reasons.push(wallet.status)
      return {
        provider,
        status: wallet?.status ?? 'Perlu verifikasi',
        code,
        region,
        nominal,
        bonus,
        mapping,
        cost,
        history,
        reasons,
        contribution: comparable ? total - fee - cost : null,
        spike: !!history[1] && cost * 100n >= history[1].cost * 110n,
      }
    }),
  )
  const best = offers
    .filter((o) => !o.reasons.length)
    .sort((a, b) => Number(a.cost - b.cost))[0]
  return {
    at,
    simulation: true,
    providers,
    offers,
    total,
    fee,
    minimum,
    policy: {
      priority: sku.routePriority,
      failover: sku.failover,
      version: sku.version,
    },
    selected: sku.supplier,
    recommended: best?.provider ?? null,
  }
}

export async function selection(tx: Tx, sku: Sku, mode?: 'preview') {
  if (sku.code !== pilot || sku.routePriority === 'manual') return
  const report = await overview(tx, mode)
  const best = rankOffers(report.offers, sku.routePriority)[0]
  if (!best || !report.total || report.policy?.version !== sku.version) return
  return {
    projection: {
      supplier: best.provider,
      cost: best.cost,
      autoTotal: report.total,
    },
    route: {
      priority: sku.routePriority,
      failover: sku.failover,
      initial: best.provider,
      code: best.code,
      cost: best.cost,
      decision: report.offers.map((o) => ({
        provider: o.provider,
        cost: String(o.cost),
        status: o.status,
        reasons: o.reasons,
      })),
    },
  }
}

export async function dashboard(tx: Tx) {
  const report = await overview(tx)
  if (!report.policy) return report
  const switched = { rejectedRef: { not: null } }
  const recent = await tx.supplierRoute.findMany({
    orderBy: { createdAt: 'desc' },
    take: 20,
    include: {
      order: {
        select: {
          invoice: true,
          supplier: true,
          fulfillmentStatus: true,
          delivery: { select: { ref: true } },
        },
      },
    },
  })
  const attempts = await tx.supplierRoute.count({ where: switched })
  const successes = await tx.supplierRoute.count({
    where: { ...switched, order: { fulfillmentStatus: 'SUCCESS' } },
  })
  return {
    ...report,
    attempts,
    successes,
    preview: Object.fromEntries(
      ['digiflazz', 'nusademo', 'cost'].map((priority) => [
        priority,
        rankOffers(report.offers, priority)[0]?.provider ?? null,
      ]),
    ),
    recent: recent.map(
      ({
        order,
        initial,
        priority,
        decision,
        createdAt,
        reason,
        rejectedRef,
      }) => ({
        invoice: order.invoice,
        initial,
        priority,
        decision,
        createdAt,
        reason,
        provider: order.supplier,
        status: order.fulfillmentStatus,
        first: rejectedRef?.slice(-8),
        ref: order.delivery?.ref.slice(-8),
      }),
    ),
  }
}
