import type { Order } from '@prisma/client'
import { localSuppliers } from '../catalog/provider'
import { target, type Result } from './contract'

// Stateless fixture: checking an existing reference returns the same serial.
export function supports(o: Order) {
  return (
    localSuppliers() &&
    o.supplier === 'nusademo' &&
    o.offerCode === 'NUSA-170-ID' &&
    o.supplierCode === 'GAME170' &&
    o.mapping === 'ID_ZONE' &&
    o.category === 'Game' &&
    o.cost <= o.maxCost
  )
}
export async function send(o: Order, ref: string): Promise<Result> {
  if (!supports(o)) throw Error('Di luar simulasi Nusa Demo')
  return {
    ref_id: ref,
    buyer_sku_code: o.offerCode!,
    customer_no: target(o),
    status: 'Sukses',
    rc: '00',
    price: String(o.cost),
    sn: 'NUSA-' + ref.slice(-8),
  }
}
