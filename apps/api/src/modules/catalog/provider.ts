import { createHash } from 'node:crypto'
import { setting } from '../../db'
export const demoWallet = {
  code: 'WALLET-10',
  brand: 'Dompet Demo',
  nominal: '10000',
}
export { isVoucher, voucherCategories } from '@topup/shared'
export const bills = [
  {
    code: 'BILL-PLN',
    category: 'PLN Pascabayar',
    brand: 'Listrik Demo',
    group: 'Pascabayar',
    penalty: 0,
  },
  {
    code: 'BILL-PDAM-A',
    category: 'PDAM',
    brand: 'Air Utara Demo',
    group: 'Kota Utara',
    penalty: 500,
  },
  {
    code: 'BILL-PDAM-B',
    category: 'PDAM',
    brand: 'Air Selatan Demo',
    group: 'Kota Selatan',
    penalty: 0,
  },
  {
    code: 'BILL-BPJS',
    category: 'BPJS',
    brand: 'Kesehatan Demo',
    group: 'Mandiri',
    penalty: 0,
  },
  {
    code: 'BILL-NET-A',
    category: 'Internet',
    brand: 'Serat Demo',
    group: 'Fiber rumah',
    penalty: 0,
  },
  {
    code: 'BILL-NET-B',
    category: 'Internet',
    brand: 'Radio Demo',
    group: 'Nirkabel',
    penalty: 0,
  },
  {
    code: 'BILL-CREDIT',
    category: 'Angsuran',
    brand: 'Kredit Demo',
    group: 'Multifinance',
    penalty: 1000,
  },
].map((b) => ({
  ...b,
  name: b.group + ' · ' + b.brand,
  cost: 10000 + b.penalty,
}))
export const billCategories = [...new Set(bills.map((b) => b.category))]
export function demoBill(code: string) {
  return bills.find((b) => b.code === code)
}
const vouchers = [
  {
    code: 'VOUCHER-10',
    category: 'Voucher game',
    brand: 'Arena Demo',
    nominal: '10000',
    name: 'Voucher Arena Demo Rp10.000',
    cost: 10000,
    terms:
      'Indonesia · PC · Tukarkan sekali di menu Voucher Arena Demo dalam 30 hari sejak pengiriman.',
  },
  {
    code: 'STEAM-ID',
    category: 'Voucher game',
    brand: 'Steam Wallet Demo',
    nominal: 'IDR 10000',
    name: 'Steam Wallet Demo · IDR 10.000',
    cost: 10000,
    terms:
      'Indonesia · Akun Steam Indonesia dengan dompet IDR. Masukkan kode di menu dompet simulasi dalam 30 hari.',
  },
  {
    code: 'STEAM-US',
    category: 'Voucher game',
    brand: 'Steam Wallet Demo',
    nominal: 'USD 1',
    name: 'Steam Wallet Demo · USD 1',
    cost: 16000,
    terms:
      'Amerika Serikat · Akun Steam Amerika Serikat dengan dompet USD. Masukkan kode di menu dompet simulasi dalam 30 hari.',
  },
  {
    code: 'PLAY-ID',
    category: 'Voucher aplikasi',
    brand: 'Google Play Demo',
    nominal: 'IDR 10000',
    name: 'Google Play Demo · IDR 10.000',
    cost: 10000,
    terms:
      'Indonesia · Akun Android wilayah Indonesia, saldo IDR. Gunakan menu Tukar kode simulasi dalam 30 hari.',
  },
  {
    code: 'FILM-TRIAL',
    category: 'Voucher hiburan',
    brand: 'Sinema Demo',
    nominal: 'Trial 7',
    name: 'Sinema Demo · Uji coba 7 hari',
    cost: 5000,
    terms:
      'Indonesia · Khusus akun baru. Aktif 7 hari. Pilih Mulai uji coba dan masukkan kode dalam 30 hari.',
  },
  {
    code: 'FILM-RENEW',
    category: 'Voucher hiburan',
    brand: 'Sinema Demo',
    nominal: 'Renew 30',
    name: 'Sinema Demo · Perpanjangan 30 hari',
    cost: 20000,
    terms:
      'Indonesia · Khusus akun aktif. Tambah 30 hari. Pilih Perpanjang dan masukkan kode dalam 30 hari.',
  },
]
export function demoVoucher(code: string) {
  return vouchers.find((v) => v.code === code)
}
export function fixture() {
  if (setting('SUPPLIER') === 'digiflazz') return false
  if (
    process.env.SUPPLIER !== 'fixture' ||
    process.env.NODE_ENV === 'production'
  )
    throw Error('SUPPLIER')
  return true
}
export function localPayments() {
  return fixture() && process.env.DOKU_SANDBOX !== 'true'
}
// Private VPS staging also uses fixture payments. Only a loopback storefront
// may manage or spend the second simulated deposit.
export function localSuppliers() {
  if (!localPayments()) return false
  const origin = process.env.WEB_ORIGIN
  if (!origin) return false
  const url = new URL(origin)
  return (
    url.origin === origin &&
    ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  )
}
export async function read(kind: string) {
  const catalog = kind === 'catalog'
  if (fixture()) {
    if (!catalog) return { deposit: 40000 }
    const games = [85, 170].map((n, i) => ({
      buyer_sku_code: 'GAME' + n,
      product_name: 'Arena Demo ' + n + ' Koin',
      brand: 'Arena Demo',
      category: 'Games',
      price: 22000 + i * 11000,
      buyer_product_status: true,
      seller_product_status: true,
      stock: 10,
      unlimited_stock: false,
      start_cut_off: '00:00',
      end_cut_off: '00:00',
    }))
    const extras = [
      ['PULSA-A', 'Pulsa', 'Seluler A', 'Pulsa 10.000'],
      ['PULSA-B', 'Pulsa', 'Seluler B', 'Pulsa 10.000'],
      ['DATA-7', 'Data', 'Seluler A', '5 GB 7 hari'],
      ['DATA-30', 'Data', 'Seluler A', '5 GB 30 hari'],
      ['PLN-20', 'PLN', 'PLN', 'Token 20.000'],
    ].map(([buyer_sku_code, category, brand, product_name]) => ({
      ...games[0],
      buyer_sku_code,
      category,
      brand,
      product_name,
      price: category === 'PLN' ? 20000 : 10000,
    }))
    if (!localPayments()) return [...games, ...extras]
    if (process.env.FIXTURE_GAME85_COST)
      games[0].price = integer(process.env.FIXTURE_GAME85_COST)
    const codes = [
      {
        ...demoWallet,
        category: 'E-wallet',
        name: 'Saldo 10.000',
        cost: 10000,
      },
      ...vouchers,
      ...bills,
    ].map((v) => ({
      ...games[0],
      buyer_sku_code: v.code,
      category: v.category,
      brand: v.brand,
      product_name: v.name,
      price: v.cost,
    }))
    return [...games, ...extras, ...codes]
  }
  const username = setting('DIGIFLAZZ_USERNAME')
  const sign = createHash('md5')
    .update(
      username + setting('DIGIFLAZZ_KEY') + (catalog ? 'pricelist' : 'depo'),
    )
    .digest('hex')
  const response = await fetch(
    'https://api.digiflazz.com/v1/' + (catalog ? 'price-list' : 'cek-saldo'),
    {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        username,
        sign,
        cmd: catalog ? 'prepaid' : 'deposit',
      }),
    },
  )
  if (!response.ok) throw Error('DigiFlazz')
  return ((await response.json()) as { data: unknown }).data
}
export function integer(value: unknown) {
  if (typeof value === 'string' && /^\d+$/.test(value)) value = Number(value)
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw Error('Angka tidak valid')
  return value
}
function field(v: unknown) {
  if (typeof v !== 'string' || !v.trim() || v.length > 512)
    throw Error('Format katalog')
  return v.trim()
}
function hour(value: unknown) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(field(value))) throw Error('Jadwal')
  return field(value)
}
export function row(s: Record<string, unknown>) {
  const buyer = s.buyer_product_status,
    seller = s.seller_product_status,
    cost = integer(s.price)
  if (
    !cost ||
    typeof buyer !== 'boolean' ||
    typeof seller !== 'boolean' ||
    typeof s.unlimited_stock !== 'boolean'
  )
    throw Error('SKU')
  return {
    code: field(s.buyer_sku_code),
    name: field(s.product_name),
    brand: field(s.brand),
    category: field(s.category),
    cost,
    buyer,
    seller,
    stock: s.unlimited_stock ? null : integer(s.stock),
    start: hour(s.start_cut_off),
    end: hour(s.end_cut_off),
  }
}
