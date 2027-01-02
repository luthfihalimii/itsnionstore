import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Req,
} from '@nestjs/common'
import { ApiPropertyOptional, ApiCookieAuth } from '@nestjs/swagger'
import {
  Routing,
  configureRouting,
  Availability,
  setAvailability,
  choose,
  PickOffer,
  pilot,
} from './offers'
import { Prisma } from '@prisma/client'
import { Type } from 'class-transformer'
import {
  category,
  SpecInput,
  checkSpec,
  voucherInfo,
  validWallet,
} from './categories'
import {
  ValidateNested,
  IsObject,
  IsBoolean,
  IsIn,
  Matches,
  ValidateIf,
} from 'class-validator'
import { db, audit } from '../../db'
import type { AdminRequest } from '../auth/auth'
import { PriceInput, ProductInput, Version } from './dto'
import { balance, price, view, lock, conflict } from './rules'
import { enqueue } from './sync'
import {
  billCategories,
  fixture,
  isVoucher,
  localPayments,
  localSuppliers,
} from './provider'
import type { Mode } from '@topup/shared'
class Edit extends Version {
  @ApiPropertyOptional({ type: SpecInput })
  @ValidateIf((_, v) => v !== undefined)
  @IsObject()
  @ValidateNested()
  @Type(() => SpecInput)
  spec?: SpecInput
  @ApiPropertyOptional()
  @ValidateIf((b) => b.active !== undefined)
  @IsBoolean()
  active?: boolean
  @ApiPropertyOptional()
  @ValidateIf(
    (b) =>
      (b.active === undefined && b.spec === undefined) || b.mode !== undefined,
  )
  @IsIn(['RP', 'PERCENT'])
  mode?: Mode
  @ApiPropertyOptional()
  @ValidateIf(
    (b) =>
      (b.active === undefined && b.spec === undefined) ||
      b.markup !== undefined,
  )
  @Matches(/^\d{1,12}$/)
  markup?: string
}
@ApiCookieAuth('__Host-admin')
@Controller('admin')
export class CatalogController {
  @Get('balance') funds() {
    return db.$transaction(
      async (tx) => ({
        ...(await balance(tx)),
        fixture: fixture(),
        unpaid: await tx.reservation.groupBy({
          by: ['supplier'],
          where: { releasedAt: null, order: { paymentStatus: 'PENDING' } },
          _sum: { amount: true },
          _min: { createdAt: true },
        }),
      }),
      { isolationLevel: 'RepeatableRead' },
    )
  }
  @Post('catalog/sync') @HttpCode(202) async start(@Req() req: AdminRequest) {
    const { run } = await enqueue(req.actor)
    return { id: run }
  }
  @Get('catalog/sync/:id') status(@Param('id') run: string) {
    return db.job.findFirstOrThrow({
      where: { kind: 'catalog', run },
      select: { run: true, state: true, result: true },
    })
  }
  @Post('catalog/demo-credit') @HttpCode(200) credit(
    @Req() req: AdminRequest,
    @Body() input: Version,
  ) {
    if (!localSuppliers())
      throw new BadRequestException('Khusus simulasi lokal.')
    return db.$transaction(async (tx) => {
      await lock(tx)
      const saved = await tx.account.updateMany({
        where: {
          supplier: 'nusademo',
          version: input.version,
          verified: true,
          observed: { gte: new Date(Date.now() - 600000) },
          balance: { not: null },
        },
        data: { balance: { increment: 40000n }, version: { increment: 1 } },
      })
      if (!saved.count) conflict()
      await audit(tx, req.actor, 'DEMO_DEPOSIT', 'nusademo', {
        amount: '40000',
        version: input.version + 1,
      })
      return { version: input.version + 1 }
    })
  }
  @Patch('catalog/availability') availability(
    @Req() req: AdminRequest,
    @Body() input: Availability,
  ) {
    return setAvailability(req.actor, input)
  }
  @Post('catalog/routing') @HttpCode(200) routing(
    @Req() req: AdminRequest,
    @Body() input: Routing,
  ) {
    return configureRouting(req.actor, input)
  }
  @Post('catalog/supplier') @HttpCode(200) supplier(
    @Req() req: AdminRequest,
    @Body() input: PickOffer,
  ) {
    return choose(req.actor, input)
  }
  @Get('skus') list() {
    return db.$transaction(
      async (tx) => {
        const funds = await balance(tx)
        const rows = await tx.sku.findMany({ orderBy: { code: 'asc' } })
        return {
          offers: localSuppliers()
            ? await tx.supplierOffer.findMany({
                where: { sku: { code: pilot } },
                orderBy: { provider: 'asc' },
              })
            : [],
          skus: rows.map((s) => view(s, funds)),
          balance: funds,
          products: await tx.product.findMany({ orderBy: { sort: 'asc' } }),
          fixture: fixture(),
          localPayments: localPayments(),
          sync: await tx.job.findUnique({
            where: { kind: 'catalog' },
            select: { run: true, state: true, result: true },
          }),
        }
      },
      { isolationLevel: 'RepeatableRead' },
    )
  }
  @Get('products/:id') get(@Param('id') id: string) {
    return db.product.findUniqueOrThrow({
      where: { id },
      include: { skus: { orderBy: { sort: 'asc' } } },
    })
  }
  @Post('products') create(@Req() req: AdminRequest, @Body() b: ProductInput) {
    return this.save(req.actor, b)
  }
  @Patch('products/:id') edit(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() b: ProductInput,
  ) {
    return this.save(req.actor, b, id)
  }
  private save(actor: string, b: ProductInput, id?: string) {
    const { choices, version, ...data } = b
    if (choices.some((c) => !c?.id)) throw new BadRequestException()
    if (isVoucher(data.category) !== (data.example === ''))
      throw new BadRequestException('Periksa contoh tujuan sesuai kategori.')
    if (data.category !== 'Game' && data.mapping !== 'ID')
      throw new BadRequestException(
        'Gunakan tujuan tunggal untuk kategori ini.',
      )
    if ((data.mapping === 'ID') !== !data.zone)
      throw new BadRequestException('Periksa contoh zona.')
    return db.$transaction(async (tx) => {
      await lock(tx)
      if (id) {
        const current = await tx.product.findUniqueOrThrow({
          where: { id },
          include: { skus: true },
        })
        if (current.version !== version) conflict()
        if (
          current.skus.some((s) => s.supplier !== 'digiflazz') &&
          data.mapping !== 'ID_ZONE'
        )
          throw new ConflictException(
            'Kembalikan supplier utama sebelum mengubah skema tujuan.',
          )
        if (
          current.skus.some(
            (s) => s.autoMargin || s.failRate || s.routePriority !== 'manual',
          )
        )
          throw new ConflictException(
            'Matikan aturan otomatis sebelum mengubah pemetaan.',
          )
        if (current.skus.some((s) => s.active))
          throw new ConflictException(
            'Nonaktifkan SKU sebelum mengubah tujuan atau pemetaan.',
          )
        await tx.sku.updateMany({
          where: { productId: id, id: { notIn: choices.map((c) => c.id) } },
          data: {
            productId: null,
            label: '',
            spec: Prisma.DbNull,
            version: { increment: 1 },
          },
        })
      }
      const product = id
        ? await tx.product.update({
            where: { id },
            data: { ...data, version: { increment: 1 } },
          })
        : await tx.product.create({ data })
      const sources = await tx.sku.findMany({
        where: { id: { in: choices.map((c) => c.id) } },
      })
      for (const [sort, choice] of choices.entries()) {
        const source = sources.find((s) => s.id === choice.id)
        if (
          source &&
          source.supplier !== 'digiflazz' &&
          data.mapping !== 'ID_ZONE'
        )
          throw new BadRequestException(
            'Nusa Demo memerlukan ID pemain dan zona.',
          )
        if (!source || category(source.category) !== data.category)
          throw new BadRequestException('Kategori SKU dan produk harus sama.')
        if (
          isVoucher(data.category) &&
          (voucherInfo(source)?.nominal !== choice.label ||
            source.brand !== sources[0].brand)
        )
          throw new BadRequestException(
            'Periksa nominal dan gunakan satu merek voucher per produk.',
          )
        if (
          billCategories.includes(data.category) &&
          choice.label !== source.brand
        )
          throw new BadRequestException('Gunakan penyedia tagihan sesuai SKU.')
        if (data.category === 'E-wallet' && !validWallet(source, choice.label))
          throw new BadRequestException(
            'Simulasi Dompet Demo hanya menerima nominal 10000.',
          )
        if (
          ['Pulsa', 'Token PLN'].includes(data.category) &&
          !/^[1-9]\d{0,11}$/.test(choice.label)
        )
          throw new BadRequestException(
            'Isi nilai nominal dengan angka rupiah.',
          )
        const changed = await tx.sku.updateMany({
          where: {
            id: choice.id,
            version: choice.version,
            OR: [{ productId: null }, { productId: product.id }],
          },
          data: {
            productId: product.id,
            sort,
            label: choice.label,
            spec:
              source.productId !== product.id || source.label !== choice.label
                ? Prisma.DbNull
                : undefined,
            version: { increment: 1 },
          },
        })
        if (!changed.count) conflict()
      }
      await audit(
        tx,
        actor,
        'PRODUCT',
        product.id,
        JSON.parse(JSON.stringify(b)),
      )
      return product
    })
  }
  @Post('skus/:id/preview') @HttpCode(200) async preview(
    @Param('id') id: string,
    @Body() b: PriceInput,
  ) {
    const s = await db.sku.findUniqueOrThrow({ where: { id } })
    if (s.version !== b.version) conflict()
    return price({ cost: s.cost, mode: b.mode, markup: BigInt(b.markup) })
  }
  @Patch('skus/:id') update(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() b: Edit,
  ) {
    if (
      b.active !== undefined &&
      (b.mode !== undefined || b.markup !== undefined)
    )
      throw new BadRequestException()
    return db.$transaction(async (tx) => {
      await lock(tx)
      const { product, ...s } = await tx.sku.findUniqueOrThrow({
        where: { id },
        include: { product: { select: { category: true } } },
      })
      if ((b.active || b.spec) && product?.category !== category(s.category))
        throw new ConflictException('Periksa pemetaan kategori SKU.')
      if (s.version !== b.version) conflict()
      if (s.autoMargin && b.mode !== undefined)
        throw new ConflictException(
          'Matikan harga dinamis sebelum mengubah markup.',
        )
      if (b.spec) {
        if (s.active || !s.productId)
          throw new ConflictException(
            'Petakan dan nonaktifkan SKU sebelum verifikasi.',
          )
        if (
          b.mode !== undefined ||
          b.markup !== undefined ||
          b.active !== undefined
        )
          throw new BadRequestException()
        checkSpec(s, b.spec)
        const spec = JSON.parse(JSON.stringify(b.spec))
        if (isVoucher(s.category)) {
          const voucher = voucherInfo(s)
          if (
            !voucher ||
            voucher.nominal !== s.label ||
            !s.present ||
            !s.buyer ||
            !s.seller ||
            s.stock === 0 ||
            !(await balance(tx)).catalogValid
          )
            throw new ConflictException(
              'Sinkronkan dan periksa ketersediaan voucher.',
            )
          spec.terms = voucher.terms
          spec.verifiedAt = new Date().toISOString()
        }
        const saved = await tx.sku.update({
          where: { id },
          data: { spec, version: { increment: 1 } },
        })
        await audit(tx, req.actor, 'SKU_VERIFIED', id, { spec })
        return view(saved, await balance(tx))
      }
      const change =
        b.active !== undefined
          ? { active: b.active }
          : { mode: b.mode!, markup: BigInt(b.markup!) }
      const next = view({ ...s, ...change }, await balance(tx))
      if (next.active && !next.available)
        throw new ConflictException(next.reasons.join(', '))
      const saved = await tx.sku.update({
        where: { id },
        data: { ...change, version: { increment: 1 } },
      })
      await audit(tx, req.actor, 'SKU', id, JSON.parse(JSON.stringify(b)))
      return { ...next, version: saved.version }
    })
  }
}
