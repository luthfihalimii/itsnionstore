import type { Order } from '@prisma/client'
import { open, key } from '../auth/security'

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

export type Deposit = { snapshot: bigint } | { opening: bigint }
export interface SupplierAdapter {
  supports(order: Order): boolean
  balance(): Promise<Deposit>
  send(order: Order, ref: string): Promise<Result>
  check(order: Order, ref: string): Promise<Result>
}
