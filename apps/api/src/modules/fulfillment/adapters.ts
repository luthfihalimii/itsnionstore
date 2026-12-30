import { integer, localSuppliers, read } from '../catalog/provider'
import type { SupplierAdapter } from './contract'
import * as digi from './digiflazz'
import * as nusa from './nusa'

// Both providers check by repeating the original reference. Never generate one here.
const digiflazz: SupplierAdapter = {
  supports: (order) => order.supplier === 'digiflazz',
  async balance() {
    const data = (await read('balance')) as { deposit: unknown }
    return { snapshot: BigInt(integer(data.deposit)) }
  },
  send: (order, ref) => digi.send(order, ref),
  check: (order, ref) => digi.send(order, ref),
}
const nusademo: SupplierAdapter = {
  supports: nusa.supports,
  async balance() {
    if (!localSuppliers()) throw Error('Nusa Demo hanya untuk simulasi lokal')
    // This fixture has no external balance feed. Apply settled costs locally.
    return { opening: 40000n }
  },
  send: (order, ref) => nusa.send(order, ref),
  check: (order, ref) => nusa.send(order, ref),
}
export function adapterFor(provider: string) {
  if (provider === 'digiflazz') return digiflazz
  if (provider === 'nusademo' && localSuppliers()) return nusademo
  return null
}
