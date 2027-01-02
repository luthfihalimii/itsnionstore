import { selection } from '../operations/suppliers'
import { equivalent, pilot } from '../catalog/offers'
import { billChanged, checkBill } from './bills'
import { billCategories, localSuppliers } from '../catalog/provider'
import { benefits, type Selection } from '../loyalty/pricing'
import { discountFor, paused } from '../catalog/campaigns'
import { ConflictException, ServiceUnavailableException } from '@nestjs/common'
import { category, describe, validTarget } from '../catalog/categories'
import { amount, type Tx } from '../../db'
import { balance, lock, view } from '../catalog/rules'

export type AddOn = {
  skuId: string
  priceVersion: number
  expectedTotal: string
  phone: string
}
export async function reserve(
  tx: Tx,
  orderId: string,
  skuId: string,
  version: number,
  expectedTotal: bigint,
  promoCode?: string,
  guestId?: string,
  customerId?: string | null,
  input: Selection & {
    extra?: AddOn
    billProof?: string
    destination?: { customerId?: string }
  } = {},
) {
  await lock(tx)
  if (await paused(tx))
    throw new ServiceUnavailableException({
      code: 'CHECKOUT_PAUSED',
      message: 'Pembelian baru sedang dihentikan sementara.',
    })
  const sku = await tx.sku.findUnique({
    where: { id: skuId },
    include: { product: true },
  })
  const unavailable = new ConflictException({
    code: 'SKU_UNAVAILABLE',
    message: 'SKU_UNAVAILABLE',
  })
  if (!sku?.product) throw unavailable
  let offerCode: string | null = null
  let route
  if (sku.routePriority !== 'manual') {
    if (!localSuppliers() || sku.code !== pilot || input.extra)
      throw unavailable
    const chosen = await selection(tx, sku)
    if (!chosen) throw unavailable
    Object.assign(sku, chosen.projection)
    route = chosen.route
    offerCode = route.code
  } else if (sku.code === pilot && localSuppliers()) {
    const offer = await tx.supplierOffer.findUnique({
      where: { skuId_provider: { skuId, provider: sku.supplier } },
    })
    if (
      offer &&
      (!offer.enabled || !equivalent(offer) || offer.cost !== sku.cost)
    )
      throw unavailable
    if (
      sku.supplier !== 'digiflazz' &&
      (!offer || sku.product.mapping !== offer.mapping || input.extra)
    )
      throw unavailable
    offerCode = offer?.code ?? null
  } else if (sku.supplier !== 'digiflazz') throw unavailable
  const funds = await balance(tx)
  const item = view(sku, funds)
  if (!item.available) throw unavailable
  const changed = () =>
    new ConflictException({
      code: 'PRICE_CHANGED',
      message: 'Harga berubah. Periksa total baru sebelum lanjut.',
      fields: { total: item.price.total, priceVersion: sku.version },
    })
  if (sku.version !== version) throw changed()
  const billing = billCategories.includes(sku.product.category)
  if (billing !== !!input.billProof) throw billChanged()
  const bill = billing
    ? await checkBill(
        tx,
        sku,
        input.destination?.customerId ?? '',
        funds.effective,
        input.billProof,
      )
    : undefined
  if (bill) {
    sku.cost = bill.cost
    item.price = bill.pricing
  }
  const promo = promoCode
    ? await discountFor(tx, promoCode, skuId, item.price, guestId, customerId)
    : null
  const { discount, snapshot } = await benefits(
    tx,
    customerId,
    skuId,
    item.price,
    promo?.discount ?? 0n,
    input,
  )
  item.price.total -= discount
  item.price.maxCost -=
    discount + snapshot.commission + snapshot.points + snapshot.cashback
  item.price.contribution -=
    discount + snapshot.commission + snapshot.points + snapshot.cashback
  const extra = input.extra
  let addon
  let total = item.price.total
  let maxCost = item.price.maxCost
  if (extra) {
    const second = await tx.sku.findUnique({
      where: { id: extra.skuId },
      include: { product: true },
    })
    if (
      !second?.product ||
      second.id === skuId ||
      !['Game', 'Pulsa', 'Paket data'].includes(sku.product.category) ||
      !['Pulsa', 'Paket data'].includes(second.product.category) ||
      category(second.category) !== second.product.category ||
      !validTarget(second, extra.phone)
    )
      throw unavailable
    const other = view(second, funds)
    if (!other.available) throw unavailable
    if (
      second.version !== extra.priceVersion ||
      other.price.total !== BigInt(extra.expectedTotal)
    )
      throw changed()
    total += other.price.total
    if (total > amount('MAX_TOTAL'))
      throw new ConflictException('Total bundel melebihi batas transaksi.')
    // One channel fee per invoice. The last line takes the rounding remainder.
    const fee = (item.price.fee * item.price.total) / total
    const rest = item.price.fee - fee
    const { operator, label, terms } = describe(second)
    addon = {
      skuId: second.id,
      product: [second.product.name, operator, label, terms]
        .filter(Boolean)
        .join(' · '),
      slug: second.product.slug,
      category: second.product.category,
      supplierCode: second.code,
      mapping: second.product.mapping,
      mappingVersion: second.product.version,
      priceVersion: second.version,
      cost: second.cost,
      total: other.price.total,
      discount: 0n,
      fee: rest,
      maxCost: other.price.maxCost,
      productId: second.product.id,
    }
    // Either line may have to cover the full channel fee after a partial refund.
    maxCost += other.price.maxCost
    if (funds.effective === null || maxCost > funds.effective) throw unavailable
  }
  if (total !== expectedTotal) throw changed()
  const account = sku.supplier === 'digiflazz' ? funds : funds.secondary
  if (account?.effective == null) throw unavailable
  const cap =
    process.env.UNPAID_CAP_RP === undefined
      ? ((account.effective + account.reserved) * 90n) / 100n
      : amount('UNPAID_CAP_RP')
  const held = await tx.reservation.aggregate({
    where: {
      supplier: sku.supplier,
      releasedAt: null,
      order: { paymentStatus: 'PENDING' },
    },
    _sum: { amount: true },
  })
  if ((held._sum.amount ?? 0n) + maxCost > cap)
    throw new ServiceUnavailableException({
      code: 'UNPAID_CAP',
      message: 'Kuota pesanan belum dibayar penuh. Coba lagi nanti.',
    })
  await tx.reservation.create({
    data: {
      orderId,
      skuId,
      supplier: sku.supplier,
      amount: maxCost,
      createdAt: new Date(),
    },
  })
  return {
    route,
    bill: bill?.snapshot,
    addon,
    total,
    maxCost,
    discount,
    snapshot,
    offerCode,
    promoEnds: promo?.ends,
    sku,
    product: sku.product,
    price: item.price,
  }
}
