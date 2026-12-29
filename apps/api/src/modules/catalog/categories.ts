import { BadRequestException } from '@nestjs/common'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import {
  Equals,
  Matches,
  ValidateIf,
  IsIn,
  IsInt,
  Min,
  Max,
  Length,
} from 'class-validator'
import type { Sku } from '@prisma/client'
import type { Specification } from '@topup/shared'
import {
  billCategories,
  demoBill,
  demoVoucher,
  demoWallet,
  fixture,
  isVoucher,
} from './provider'

export function validWallet(s: Sku, label = s.label) {
  return (
    fixture() &&
    s.code === demoWallet.code &&
    s.brand === demoWallet.brand &&
    label === demoWallet.nominal
  )
}
export function voucherInfo(s: Sku) {
  const v = demoVoucher(s.code)
  if (
    !v ||
    !fixture() ||
    s.brand !== v.brand ||
    s.name !== v.name ||
    s.category !== v.category
  )
    return
  return { nominal: v.nominal, terms: v.terms + ' Hanya simulasi.' }
}

export function category(source: string) {
  switch (source.trim().toLowerCase()) {
    case 'games':
    case 'game':
      return 'Game'
    case 'pulsa':
      return 'Pulsa'
    case 'e-wallet':
      return fixture() ? 'E-wallet' : null
    case 'data':
    case 'paket data':
      return 'Paket data'
    case 'pln':
    case 'token pln':
      return 'Token PLN'
    default:
      return (isVoucher(source) || billCategories.includes(source)) && fixture()
        ? source
        : null
  }
}
export class SpecInput implements Specification {
  @ApiProperty() @Equals(true) verified!: true
  @ApiPropertyOptional()
  @ValidateIf((_, v) => v !== undefined)
  @Matches(/^08\d{1,4}(,08\d{1,4}){0,49}$/)
  prefixes?: string
  @ApiPropertyOptional()
  @ValidateIf((_, v) => v !== undefined)
  @Matches(/^(?:[1-9]\d{0,4}(?:[.,]\d{1,2})?|0[.,]\d?[1-9]) (MB|GB)$/)
  quota?: string
  @ApiPropertyOptional()
  @ValidateIf((_, v) => v !== undefined)
  @IsInt()
  @Min(1)
  @Max(3660)
  days?: number
  @ApiPropertyOptional()
  @ValidateIf((_, v) => v !== undefined)
  @Length(3, 200)
  @Matches(/\p{L}/u)
  bonus?: string
  @ApiPropertyOptional()
  @ValidateIf((_, v) => v !== undefined)
  @Length(3, 200)
  @Matches(/\p{L}/u)
  restrictions?: string
  @ApiPropertyOptional()
  @ValidateIf((_, v) => v !== undefined)
  @IsIn(['Nomor meter', 'ID pelanggan'])
  destination?: 'Nomor meter' | 'ID pelanggan'
  @ApiPropertyOptional()
  @ValidateIf((_, v) => v !== undefined)
  @IsInt()
  @Min(5)
  @Max(32)
  digits?: number
}
export function checkSpec(s: Sku, spec: SpecInput) {
  const kind = category(s.category)
  const allowed =
    kind === 'Token PLN'
      ? ['destination', 'digits']
      : kind === 'Paket data'
        ? ['prefixes', 'quota', 'days', 'bonus', 'restrictions']
        : kind === 'Pulsa' || kind === 'E-wallet'
          ? ['prefixes']
          : []
  const given = Object.entries(spec)
    .filter(([, v]) => v !== undefined)
    .map(([key]) => key)
    .filter((k) => k !== 'verified')
  if (
    (!allowed.length &&
      !isVoucher(kind) &&
      !billCategories.includes(kind ?? '')) ||
    given.length !== allowed.length ||
    given.some((k) => !allowed.includes(k))
  )
    throw new BadRequestException('Lengkapi spesifikasi sesuai kategori SKU.')
  if (
    [spec.bonus, spec.restrictions].some(
      (v) =>
        v &&
        /^(unknown|tidak tahu|belum jelas|tbd|belum diketahui)$/i.test(
          v.trim(),
        ),
    )
  )
    throw new BadRequestException('Periksa bonus dan syarat paket.')
}
export function describe(s: Sku) {
  const kind = category(s.category)
  const spec = s.spec as Specification | null
  if (!spec?.verified || kind === 'Game' || !kind) return { label: s.label }
  const bill = demoBill(s.code)
  if (bill)
    return {
      label: bill.name,
      interruption:
        s.start === s.end
          ? 'Tidak ada gangguan terjadwal'
          : s.start + '–' + s.end + ' WIB',
      group: bill.group,
      provider: bill.brand,
      destination: 'ID pelanggan',
      digits: 10,
    }
  if (isVoucher(kind)) return { label: s.name, terms: voucherInfo(s)?.terms }
  if (kind === 'Token PLN')
    return {
      label: 'Token Rp' + BigInt(s.label).toLocaleString('id-ID'),
      destination: spec.destination,
      digits: spec.digits,
    }
  const label =
    kind === 'E-wallet'
      ? 'Saldo Rp' + BigInt(s.label).toLocaleString('id-ID')
      : kind === 'Pulsa'
        ? 'Pulsa Rp' + BigInt(s.label).toLocaleString('id-ID')
        : spec.quota + ' · ' + spec.days + ' hari · ' + s.label
  const terms =
    kind === 'Paket data'
      ? 'Bonus: ' + spec.bonus + ' · Syarat: ' + spec.restrictions
      : undefined
  return {
    label,
    terms,
    operator: s.brand,
    prefixes: spec.prefixes?.split(','),
  }
}
export function validTarget(s: Sku, value: string) {
  const kind = category(s.category)
  const spec = s.spec as Specification | null
  if (kind === 'Game') return true
  if (!spec?.verified) return false
  if (billCategories.includes(kind ?? '')) return /^\d{10}$/.test(value)
  if (kind === 'Token PLN') return value.length === spec.digits
  return (
    /^08\d{8,11}$/.test(value) &&
    spec.prefixes?.split(',').some((p) => value.startsWith(p))
  )
}
