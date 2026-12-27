import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Req,
} from '@nestjs/common'
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  IsUUID,
  Matches,
  Max,
  Min,
} from 'class-validator'

import type { Promotion } from '@prisma/client'
import { db, audit, type Tx, setting } from '../../db'
import { Storefront, type AdminRequest } from '../auth/auth'
import { balance, lock, price, view } from './rules'
import { describe } from './categories'

export const promoPattern = /^[A-Z0-9-]{3,32}$/
export const localTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/
export function wibDate(value: string) {
  const date = new Date(value + ':00+07:00')
  if (
    !Number.isFinite(+date) ||
    new Date(+date + 25200000).toISOString().slice(0, 16) !== value
  )
    throw new BadRequestException('Tanggal WIB tidak valid.')
  return date
}

class Switch {
  @IsBoolean() active!: boolean
}
class Campaign {
  @Matches(promoPattern) code!: string
  @IsUUID() skuId!: string
  @IsBoolean() flash!: boolean
  @IsInt() @Min(1) @Max(2147483647) discount!: number
  @IsInt() @Min(0) @Max(2147483647) minimum!: number
  @IsInt() @Min(1) @Max(1000000) quota!: number
  @IsInt() @Min(1) @Max(1000000) perGuest!: number
  @Matches(localTime) starts!: string
  @Matches(localTime) ends!: string
}
class Group {
  @Matches(/^[A-Za-z0-9][A-Za-z0-9 -]{0,48}$/) name!: string
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @ArrayMaxSize(500)
  @Matches(/^[a-z0-9-]{1,100}$/, { each: true })
  slugs!: string[]
  @IsInt() @Min(0) @Max(9999) sort!: number
  @IsBoolean() published!: boolean
}
export async function paused(tx: Tx) {
  return (
    setting('CHECKOUT_PAUSED') === 'true' ||
    (
      await tx.account.findUniqueOrThrow({
        where: { id: 1 },
        select: { maintenance: true },
      })
    ).maintenance
  )
}
const usage = { paymentStatus: { not: 'EXPIRED' } }
async function counts(tx: Tx, codes: string[]) {
  const rows = await tx.order.groupBy({
    by: ['promoCode'],
    where: { ...usage, promoCode: { in: codes } },
    _count: true,
  })
  return new Map(rows.map((r) => [r.promoCode, r._count]))
}
function allowed(
  p: Pick<Promotion, 'minimum' | 'discount'>,
  base: ReturnType<typeof price>,
) {
  return (
    base.total > p.discount &&
    base.total >= p.minimum &&
    base.contribution - BigInt(p.discount) >= base.minimum
  )
}
export async function discountFor(
  tx: Tx,
  code: string,
  skuId: string,
  base: ReturnType<typeof price>,
  guestId?: string,
) {
  const p = await tx.promotion.findUnique({ where: { code } })
  const now = new Date()
  function refuse(message: string): never {
    throw new ConflictException({ code: 'PROMO_INVALID', message })
  }
  if (!p?.active || p.skuId !== skuId || now < p.starts || now >= p.ends)
    return refuse('Kode tidak berlaku untuk produk atau waktu ini.')
  if (base.total < p.minimum)
    return refuse('Minimum pembelian belum terpenuhi.')
  if (!allowed(p, base))
    return refuse('Potongan tidak tersedia pada harga saat ini.')
  const where = { ...usage, promoCode: code }
  if ((await tx.order.count({ where })) >= p.quota)
    return refuse('Kuota promo habis.')
  if (
    guestId &&
    (await tx.order.count({ where: { ...where, guestId } })) >= p.perGuest
  )
    return refuse('Batas promo untuk sesi ini tercapai.')
  return BigInt(p.discount)
}
@Storefront()
@Controller()
export class Offers {
  @Get('flash-sales') async flash() {
    const now = new Date()
    const promos = await db.promotion.findMany({
      where: {
        active: true,
        flash: true,
        starts: { lte: now },
        ends: { gt: now },
      },
      orderBy: { ends: 'asc' },
    })
    if (!promos.length) return { now, items: [] }
    const skus = await db.sku.findMany({
      where: { id: { in: promos.map((p) => p.skuId) } },
      include: { product: true },
    })
    const used = await counts(
      db,
      promos.map((p) => p.code),
    )
    const byId = new Map(skus.map((s) => [s.id, s]))
    const funds = await balance(db)
    return {
      now,
      items: promos.flatMap((p) => {
        const s = byId.get(p.skuId)
        if (!s?.product) return []
        const item = view(s, funds)
        if (!item.available || !allowed(p, item.price)) return []
        return [
          {
            skuId: s.id,
            slug: s.product.slug,
            name: s.product.name,
            label: describe(s).label,
            code: p.code,
            ends: p.ends,
            remaining: Math.max(0, p.quota - (used.get(p.code) ?? 0)),
            total: item.price.total,
            discount: p.discount,
          },
        ]
      }),
    }
  }
}
@Controller('admin/store')
export class StoreTools {
  @Get() async get() {
    const promos = await db.promotion.findMany({ orderBy: { starts: 'desc' } })
    const used = await counts(
      db,
      promos.map((p) => p.code),
    )
    return {
      paused: await paused(db),
      forced: setting('CHECKOUT_PAUSED') === 'true',
      promos: promos.map((p) => ({ ...p, used: used.get(p.code) ?? 0 })),
      groups: await db.collection.findMany({ orderBy: { sort: 'asc' } }),
      products: await db.product.findMany({
        orderBy: { name: 'asc' },
        select: {
          slug: true,
          name: true,
          skus: { select: { id: true, code: true, label: true } },
        },
      }),
    }
  }
  @Patch('maintenance') maintenance(
    @Req() req: AdminRequest,
    @Body() input: Switch,
  ) {
    return db.$transaction(async (tx) => {
      await tx.account.update({
        where: { id: 1 },
        data: { maintenance: input.active },
      })
      await audit(tx, req.actor, 'MAINTENANCE', 'store', {
        active: input.active,
      })
      return { paused: await paused(tx) }
    })
  }
  @Post('groups') async group(@Req() req: AdminRequest, @Body() input: Group) {
    const name = input.name.trim()
    if (
      ['game', 'pulsa', 'paket data', 'token pln', 'semua', 'favorit'].includes(
        name.toLowerCase(),
      )
    )
      throw new BadRequestException('Gunakan nama kategori khusus.')
    if (
      (await db.product.count({ where: { slug: { in: input.slugs } } })) !==
      input.slugs.length
    )
      throw new BadRequestException('Produk tidak ditemukan.')
    return db.$transaction(async (tx) => {
      const data = { ...input, name }
      await tx.collection.upsert({
        where: { name },
        create: data,
        update: data,
      })
      await audit(tx, req.actor, 'STORE_CATEGORY', name, data)
      return { name }
    })
  }
  @Post('groups/:name/remove') remove(
    @Req() req: AdminRequest,
    @Param('name') name: string,
  ) {
    return db.$transaction(async (tx) => {
      await tx.collection.delete({ where: { name } })
      await audit(tx, req.actor, 'REMOVE_CATEGORY', name)
      return { name }
    })
  }
  @Post('promos') create(@Req() req: AdminRequest, @Body() input: Campaign) {
    return db.$transaction(async (tx) => {
      await lock(tx)
      const starts = wibDate(input.starts),
        ends = wibDate(input.ends)
      const sku = await tx.sku.findUniqueOrThrow({ where: { id: input.skuId } })
      if (starts >= ends || +ends <= Date.now() || input.perGuest > input.quota)
        throw new BadRequestException('Periksa periode dan batas promo.')
      if (!allowed(input, price(sku)))
        throw new BadRequestException(
          'Periksa minimum belanja dan margin setelah diskon.',
        )
      const p = await tx.promotion.create({ data: { ...input, starts, ends } })
      await audit(tx, req.actor, 'CREATE_PROMO', p.code, { ...input })
      return p
    })
  }
  @Patch('promos/:code') toggle(
    @Req() req: AdminRequest,
    @Param('code') code: string,
    @Body() input: Switch,
  ) {
    return db.$transaction(async (tx) => {
      await lock(tx)
      const p = await tx.promotion.update({
        where: { code },
        data: { active: input.active },
      })
      await audit(tx, req.actor, 'PROMO_STATUS', code, { active: input.active })
      return p
    })
  }
}
