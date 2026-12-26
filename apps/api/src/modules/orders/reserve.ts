import { ConflictException } from '@nestjs/common'
import type { Tx } from '../../db'
import { balance, lock, view } from '../catalog/rules'

export async function reserve(
  tx: Tx,
  orderId: string,
  skuId: string,
  version: number,
  expectedTotal: bigint,
) {
  await lock(tx)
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
  if (sku.version !== version || item.price.total !== expectedTotal)
    throw new ConflictException({
      code: 'PRICE_CHANGED',
      message: 'Harga berubah. Periksa total baru sebelum lanjut.',
      fields: { total: item.price.total, priceVersion: sku.version },
    })
  await tx.reservation.create({
    data: { orderId, skuId, amount: item.price.maxCost, createdAt: new Date() },
  })
  return { sku, product: sku.product, price: item.price }
}
