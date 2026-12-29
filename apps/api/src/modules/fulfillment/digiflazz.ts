import { createHash } from 'node:crypto'
import type { Order } from '@prisma/client'
import { setting } from '../../db'
import { open, key } from '../auth/security'
import { fixture } from '../catalog/provider'

export interface Result {
  ref_id?: string
  buyer_sku_code?: string
  customer_no?: string
  status?: string
  rc?: string
  price?: number | string
  sn?: string
}
export function target(o: Pick<Order, 'destination'>): string {
  return JSON.parse(open(o.destination, key('DESTINATION_KEY'))).target
}
export async function send(o: Order, ref: string): Promise<Result> {
  const details = {
    ref_id: ref,
    buyer_sku_code: o.supplierCode,
    customer_no: target(o),
  }
  if (fixture())
    return {
      ...details,
      status: 'Sukses',
      rc: '00',
      price: String(o.cost),
      sn:
        o.category === 'Token PLN'
          ? '01234567890123456789'
          : 'TEST-' + ref.slice(-8),
    }
  const username = setting('DIGIFLAZZ_USERNAME')
  const sign = createHash('md5')
    .update(username + setting('DIGIFLAZZ_KEY') + ref)
    .digest('hex')
  const res = await fetch('https://api.digiflazz.com/v1/transaction', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      ...details,
      username,
      sign,
      max_price: Number(o.maxCost),
      testing: true,
    }),
  })
  if (!res.ok) throw Error('Hasil belum pasti')
  return ((await res.json()) as { data: Result }).data
}
