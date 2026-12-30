import { minute } from '../../jobs/state'
import type { Tx } from '../../db'
import { equivalent, matches, pilot } from '../catalog/offers'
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

export async function overview(tx: Tx) {
  const at = new Date()
  const funds = await balance(tx)
  const { rows, overdue } = await providerStats(tx, at)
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
    matches(sku) &&
    sku.offers.length === 2 &&
    sku.offers.every(equivalent) &&
    sku.product?.mapping === 'ID_ZONE' &&
    sku.product.category === 'Game' &&
    !sku.autoMargin &&
    !sku.failRate
  const offers = await Promise.all(
    sku.offers.map(async (offer) => {
      const { provider, code, cost, region, nominal, bonus, mapping } = offer
      const wallet = providers.find((p) => p.provider === provider)
      const history = await tx.supplierPrice.findMany({
        where: { provider, code },
        orderBy: { id: 'desc' },
        take: 10,
        select: { at: true, cost: true },
      })
      const reasons = view(
        { ...sku, supplier: provider, cost, autoTotal: total },
        funds,
      ).reasons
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
    selected: sku.supplier,
    recommended: best?.provider ?? null,
  }
}
