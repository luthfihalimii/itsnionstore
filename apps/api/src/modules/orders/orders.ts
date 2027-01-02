import { policy, quote } from '../payments/gateways'
import { cancelCommission, redeem, type Currency } from '../loyalty/rewards'
import {
  billProofPattern,
  checkBill,
  discountBase,
  DiscountQuote,
} from './bills'
import { balance, view, lock } from '../catalog/rules'
import { paused, promoPattern, discountFor } from '../catalog/campaigns'
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Headers,
  HttpException,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Req,
  Res,
  Query,
  UnprocessableEntityException,
} from '@nestjs/common'
import {
  ApiProperty,
  ApiPropertyOptional,
  ApiHeader,
  ApiResponse,
  ApiCookieAuth,
} from '@nestjs/swagger'
import { Type } from 'class-transformer'
import {
  IsDefined,
  Equals,
  IsInt,
  IsIn,
  IsObject,
  IsUUID,
  Matches,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
  isUUID,
} from 'class-validator'
import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import type { Request, Response } from 'express'
import type { Order, Prisma } from '@prisma/client'
import { db, audit, amount, setting } from '../../db'
import { Storefront, cookies, opts, limit, issueCsrf } from '../auth/auth'
import { hash, seal, key, open as decrypt } from '../auth/security'
import { describe, validTarget, category } from '../catalog/categories'
import { reveal } from '../../jobs/state'
import {
  billCategories,
  isVoucher,
  voucherCategories,
} from '../catalog/provider'
import { voucherPattern } from '../fulfillment/digiflazz'
import { reserve } from './reserve'
import { invoicePdf } from './pdf'
import { lookup, nicknamePolicy } from '../catalog/nickname'
import {
  requireCustomer,
  sessionWhere,
  customerCookie,
} from '../customers/session'
import { range, type Filters } from '../operations/reports'

