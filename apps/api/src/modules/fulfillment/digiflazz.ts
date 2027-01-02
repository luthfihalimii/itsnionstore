import { liveProviders } from '../../provider-mode'
import { createHash, createHmac } from 'node:crypto'
import type { Order } from '@prisma/client'
import { target, type Result } from './contract'
import { setting } from '../../db'
import { key } from '../auth/security'
import {
  billCategories,
  demoBill,
  demoVoucher,
  demoWallet,
  fixture,
  isVoucher,
  localPayments,
} from '../catalog/provider'

export const voucherPattern = /^DEMO-[A-F0-9]{12}$/

export function simulationCase(o: Pick<Order, 'category' | 'supplierCode'>) {
  if (billCategories.includes(o.category) || demoBill(o.supplierCode))
    return 'BILL_SIMULATION_ONLY'
  if (isVoucher(o.category) || demoVoucher(o.supplierCode))
    return 'VOUCHER_SIMULATION_ONLY'
  if (o.category === 'E-wallet' || o.supplierCode === demoWallet.code)
    return 'WALLET_SIMULATION_ONLY'
}

export { target, type Result } from './contract'
export function validSubmission(ref: string, maxCost: bigint) {
  return !!ref.trim() && maxCost > 0n && Number.isSafeInteger(Number(maxCost))
}

export async function send(o: Order, ref: string): Promise<Result> {
  if (o.billId || simulationCase(o) === 'BILL_SIMULATION_ONLY')
    throw Error('Tagihan tidak memakai jalur prabayar.')
  const details = {
    ref_id: ref,
    buyer_sku_code: o.supplierCode,
    customer_no: target(o),
  }
  if (
    o.supplierCode === 'GAME85' &&
    process.env.FIXTURE_GAME85_FAILURE === 'true' &&
    localPayments()
  )
    return { ...details, status: 'Gagal', rc: '02' }
  if (fixture())
    return {
      ...details,
      status: 'Sukses',
      rc: '00',
      price: String(o.cost),
      sn: isVoucher(o.category)
        ? 'DEMO-' +
          createHmac('sha256', key('PROVIDER_DATA_KEY'))
            .update('voucher:' + ref)
            .digest('hex')
            .slice(0, 12)
            .toUpperCase()
        : o.category === 'Token PLN'
          ? '01234567890123456789'
          : 'TEST-' + ref.slice(-8),
    }
  if (simulationCase(o))
    throw Error('Produk demo hanya tersedia dalam simulasi.')
  const live = liveProviders()
  if (live && !validSubmission(ref, o.maxCost))
    throw Error('Periksa referensi dan batas modal DigiFlazz')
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
      testing: !live,
    }),
  })
  if (!res.ok) throw Error('Hasil belum pasti')
  return ((await res.json()) as { data: Result }).data
}
