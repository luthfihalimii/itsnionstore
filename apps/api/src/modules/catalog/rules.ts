import { category, voucherInfo, validWallet } from './categories'
import {
  billCategories,
  demoBill,
  fixture,
  localPayments,
  isVoucher,
} from './provider'
import type { Specification } from '@topup/shared'
import type { Sku, Account } from '@prisma/client'
import { ConflictException } from '@nestjs/common'
import { amount, type Tx } from '../../db'
export function price(
  s: Pick<Sku, 'cost' | 'markup' | 'mode'> &
    Partial<Pick<Sku, 'autoTotal' | 'autoMargin'>>,
) {
  const total =
    s.autoTotal ??
    s.cost + (s.mode === 'RP' ? s.markup : (s.cost * s.markup + 9999n) / 10000n)
  const fee = amount('CHANNEL_FEE'),
    floor = amount('MIN_MARGIN'),
    margin = BigInt(s.autoMargin ?? 0),
    minimum = margin > floor ? margin : floor,
    contribution = total - fee - s.cost
  return {
    total,
    fee,
    minimum,
    contribution,
    maxCost: total - fee - minimum,
    shortfall: contribution < minimum ? minimum - contribution : 0n,
  }
}
export async function lock(tx: Tx) {
  await tx.$queryRaw`SELECT id FROM "Account" WHERE id=1 FOR UPDATE`
}
export async function balance(tx: Tx) {
  const account = await tx.account.findUniqueOrThrow({ where: { id: 1 } })
  const sums = await tx.reservation.aggregate({
    _sum: { amount: true },
    where: { releasedAt: null },
  })
  return funds(account, sums._sum.amount ?? 0n)
}
function funds(a: Account, reserved: bigint) {
  const buffer = amount('BALANCE_BUFFER'),
    warning = amount('BALANCE_WARNING')
  const effective =
    a.balance === null ? null : a.balance - reserved - a.debit - buffer
  const fresh = (date: Date | null, minutes: number) =>
    !!date && Date.now() - date.getTime() <= minutes * 60000
  const { source: _, ...snapshot } = a
  return {
    ...snapshot,
    reserved,
    buffer,
    warning,
    effective,
    valid: a.verified && fresh(a.observed, 10) && effective !== null,
    low: effective !== null && effective <= warning,
    catalogValid: fresh(a.catalogAt, 30),
  }
}
const clock = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Jakarta',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
export function view(
  s: Sku,
  b: ReturnType<typeof funds>,
  time = clock.format(new Date()),
) {
  const p = price(s),
    reasons: string[] = []
  const kind = category(s.category)
  if (!kind || (kind !== 'Game' && !s.spec))
    reasons.push('Spesifikasi belum diverifikasi')
  if (kind === 'E-wallet' && !validWallet(s))
    reasons.push('Di luar batas simulasi e-wallet')
  const bill = demoBill(s.code)
  if (
    (bill || billCategories.includes(s.category)) &&
    (!fixture() ||
      !bill ||
      bill.category !== s.category ||
      bill.brand !== s.brand ||
      bill.name !== s.name ||
      s.label !== bill.brand ||
      BigInt(bill.cost) !== s.cost ||
      !(s.spec as Specification | null)?.verified)
  )
    reasons.push('Periksa penyedia dan spesifikasi tagihan simulasi')
  const voucher = voucherInfo(s)
  if (isVoucher(kind)) {
    const spec = s.spec as Specification | null
    if (
      !voucher ||
      voucher.nominal !== s.label ||
      !spec?.verified ||
      spec.terms !== voucher.terms
    )
      reasons.push('Periksa nominal dan ketentuan voucher')
    if (kind === 'Voucher aplikasi') {
      const age = Date.now() - Date.parse(spec?.verifiedAt ?? '')
      if (!(age >= 0 && age < 86400000))
        reasons.push('Verifikasi ulang distribusi voucher setiap 24 jam')
    }
  }
  if (s.supplier === 'nusademo' && (!localPayments() || s.code !== 'GAME170'))
    reasons.push('Nusa Demo hanya tersedia dalam simulasi lokal')
  if (!s.active) reasons.push('Nonaktif di toko')
  if (s.priceHeld)
    reasons.push('Perubahan harga melewati batas. Periksa harga.')
  else if (s.autoMargin && s.autoCost !== s.cost)
    reasons.push('Harga menunggu perhitungan ulang')
  if (s.heldUntil) reasons.push('Gangguan supplier terkonfirmasi')
  if (p.total > amount('MAX_TOTAL')) reasons.push('Melebihi batas transaksi')
  if (!s.productId || !s.label) reasons.push('Belum dipetakan')
  if (!s.present || !s.buyer || !s.seller)
    reasons.push('Supplier tidak tersedia')
  if (s.stock === 0) reasons.push('Stok habis')
  if (
    s.start < s.end
      ? time >= s.start && time < s.end
      : s.start > s.end && (time >= s.start || time < s.end)
  )
    reasons.push('Jadwal gangguan')
  if (p.shortfall) reasons.push('Margin kurang')
  if (!b.catalogValid) reasons.push('Katalog usang')
  if (!b.valid) reasons.push('Saldo belum terverifikasi atau usang')
  else if (b.effective! < p.maxCost) reasons.push('Saldo kurang')
  return { ...s, voucher, price: p, reasons, available: !reasons.length }
}
export function conflict(): never {
  throw new ConflictException('VERSION_CONFLICT')
}