class BillInquiry {
  @IsUUID() skuId!: string
  @Matches(/^\d{10}$/) customerId!: string
  @ValidateIf((_, v) => v !== undefined)
  @Matches(billProofPattern)
  billProof?: string
}
class Quote extends DiscountQuote {
  @Matches(promoPattern) code!: string
}
class Destination {
  @ApiPropertyOptional()
  @ValidateIf((_, v) => v !== undefined)
  @Matches(/^\d{1,32}$/)
  playerId?: string
  @ApiPropertyOptional()
  @ValidateIf((_, v) => v !== undefined)
  @Matches(/^\d{1,32}$/)
  phone?: string
  @ApiPropertyOptional()
  @ValidateIf((_, v) => v !== undefined)
  @Matches(/^\d{1,32}$/)
  meter?: string
  @ApiPropertyOptional()
  @ValidateIf((_, v) => v !== undefined)
  @Matches(/^\d{1,32}$/)
  customerId?: string
  @ApiPropertyOptional()
  @ValidateIf((_, v) => v !== undefined)
  @Matches(/^\d{1,16}$/)
  zoneId?: string
}
class NicknameRequest {
  @Matches(/^[a-z0-9-]{1,100}$/) slug!: string
  @ValidateIf((_, v) => v !== undefined)
  @Matches(/^\d{1,32}$/)
  playerId?: string
  @ValidateIf((_, v) => v !== undefined) @Matches(/^\d{1,16}$/) zoneId?: string
  @ValidateIf((_, v) => v !== undefined)
  @Matches(/^INV-[A-F0-9]{20}$/)
  repeatInvoice?: string
}
class Extra {
  @IsUUID() skuId!: string
  @IsInt() @Min(1) @Max(2147483647) priceVersion!: number
  @Matches(/^[1-9]\d{0,18}$/) expectedTotal!: string
  @Matches(/^08\d{8,11}$/) phone!: string
}
class Purchase {
  @ValidateIf((_, v) => v !== undefined)
  @Matches(billProofPattern)
  billProof?: string
  @ValidateIf((_, v) => v !== undefined)
  @IsObject()
  @ValidateNested()
  @Type(() => Extra)
  extra?: Extra
  @ValidateIf((_, v) => v !== undefined)
  @IsIn(['member', 'points', 'cashback', 'referral'])
  benefit?: Currency | 'member'
  @ValidateIf((_, v) => v !== undefined)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  loyaltyVersion?: number
  @ApiPropertyOptional()
  @ValidateIf((_, v) => v !== undefined)
  @IsUUID('4')
  visitId?: string
  @ApiPropertyOptional()
  @ValidateIf((_, v) => v !== undefined)
  @Matches(/^\d{13}\.[a-f0-9]{64}$/)
  nicknameProof?: string
  @ApiPropertyOptional()
  @ValidateIf((_, v) => v !== undefined)
  @IsUUID()
  accountId?: string
  @ValidateIf((_, v) => v !== undefined)
  @Matches(promoPattern)
  promoCode?: string
  @ValidateIf((_, v) => v !== undefined)
  @Matches(/^INV-[A-F0-9]{20}$/)
  repeatInvoice?: string
  @ApiProperty() @IsUUID() skuId!: string
  @ApiProperty() @IsInt() @Min(1) @Max(2147483647) priceVersion!: number
  @ApiProperty() @Matches(/^[1-9]\d{0,18}$/) expectedTotal!: string
  @ApiProperty()
  @ValidateIf((b) => !b.repeatInvoice || b.destination !== undefined)
  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => Destination)
  destination!: Destination
}
export function checkOrderSettings() {
  if (process.env.UNPAID_CAP_RP !== undefined) amount('UNPAID_CAP_RP')
  if (key('DESTINATION_KEY').equals(key()))
    throw Error('Pisahkan kunci tujuan dan MFA')
  for (const k of [
    'GUEST_MINUTES',
    'RESERVATION_MINUTES',
    'OPEN_PER_GUEST',
    'OPEN_PER_DESTINATION',
  ])
    if (!amount(k) || amount(k) > 525600n) throw Error(k)
  if (
    amount('GUEST_MINUTES') <= amount('RESERVATION_MINUTES') ||
    !amount('MAX_TOTAL') ||
    amount('MAX_TOTAL') > BigInt(Number.MAX_SAFE_INTEGER)
  )
    throw Error('Periksa konfigurasi pesanan')
  if (!['true', 'false'].includes(process.env.DELIVERY_PAUSED ?? 'false'))
    throw Error('DELIVERY_PAUSED')
  if (!['true', 'false'].includes(setting('CHECKOUT_PAUSED')))
    throw Error('CHECKOUT_PAUSED')
}
const guestCookie = '__Host-guest'
function digest(data: string) {
  const lookupKey = createHmac('sha256', key('DESTINATION_KEY'))
    .update('order-lookup')
    .digest()
  return createHmac('sha256', lookupKey).update(data).digest('hex')
}
function proof(
  product: { id: string; version: number },
  policy: { game: string; simulation: boolean },
  playerId: string,
  zoneId: string | undefined,
  expires: number,
) {
  return (
    expires +
    '.' +
    digest(
      JSON.stringify([
        'nickname',
        product.id,
        product.version,
        policy.game,
        policy.simulation,
        playerId,
        zoneId,
        expires,
      ]),
    )
  )
}
export const owner = (req: Request) => ({
  hash: hash(cookies(req)[guestCookie] || ''),
  revokedAt: null,
  expires: { gt: new Date() },
})
function guestOrders(req: Request) {
  const guest = owner(req)
  return {
    customerId: null,
    OR: [{ accessId: null, guest }, { access: guest }],
  }
}
function accountOrders(req: Request) {
  return { customer: { sessions: { some: sessionWhere(req) } } }
}
export function owned(req: Request): Prisma.OrderWhereInput {
  return { OR: [guestOrders(req), accountOrders(req)] }
}
class Claim {
  @ApiProperty() @IsUUID() accountId!: string
  @ApiProperty() @Equals(true) consent!: boolean
}
class Recovery {
  @ApiProperty() @Matches(/^.{0,128}$/) code!: string
}
const relations = {
  lines: {
    orderBy: { position: 'asc' },
    select: {
      position: true,
      product: true,
      destinationMasked: true,
      total: true,
      discount: true,
      status: true,
      ref: true,
      finished: true,
    },
  },
  payment: {
    select: {
      url: true,
      gateway: true,
      receipts: {
        select: {
          primary: true,
          amount: true,
          currency: true,
          refund: {
            select: {
              id: true,
              status: true,
              amount: true,
              requested: true,
              started: true,
              confirmed: true,
            },
          },
        },
      },
    },
  },
  delivery: { select: { finished: true, serial: true, ref: true } },
  cases: { where: { resolved: null }, select: { reason: true, blocks: true } },
} satisfies Prisma.OrderInclude
function invoice(
  o: Order & Partial<Prisma.OrderGetPayload<{ include: typeof relations }>>,
  maintenance: boolean,
) {
  const now = new Date()
  const missingProof = o.cases?.some((c) => c.reason === 'MISSING_RESULT')
  const blocked = o.cases?.some((c) => c.blocks) || !!missingProof
  const pending = o.paymentStatus === 'PENDING'
  const verifying =
    pending &&
    (+now >= +o.expiresAt || (!!o.paymentStartedAt && !o.payment?.url))
  const delivered = o.fulfillmentStatus === 'SUCCESS'
  const actions: string[] = []
  if (delivered && o.category === 'Token PLN' && o.delivery?.serial && !blocked)
    actions.push('REVEAL_TOKEN')
  if (delivered && isVoucher(o.category) && o.delivery?.serial && !blocked)
    actions.push('REVEAL_VOUCHER')
  if (!blocked && o.paymentStatus === 'EXPIRED') actions.push('NEW_ORDER')
  if (
    pending &&
    !blocked &&
    !verifying &&
    !o.refundStartedAt &&
    (o.payment?.url || !maintenance)
  )
    actions.push(o.payment?.url ? 'RESUME' : 'PAY')
  if (
    blocked ||
    o.payment?.receipts.some((r) => r.refund && !r.refund.confirmed) ||
    pending ||
    ['PROCESSING', 'QUEUED'].includes(o.fulfillmentStatus)
  )
    actions.push('REFRESH')
  const support = process.env.SUPPORT_URL
  actions.push('CONTACT_SUPPORT')
  const {
    invoice,
    product,
    slug,
    destinationMasked,
    total,
    createdAt,
    updatedAt,
    expiresAt,
    paymentStatus,
    fulfillmentStatus,
    version,
  } = o
  return {
    invoice,
    bill: o.billId
      ? {
          period: o.billPeriod!,
          expiresAt: o.billExpiresAt!,
          principal: o.cost - o.billPenalty!,
          penalty: o.billPenalty!,
          serviceFee: o.total + o.discount - o.cost,
          receipt:
            delivered && o.delivery?.serial ? reveal(o.delivery.serial) : null,
        }
      : undefined,
    claimed: !!o.customerId,
    category: o.category,
    lines: o.lines?.map(({ ref, ...line }) => ({
      ...line,
      status: line.finished ? line.status : fulfillmentStatus,
      reference: line.finished ? 'REF-' + ref.slice(-12).toUpperCase() : null,
    })),
    product,
    slug,
    destinationMasked,
    total,
    createdAt,
    updatedAt,
    expiresAt,
    paymentStatus,
    fulfillmentStatus,
    version,
    ...(o.discount
      ? {
          promoCode: o.promoCode ?? undefined,
          benefit: o.benefit ?? undefined,
          discount: o.discount,
        }
      : {}),
    ...(o.rewardDays
      ? {
          points: o.points,
          cashback: o.cashback,
          rewardDays: o.rewardDays,
          memberTier: o.memberTier,
        }
      : {}),
    currency: 'IDR',
    caseStatus: blocked ? 'OPEN' : 'NONE',
    proofUnderReview: !!missingProof,
    additionalPayments:
      o.paymentStatus !== 'PAID'
        ? []
        : o.payment?.receipts
            .filter((r) => !r.primary && !r.refund && r.currency === 'IDR')
            .map((r) => String(r.amount)) || [],
    refunds:
      o.payment?.receipts.flatMap((r) =>
        r.refund
          ? [
              {
                status: r.refund.status,
                requested: r.refund.requested,
                started: r.refund.started,
                confirmed: r.refund.confirmed,
                reference: 'RF-••••' + r.refund.id.slice(-6),
                amount: r.refund.amount ?? r.amount,
                primary: r.primary,
              },
            ]
          : [],
      ) || [],
    verifying,
    resultAvailable:
      delivered && !missingProof && (!!o.lines?.length || !!o.delivery?.serial),
    completedAt: delivered ? o.delivery?.finished : null,
    reference:
      delivered &&
      o.delivery?.ref &&
      (o.delivery.serial || ['Pulsa', 'Paket data'].includes(o.category))
        ? 'REF-' + o.delivery.ref.slice(-12).toUpperCase()
        : null,
    support: support?.startsWith('https://') ? support : '/bantuan',
    actions,
    serverTime: now,
  }
}
const invalid = () =>
  new UnprocessableEntityException({
    code: 'INVALID_DESTINATION',
    message: 'Periksa format tujuan dan pilihan produk.',
  })
