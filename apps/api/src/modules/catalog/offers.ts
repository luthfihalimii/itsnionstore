import { BadRequestException, ConflictException } from '@nestjs/common'
import { ApiProperty } from '@nestjs/swagger'
import { IsBoolean, IsIn } from 'class-validator'
import type { Sku, SupplierOffer } from '@prisma/client'
import { audit, db, type Tx } from '../../db'
import { Version } from './dto'
import { localSuppliers, type row } from './provider'
import { conflict, lock } from './rules'

export const pilot = 'GAME170'
const spec = { nominal: 170, region: 'ID', mapping: 'ID_ZONE' }
const alternate = {
  ...spec,
  provider: 'nusademo',
  code: 'NUSA-170-ID',
  cost: 32000,
}
const primary = { ...spec, provider: 'digiflazz', code: pilot, cost: 33000 }

export function equivalent(offer: SupplierOffer) {
  const source = offer.provider === alternate.provider ? alternate : primary
  return (
    offer.provider === source.provider &&
    offer.code === source.code &&
    offer.bonus === 0 &&
    offer.nominal === spec.nominal &&
    offer.region === spec.region &&
    offer.mapping === spec.mapping &&
    offer.cost === BigInt(source.cost)
  )
}

export function matches(s: Pick<Sku, 'code' | 'brand' | 'name' | 'category'>) {
  return (
    s.code === pilot &&
    s.brand === 'Arena Demo' &&
    s.name === 'Arena Demo 170 Koin' &&
    s.category === 'Games'
  )
}

// Keep the storefront price projection on the chosen offer across catalog syncs.
export async function projectPilot(tx: Tx, rows: ReturnType<typeof row>[]) {
  const item = rows.find((r) => r.code === pilot)
  if (!localSuppliers() || !item) return false
  if (!matches(item) || item.cost !== primary.cost)
    throw Error('Spesifikasi GAME170 berubah')
  const sku = await tx.sku.findUnique({ where: { code: pilot } })
  if (sku?.supplier === alternate.provider) item.cost = alternate.cost
  return true
}

export async function seedOffers(tx: Tx, at: Date) {
  const sku = await tx.sku.findUniqueOrThrow({ where: { code: pilot } })
  await tx.supplierOffer.createMany({
    data: [primary, alternate].map((o) => ({ ...o, skuId: sku.id })),
    skipDuplicates: true,
  })
  const offers = await tx.supplierOffer.findMany({ where: { skuId: sku.id } })
  for (const offer of offers.filter(equivalent)) {
    const { provider, code, cost } = offer
    const last = await tx.supplierPrice.findFirst({
      where: { provider, code },
      orderBy: { id: 'desc' },
    })
    if (last?.cost !== cost)
      await tx.supplierPrice.create({ data: { provider, code, cost, at } })
    if (provider === alternate.provider)
      await tx.account.update({
        where: { supplier: provider },
        data: { catalogAt: at },
      })
  }
}

class SupplierInput extends Version {
  @ApiProperty() @IsIn(['digiflazz', 'nusademo']) provider!: string
}
export class Availability extends SupplierInput {
  @ApiProperty() @IsBoolean() enabled!: boolean
}

export async function setAvailability(actor: string, input: Availability) {
  if (!localSuppliers()) throw new BadRequestException('Khusus simulasi lokal.')
  return db.$transaction(async (tx) => {
    await lock(tx)
    const supplier = input.provider
    const saved = await tx.account.updateMany({
      where: { supplier, version: input.version },
      data: { enabled: input.enabled, version: { increment: 1 } },
    })
    if (!saved.count) conflict()
    await audit(tx, actor, 'SUPPLIER_AVAILABILITY', supplier, {
      enabled: input.enabled,
      version: input.version + 1,
    })
    return { version: input.version + 1 }
  })
}

export function canRoute(
  sku: Sku & {
    offers: SupplierOffer[]
    product: { mapping: string; category: string } | null
  },
) {
  return (
    matches(sku) &&
    sku.present &&
    sku.offers.length === 2 &&
    sku.offers.every(equivalent) &&
    sku.product?.mapping === spec.mapping &&
    sku.product.category === 'Game' &&
    !sku.autoMargin &&
    !sku.failRate
  )
}

export class PickOffer extends SupplierInput {
  @ApiProperty() @IsBoolean() enableOther!: boolean
}

export async function choose(actor: string, input: PickOffer) {
  if (!localSuppliers()) throw new BadRequestException('Khusus simulasi lokal.')
  return db.$transaction(async (tx) => {
    await lock(tx)
    const sku = await tx.sku.findUniqueOrThrow({
      where: { code: pilot },
      include: { offers: true, product: true },
    })
    if (sku.version !== input.version) conflict()
    const account = await tx.account.findUniqueOrThrow({
      where: { supplier: input.provider },
    })
    if (!account.enabled)
      throw new ConflictException('Aktifkan supplier terlebih dahulu.')
    const offer = sku.offers.find((o) => o.provider === input.provider)
    if (!offer || !canRoute(sku))
      throw new ConflictException(
        'Sinkronkan GAME170 dan petakan ID pemain + zona tanpa aturan otomatis.',
      )
    for (const item of sku.offers) {
      await tx.supplierOffer.update({
        where: { skuId_provider: { skuId: sku.id, provider: item.provider } },
        data: {
          enabled: item.provider === offer.provider || input.enableOther,
        },
      })
    }
    const updated = await tx.sku.update({
      where: { id: sku.id },
      data: {
        routePriority: 'manual',
        failover: false,
        supplier: offer.provider,
        cost: offer.cost,
        version: { increment: 1 },
      },
    })
    await audit(tx, actor, 'SUPPLIER_SELECTED', sku.id, {
      previous: sku.supplier,
      provider: offer.provider,
      code: offer.code,
      cost: String(offer.cost),
      enableOther: input.enableOther,
      version: updated.version,
    })
    return { version: updated.version }
  })
}

export class Routing extends Version {
  @ApiProperty()
  @IsIn(['manual', 'cost', 'digiflazz', 'nusademo'])
  priority!: string
  @ApiProperty() @IsBoolean() failover!: boolean
}
export async function configureRouting(actor: string, input: Routing) {
  if (!localSuppliers() || (input.priority === 'manual' && input.failover))
    throw new BadRequestException('Khusus simulasi lokal dan mode otomatis.')
  return db.$transaction(async (tx) => {
    await lock(tx)
    const sku = await tx.sku.findUniqueOrThrow({
      where: { code: pilot },
      include: { offers: true, product: true },
    })
    if (sku.version !== input.version) conflict()
    if (input.priority !== 'manual' && !canRoute(sku))
      throw new ConflictException(
        'Periksa pemetaan, penawaran dan aturan GAME170.',
      )
    const { version } = await tx.sku.update({
      where: { id: sku.id },
      data: {
        routePriority: input.priority,
        failover: input.failover,
        version: { increment: 1 },
      },
    })
    await audit(tx, actor, 'SUPPLIER_ROUTING', sku.id, {
      priority: input.priority,
      failover: input.failover,
      version,
    })
    return { version }
  })
}
