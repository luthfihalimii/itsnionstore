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
  const promo = promoCode
    ? await discountFor(tx, promoCode, skuId, item.price, guestId, customerId)
    : null
  const discount = promo?.discount ?? 0n
  item.price.total -= discount
  item.price.maxCost -= discount
  item.price.contribution -= discount
  if (sku.version !== version || item.price.total !== expectedTotal)
    throw new ConflictException({
      code: 'PRICE_CHANGED',
      message: 'Harga berubah. Periksa total baru sebelum lanjut.',
      fields: { total: item.price.total, priceVersion: sku.version },
    })
  await tx.reservation.create({
    data: { orderId, skuId, amount: item.price.maxCost, createdAt: new Date() },
  })
  return {
    discount,
    promoEnds: promo?.ends,
    sku,
    product: sku.product,
    price: item.price,
  }
}