function repeatable(req: Request, invoice: string) {
  return {
    invoice,
    ...owned(req),
    lines: { none: {} },
    category: { notIn: [...voucherCategories, ...billCategories] },
    fulfillmentStatus: 'SUCCESS',
    paymentStatus: 'PAID',
    refundStartedAt: null,
    cases: { none: { blocks: true, resolved: null } },
  }
}
@Storefront()
@Controller()
export class Orders {
  @Post('bills/inquiry')
  async inquire(@Req() req: Request, @Body() input: BillInquiry) {
    limit('bill:' + req.ip, 30)
    const sku = await db.sku.findFirstOrThrow({
      where: {
        id: input.skuId,
        active: true,
        category: { in: billCategories },
      },
      include: { product: true },
    })
    const funds = await balance(db)
    if (sku.product?.category !== sku.category || !view(sku, funds).available)
      throw new ConflictException('Layanan tagihan sedang tidak tersedia.')
    const bill = await checkBill(
      db,
      sku,
      input.customerId,
      funds.effective,
      input.billProof,
    )
    return bill.quote
  }
  @Post('nickname') async nickname(
    @Req() req: Request,
    @Body() input: NicknameRequest,
  ) {
    limit('nickname:' + req.ip, 10)
    const product = await db.product.findFirstOrThrow({
      where: {
        slug: input.slug,
        category: 'Game',
        skus: { some: { active: true } },
      },
      include: { skus: { where: { active: true }, select: { id: true } } },
    })
    const policy = nicknamePolicy(product)
    if (!policy) throw new NotFoundException()
    let { playerId, zoneId } = input
    if (input.repeatInvoice) {
      if (playerId || zoneId) throw invalid()
      const prior = await db.order.findFirstOrThrow({
        where: {
          ...repeatable(req, input.repeatInvoice),
          slug: product.slug,
          mappingVersion: product.version,
          reservation: { skuId: { in: product.skus.map((s) => s.id) } },
        },
      })
      const saved = JSON.parse(
        decrypt(prior.destination, key('DESTINATION_KEY')),
      )
      playerId = saved.playerId
      zoneId = saved.zoneId
    }
    if (!playerId || (product.mapping === 'ID') !== !zoneId) throw invalid()
    limit('nickname-provider', 30)
    const name = await lookup(policy.game, playerId, zoneId)
    if (!name) return { found: false }
    return {
      found: true,
      name,
      simulation: policy.simulation,
      proof: proof(product, policy, playerId, zoneId, Date.now() + 300000),
    }
  }
  @Post('promo-quote') async quote(@Req() req: Request, @Body() input: Quote) {
    limit('promo:' + req.ip, 30)
    const { sku, base } = await discountBase(db, input)
    const guest = await db.guest.findFirst({
      where: owner(req),
      select: { id: true },
    })
    const customerId = cookies(req)[customerCookie]
      ? await requireCustomer(req)
      : null
    const offer = await discountFor(
      db,
      input.code,
      sku.id,
      base,
      guest?.id,
      customerId,
    )
    return {
      ...offer,
      now: new Date(),
      total: base.total - offer.discount,
      priceVersion: sku.version,
    }
  }
  @Get('store-status') async status() {
    return { paused: await paused(db) }
  }
  @Post('orders/:invoice/reveal')
  @HttpCode(200)
  @ApiCookieAuth(guestCookie)
  async token(@Req() req: Request, @Param('invoice') invoice: string) {
    limit('token:' + req.ip, 30)
    return db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Order" WHERE invoice=${invoice} FOR UPDATE`
      const order = await tx.order.findFirst({
        where: {
          invoice,
          ...owned(req),
          category: { in: ['Token PLN', ...voucherCategories] },
          paymentStatus: 'PAID',
          fulfillmentStatus: 'SUCCESS',
          cases: {
            none: {
              resolved: null,
              OR: [{ blocks: true }, { reason: 'MISSING_RESULT' }],
            },
          },
        },
        select: {
          id: true,
          category: true,
          customerId: true,
          delivery: { select: { serial: true, finished: true } },
        },
      })
      if (!order?.delivery?.finished || !order.delivery.serial)
        throw new NotFoundException()
      limit('token-owner:' + (order.customerId ?? owner(req).hash), 8)
      const token = reveal(order.delivery.serial)
      const voucher = isVoucher(order.category)
      if (!(voucher ? voucherPattern : /^\d{20}$/).test(token))
        throw new NotFoundException()
      await audit(
        tx,
        order.customerId ?? 'guest',
        voucher ? 'VOUCHER_REVEALED' : 'TOKEN_REVEALED',
        order.id,
      )
      return { token }
    })
  }
  @Get('guest-sessions/csrf') csrf(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return issueCsrf(req, res)
  }
  @Post('guest-sessions') async session(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    limit('guest:' + req.ip, 60)
    const maxAge = Number(amount('GUEST_MINUTES')) * 60000
    const expires = new Date(Date.now() + maxAge)
    const existing = await db.guest.updateMany({
      where: owner(req),
      data: { expires },
    })
    const raw = existing.count
      ? cookies(req)[guestCookie]!
      : randomBytes(32).toString('hex')
    if (!existing.count)
      await db.guest.create({ data: { hash: hash(raw), expires } })
    res.cookie(guestCookie, raw, { ...opts, maxAge })
    return { expires }
  }
  @Post('orders/recover')
  async recover(@Req() req: Request, @Body() b: Recovery) {
    limit('recover:' + req.ip, 15)
    limit('recover-session:' + owner(req).hash, 5)
    const invalid = () =>
      new BadRequestException({
        code: 'RECOVERY_INVALID',
        message: 'Kode tidak valid atau sudah kedaluwarsa.',
      })
    return db.$transaction(async (tx) => {
      const [guest] = await tx.$queryRaw<{ id: string; expires: Date }[]>`
        SELECT id, expires FROM "Guest"
        WHERE hash = ${owner(req).hash} AND "revokedAt" IS NULL FOR UPDATE`
      if (!guest || guest.expires <= new Date()) throw invalid()
      const recoveryHash = hash(b.code.trim().toLowerCase())
      const [o] = await tx.$queryRaw<
        { id: string; invoice: string }[]
      >`SELECT id,invoice FROM "Order" WHERE "recoveryHash"=${recoveryHash} FOR UPDATE`
      const now = new Date()
      if (!o || guest.expires <= now) throw invalid()
      const updated = await tx.order.updateMany({
        where: {
          id: o.id,
          customerId: null,
          recoveryHash,
          recoveryExpires: { gt: now },
        },
        data: {
          accessId: guest.id,
          recoveryHash: null,
          recoveryExpires: null,
          updatedAt: now,
          version: { increment: 1 },
        },
      })
      if (!updated.count) throw invalid()
      await audit(tx, 'guest', 'ACCESS_RECOVERED', o.id)
      return { invoice: o.invoice }
    })
  }
  @Post('orders/:invoice/claim')
  async claim(
    @Req() req: Request,
    @Param('invoice') invoice: string,
    @Body() body: Claim,
  ) {
    limit('claim:' + req.ip, 15)
    return db.$transaction(async (tx) => {
      const customerId = await requireCustomer(req, tx, body.accountId)
      await lock(tx)
      const order = await tx.order.update({
        where: { invoice, ...guestOrders(req) },
        data: {
          customerId,
          recoveryHash: null,
          recoveryExpires: null,
          updatedAt: new Date(),
          version: { increment: 1 },
        },
        select: { id: true, campaign: true, commission: true },
      })
      if (
        order.commission &&
        order.campaign &&
        (await tx.campaign.findFirst({
          where: { code: order.campaign, partner: { id: customerId } },
        }))
      )
        await cancelCommission(tx, order.id)
      await audit(tx, customerId, 'CUSTOMER_CLAIMED_ORDER', order.id)
      return { ok: true }
    })
  }
  @Post('orders')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiCookieAuth(guestCookie)
  @ApiResponse({ status: 201, description: 'Invoice baru' })
  @ApiResponse({ status: 200, description: 'Upaya yang sama' })
  @ApiResponse({
    status: 409,
    description: 'PRICE_CHANGED, SKU_UNAVAILABLE atau IDEMPOTENCY_CONFLICT',
  })
  @ApiResponse({ status: 422, description: 'Tujuan tidak valid' })
  async create(
    @Body() b: Purchase,
    @Headers('idempotency-key') attempt: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!isUUID(attempt, '4'))
      throw new BadRequestException('Kunci upaya tidak valid.')
    limit('orders:' + req.ip, 60)
    if (b.repeatInvoice && (b.destination || b.extra)) throw invalid()
    const { playerId, zoneId, phone, meter, customerId } = b.destination ?? {}
    const fingerprint = digest(
      JSON.stringify([
        b.skuId,
        b.priceVersion,
        b.expectedTotal,
        playerId,
        zoneId,
        ...(b.billProof ? [b.billProof] : []),
        ...(playerId ? [] : [phone, meter, customerId]),
        ...(b.extra
          ? [
              {
                extra: [
                  b.extra.skuId,
                  b.extra.priceVersion,
                  b.extra.expectedTotal,
                  b.extra.phone,
                ],
              },
            ]
          : []),
        ...(b.benefit || b.loyaltyVersion
          ? [{ benefit: b.benefit, loyaltyVersion: b.loyaltyVersion }]
          : []),
        ...(b.promoCode || b.repeatInvoice
          ? [b.promoCode, b.repeatInvoice]
          : []),
      ]),
    )
    const result = await db.$transaction(async (tx) => {
      const token = owner(req).hash
      await tx.$queryRaw`SELECT id FROM "Guest" WHERE hash=${token} FOR UPDATE`
      const guest = await tx.guest.findFirst({ where: owner(req) })
      if (!guest)
        throw new HttpException(
          {
            code: 'SESSION_REQUIRED',
            message: 'Sesi pembelian sudah berakhir.',
          },
          401,
        )
      const guestId = guest.id
      const accountId = cookies(req)[customerCookie]
        ? await requireCustomer(req, tx)
        : null
      if ((b.accountId ?? null) !== accountId)
        throw new ConflictException({
          code: 'ACCOUNT_CHANGED',
          message: 'Akun berubah. Periksa kembali pesanan.',
        })
      if (accountId)
        await tx.$queryRaw`SELECT id FROM "Customer" WHERE id=${accountId} FOR NO KEY UPDATE`
      const previous = await tx.order.findFirst({
        include: relations,
        where: {
          attempt,
          OR: accountId
            ? [{ customerId: accountId }, { guestId }]
            : [{ guestId }],
        },
      })
      if (previous) {
        if (
          previous.customerId
            ? previous.customerId !== accountId
            : previous.accessId && previous.accessId !== guestId
        )
          throw new NotFoundException()
        if (previous.fingerprint !== fingerprint)
          throw new ConflictException({
            code: 'IDEMPOTENCY_CONFLICT',
            message: 'Isi pesanan berbeda.',
          })
        return { order: previous, status: 200 }
      }
      const id = randomUUID()
      const {
        bill,
        sku,
        product,
        price,
        addon,
        total,
        maxCost,
        discount,
        offerCode,
        route,
        promoEnds,
        snapshot,
      } = await reserve(
        tx,
        id,
        b.skuId,
        b.priceVersion,
        BigInt(b.expectedTotal),
        b.promoCode,
        guestId,
        accountId,
        b,
      )
      let destinationInput = b.destination
      if (b.repeatInvoice) {
        const prior = await tx.order.findFirstOrThrow({
          where: {
            ...repeatable(req, b.repeatInvoice),
            reservation: { skuId: sku.id },
          },
        })
        if (
          prior.mapping !== product.mapping ||
          prior.slug !== product.slug ||
          prior.mappingVersion !== product.version ||
          prior.category !== product.category ||
          prior.supplierCode !== sku.code
        )
          throw invalid()
        const saved = JSON.parse(
          decrypt(prior.destination, key('DESTINATION_KEY')),
        )
        if (digest(product.id + ':' + saved.target) !== prior.destinationHash)
          throw invalid()
        destinationInput = saved
      }
      const { playerId, zoneId, phone, meter, customerId } = destinationInput
      const voucher = isVoucher(product.category)
      const destination = voucher
        ? id
        : (playerId ?? phone ?? meter ?? customerId)
      if (
        !destination ||
        [playerId, phone, meter, customerId].filter(Boolean).length !==
          (voucher ? 0 : 1)
      )
        throw invalid()

      if ((product.mapping === 'ID') !== (zoneId === undefined)) throw invalid()
      const item = describe(sku)
      if (
        category(sku.category) !== product.category ||
        (!voucher && !validTarget(sku, destination))
      )
        throw invalid()
      const expected =
        product.category === 'Game'
          ? playerId
          : item.operator
            ? phone
            : item.destination === 'Nomor meter'
              ? meter
              : customerId
      if ((!voucher && !expected) || (!playerId && zoneId)) throw invalid()
      const policy = nicknamePolicy(product)
      if (policy && (policy.mode === 'required' || b.nicknameProof)) {
        const expires = Number(b.nicknameProof?.split('.')[0])
        if (
          !playerId ||
          !(expires > Date.now()) ||
          b.nicknameProof !== proof(product, policy, playerId, zoneId, expires)
        )
          throw new UnprocessableEntityException({
            code: 'NICKNAME_REQUIRED',
            message: 'Periksa kembali nickname sebelum membuat invoice.',
          })
      }
      const target =
        destination +
        (zoneId ? (product.mapping === 'ID_PIPE_ZONE' ? '|' : '') + zoneId : '')
      const destinationHash = digest(
        product.id + ':' + (voucher ? (accountId ?? guestId) : target),
      )
      const open = { paymentStatus: 'PENDING' }
      const count = await tx.order.count({ where: { ...open, ...owned(req) } })
      const extraHash =
        addon && b.extra
          ? digest(addon.productId + ':' + b.extra.phone)
          : undefined
      const destinations = new Set([
        destinationHash,
        ...(extraHash ? [extraHash] : []),
      ])
      for (const hash of destinations) {
        const same = await tx.order.count({
          where: {
            ...open,
            OR: [
              { destinationHash: hash },
              { lines: { some: { destinationHash: hash } } },
            ],
          },
        })
        if (same >= amount('OPEN_PER_DESTINATION'))
          throw new HttpException(
            'Terlalu banyak pesanan terbuka. Periksa pesanan terakhir.',
            429,
          )
      }
      if (count >= amount('OPEN_PER_GUEST'))
        throw new HttpException(
          'Terlalu banyak pesanan terbuka. Periksa pesanan terakhir.',
          429,
        )
      const now = new Date()
      if (promoEnds && now >= promoEnds)
        throw new ConflictException({
          code: 'PROMO_INVALID',
          message: 'Masa promo telah berakhir.',
        })
      const main = {
        product: [product.name, item.operator, item.label, item.terms]
          .filter(Boolean)
          .join(' · '),
        slug: product.slug,
        category: product.category,
        supplierCode: sku.code,
        mapping: product.mapping,
        mappingVersion: product.version,
        destination: seal(
          JSON.stringify({ ...destinationInput, target }),
          key('DESTINATION_KEY'),
        ),
        destinationHash,
        destinationMasked: voucher
          ? 'Kode di invoice'
          : '••••' +
            (destination.length > 4 ? destination.slice(-4) : '') +
            (zoneId ? ' (••••)' : ''),
      }
      let extra
      if (addon && b.extra && extraHash) {
        const { productId: _, ...line } = addon
        extra = {
          ...line,
          position: 2,
          destinationHash: extraHash,
          destination: seal(
            JSON.stringify({ phone: b.extra.phone, target: b.extra.phone }),
            key('DESTINATION_KEY'),
          ),
          destinationMasked: '••••' + b.extra.phone.slice(-4),
        }
      }
      const order = await tx.order.create({
        include: relations,
        data: {
          id,
          invoice: 'INV-' + randomBytes(10).toString('hex').toUpperCase(),
          guestId,
          customerId: accountId,
          attempt,
          fingerprint,
          route: route ? { create: route } : undefined,
          supplier: sku.supplier,
          offerCode,
          ...main,
          ...bill,
          product: extra
            ? 'Bundel · ' + main.product + ' + ' + extra.product
            : main.product,
          category: extra ? 'Bundel' : main.category,
          destinationMasked: extra
            ? main.destinationMasked + ' / ' + extra.destinationMasked
            : main.destinationMasked,
          lines: extra
            ? {
                create: [
                  {
                    ...main,
                    skuId: sku.id,
                    position: 1,
                    total: price.total,
                    fee: price.fee - extra.fee,
                    discount,
                    maxCost: maxCost - extra.maxCost,
                    cost: sku.cost,
                    priceVersion: sku.version,
                  },
                  extra,
                ],
              }
            : undefined,
          total,
          promoCode: b.promoCode,
          ...snapshot,
          discount,
          cost: sku.cost + (extra?.cost ?? 0n),
          fee: price.fee,
          markup:
            sku.autoTotal === null ? sku.markup : sku.autoTotal - sku.cost,
          mode: sku.autoTotal === null ? sku.mode : 'RP',
          priceVersion: sku.version,
          maxCost,
          createdAt: now,
          updatedAt: now,
          expiresAt: new Date(
            Math.min(
              +now + Number(amount('RESERVATION_MINUTES')) * 60000,
              bill?.billExpiresAt.getTime() ?? Infinity,
            ),
          ),
        },
      })
      if (accountId) {
        if (b.benefit && b.benefit !== 'member')
          await redeem(tx, accountId, id, b.benefit, discount)
        await tx.invitation.updateMany({
          where: { customerId: accountId, orderId: null, state: 'WAITING' },
          data: {
            orderId: id,
            state: snapshot.rewardDays ? 'WAITING' : 'CANCELLED',
          },
        })
      }
      await audit(tx, accountId ?? 'guest', 'ORDER_CREATED', id, {
        invoice: order.invoice,
        total: String(order.total),
      })
      return { order, status: 201 }
    })
    res.status(result.status)
    return invoice(result.order, result.status === 200 && (await paused(db)))
  }
  private async read(req: Request, where: Prisma.OrderWhereInput) {
    limit('invoice:' + req.ip, 180)
    const o = await db.order.findFirst({
      include: relations,
      where: { ...where, ...owned(req) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    })
    if (!o) throw new NotFoundException()
    const ticket = invoice(o, await paused(db))
    const gateway =
      o.payment?.gateway ??
      (ticket.actions.includes('PAY')
        ? quote(await policy(db), o.total, o.fee).gateway
        : null)
    return { ...ticket, gateway }
  }
  @Get('orders/history')
  async history(@Req() req: Request, @Query() q: Filters) {
    const { page = '1', category, status, scope } = q
    const createdAt = range(q)
    if (typeof page !== 'string' || !/^[1-9]\d{0,4}$/.test(page))
      throw new BadRequestException()
    if (
      category &&
      ![
        'Game',
        'Pulsa',
        'Paket data',
        'Token PLN',
        'E-wallet',
        ...voucherCategories,
        ...billCategories,
        'Bundel',
      ].includes(category)
    )
      throw new BadRequestException()
    if (
      status &&
      ![
        'PAID',
        'EXPIRED',
        'PENDING',
        'SUCCESS',
        'FAILED',
        'PARTIAL',
        'PROCESSING',
        'QUEUED',
        'REFUND',
      ].includes(status)
    )
      throw new BadRequestException()
    const filter =
      status === 'REFUND'
        ? { refundStartedAt: { not: null } }
        : status && ['PAID', 'EXPIRED', 'PENDING'].includes(status)
          ? { paymentStatus: status }
          : { fulfillmentStatus: status || undefined }
    const access =
      scope === 'guest'
        ? guestOrders(req)
        : scope === 'account'
          ? accountOrders(req)
          : owned(req)
    const rows = await db.order.findMany({
      where: {
        ...access,
        ...filter,
        createdAt,
        category: category || undefined,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (Number(page) - 1) * 20,
      take: 21,
      select: {
        invoice: true,
        product: true,
        slug: true,
        category: true,
        cases: {
          where: { resolved: null, blocks: true },
          select: { blocks: true },
          take: 1,
        },
        total: true,
        createdAt: true,
        destinationMasked: true,
        paymentStatus: true,
        fulfillmentStatus: true,
        refundStartedAt: true,
      },
    })
    return {
      items: rows.slice(0, 20).map(({ cases, ...row }) => ({
        ...row,
        canRepeat:
          row.category !== 'Bundel' &&
          !isVoucher(row.category) &&
          !billCategories.includes(row.category) &&
          !cases.length &&
          !row.refundStartedAt &&
          row.paymentStatus === 'PAID' &&
          row.fulfillmentStatus === 'SUCCESS',
      })),
      more: rows.length > 20,
    }
  }
  @Get('orders/:invoice/repeat')
  async repeat(@Req() req: Request, @Param('invoice') invoice: string) {
    const o = await db.order.findFirstOrThrow({
      where: repeatable(req, invoice),
      select: {
        slug: true,
        mappingVersion: true,
        reservation: { select: { skuId: true } },
      },
    })
    const sku = await db.sku.findFirst({
      where: {
        id: o.reservation.skuId,
        active: true,
        product: { slug: o.slug, version: o.mappingVersion },
      },
    })
    if (!sku)
      throw new ConflictException(
        'Pilihan sudah berubah. Pilih produk kembali.',
      )
    return { skuId: sku.id }
  }
  @Get('orders/latest')
  @ApiCookieAuth(guestCookie)
  @ApiHeader({ name: 'Idempotency-Key', required: false })
  latest(@Req() req: Request, @Headers('idempotency-key') attempt?: string) {
    if (attempt !== undefined && !isUUID(attempt, '4'))
      throw new BadRequestException()
    return this.read(req, { attempt })
  }
  @Get('orders/:invoice/pdf')
  async pdf(
    @Req() req: Request,
    @Param('invoice') invoice: string,
    @Res() res: Response,
  ) {
    limit('invoice-pdf:' + req.ip, 20)
    const ticket = await this.read(req, { invoice })
    res
      .attachment(ticket.invoice + '.pdf')
      .send(invoicePdf({ ...ticket, discount: ticket.discount ?? 0n }))
  }
  @Get('orders/:invoice')
  @ApiCookieAuth(guestCookie)
  get(@Req() req: Request, @Param('invoice') invoice: string) {
    return this.read(req, { invoice })
  }
}
