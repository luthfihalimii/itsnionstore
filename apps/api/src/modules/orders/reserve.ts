import { benefits, type Selection } from '../loyalty/pricing'
import { discountFor, paused } from '../catalog/campaigns'
import { ConflictException, ServiceUnavailableException } from '@nestjs/common'
import type { Tx } from '../../db'
import { balance, lock, view } from '../catalog/rules'

export async function reserve(
  tx: Tx,
  orderId: string,
  skuId: string,
  version: number,
  expectedTotal: bigint,
  promoCode?: string,
  guestId?: string,
  customerId?: string | null,
  input: Selection = {},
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
  const item = view(sku, await balance(tx))
  if (!item.available) throw unavailable
  const changed = () =>
    new ConflictException({
      code: 'PRICE_CHANGED',
      message: 'Harga berubah. Periksa total baru sebelum lanjut.',
      fields: { total: item.price.total, priceVersion: sku.version },
    })
  if (sku.version !== version) throw changed()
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
  if (item.price.total !== expectedTotal) throw changed()
  await tx.reservation.create({
    data: { orderId, skuId, amount: item.price.maxCost, createdAt: new Date() },
  })
  return {
    discount,
    snapshot,
    promoEnds: promo?.ends,
    sku,
    product: sku.product,
    price: item.price,
  }
}
