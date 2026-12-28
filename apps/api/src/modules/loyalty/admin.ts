import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Post,
  Req,
} from '@nestjs/common'
import { IsBoolean, IsInt, IsUUID, Min, Max } from 'class-validator'
import { randomBytes } from 'node:crypto'
import { db, audit } from '../../db'
import type { AdminRequest } from '../auth/auth'
import { lock, price, conflict } from '../catalog/rules'

class Version {
  @IsInt() @Min(1) @Max(2147483646) version!: number
}
class Policy extends Version {
  @IsBoolean() enabled!: boolean
  @IsInt() @Min(1) @Max(365) period!: number
  @IsInt() @Min(1) @Max(1000000) silver!: number
  @IsInt() @Min(1) @Max(1000000) gold!: number
  @IsInt() @Min(1) @Max(1000000) platinum!: number
  @IsInt() @Min(0) @Max(10000) pointsBps!: number
  @IsInt() @Min(0) @Max(10000) cashbackBps!: number
  @IsInt() @Min(0) @Max(2147483647) redeemCap!: number
  @IsInt() @Min(1) @Max(365) rewardDays!: number
  @IsInt() @Min(0) @Max(2147483647) referralMinimum!: number
  @IsInt() @Min(0) @Max(2147483647) referralReward!: number
  @IsInt() @Min(1) @Max(365) verificationDays!: number
  @IsInt() @Min(0) @Max(10000) partnerBps!: number
  @IsInt() @Min(1) @Max(90) attributionDays!: number
}
class Price extends Version {
  @IsUUID() skuId!: string
  @IsInt() @Min(0) @Max(2147483647) member!: number
  @IsInt() @Min(0) @Max(2147483647) silver!: number
  @IsInt() @Min(0) @Max(2147483647) gold!: number
  @IsInt() @Min(0) @Max(2147483647) platinum!: number
}
class Partner {
  @IsUUID() partnerCode!: string
  @IsBoolean() approved!: boolean
}
class Settlement {
  @IsUUID() orderId!: string
}
@Controller('admin/loyalty')
export class LoyaltyAdmin {
  @Get() async read() {
    const { id: _, ...policy } = await db.loyalty.findUniqueOrThrow({
      where: { id: 1 },
    })
    const skus = await db.sku.findMany({
      where: { productId: { not: null } },
      orderBy: { code: 'asc' },
      include: { memberPrice: true },
    })
    const partners = await db.campaign.findMany({
      where: { partnerCode: { not: null } },
      orderBy: { code: 'asc' },
    })
    const commissions = await db.order.findMany({
      where: { commissionState: { in: ['VALID', 'CORRECTED'] } },
      orderBy: { verifyAt: 'asc' },
      select: {
        id: true,
        invoice: true,
        campaign: true,
        commission: true,
        commissionState: true,
        verifyAt: true,
        paidCommissionAt: true,
        cancelledCommissionAt: true,
      },
    })
    return {
      policy,
      partners,
      commissions,
      skus: skus.map((s) => ({
        skuId: s.id,
        code: s.code,
        total: price(s).total,
        memberPrice: s.memberPrice,
      })),
    }
  }
  @Post('policy') policy(@Req() req: AdminRequest, @Body() input: Policy) {
    const { version, ...data } = input
    if (
      data.silver >= data.gold ||
      data.gold >= data.platinum ||
      data.pointsBps + data.cashbackBps + data.partnerBps > 10000 ||
      (!data.redeemCap &&
        (data.pointsBps || data.cashbackBps || data.referralReward))
    )
      throw new BadRequestException(
        'Periksa urutan tingkat, persentase, dan batas penukaran.',
      )
    return db.$transaction(async (tx) => {
      await lock(tx)
      if (
        !(
          await tx.loyalty.updateMany({
            where: { id: 1, version },
            data: { ...data, version: { increment: 1 } },
          })
        ).count
      )
        conflict()
      await audit(tx, req.actor, 'LOYALTY_POLICY', '1', { ...input })
      return { ok: true }
    })
  }
  @Post('price') price(@Req() req: AdminRequest, @Body() input: Price) {
    const { version, ...data } = input
    return db.$transaction(async (tx) => {
      await lock(tx)
      const sku = await tx.sku.findUniqueOrThrow({ where: { id: data.skuId } })
      const base = price(sku)
      if (
        data.member > data.silver ||
        data.silver > data.gold ||
        data.gold > data.platinum ||
        (data.platinum > 0 &&
          (data.platinum >= base.total ||
            base.contribution - BigInt(data.platinum) < base.minimum))
      )
        throw new BadRequestException(
          'Potongan harus berurutan dan menjaga margin minimum.',
        )
      if (
        !(
          await tx.loyalty.updateMany({
            where: { id: 1, version },
            data: { version: { increment: 1 } },
          })
        ).count
      )
        conflict()
      await tx.memberPrice.upsert({
        where: { skuId: data.skuId },
        create: data,
        update: data,
      })
      await audit(tx, req.actor, 'MEMBER_PRICE', data.skuId, { ...input })
      return { ok: true }
    })
  }
  @Post('partner') partner(@Req() req: AdminRequest, @Body() input: Partner) {
    return db.$transaction(async (tx) => {
      await lock(tx)
      const { partnerCode, approved } = input
      await tx.customer.findUniqueOrThrow({
        where: { inviteCode: partnerCode },
        select: { id: true },
      })
      const row = await tx.campaign.upsert({
        where: { partnerCode },
        create: {
          partnerCode,
          approved,
          code: 'mitra-' + randomBytes(10).toString('hex'),
        },
        update: { approved },
      })
      await audit(tx, req.actor, 'PARTNER_APPROVAL', row.code, { approved })
      return row
    })
  }
  @Post('paid') paid(@Req() req: AdminRequest, @Body() input: Settlement) {
    return db.$transaction(async (tx) => {
      await lock(tx)
      const changed = await tx.order.updateMany({
        where: {
          id: input.orderId,
          commissionState: 'VALID',
          refundStartedAt: null,
          fulfillmentStatus: 'SUCCESS',
          paymentStatus: 'PAID',
          cases: { none: { blocks: true, resolved: null } },
        },
        data: { commissionState: 'PAID', paidCommissionAt: new Date() },
      })
      if (!changed.count)
        throw new ConflictException('Komisi belum sah atau sudah dibayar.')
      await audit(tx, req.actor, 'COMMISSION_PAID', input.orderId)
      return { ok: true }
    })
  }
}
