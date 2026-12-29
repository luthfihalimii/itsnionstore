import {
  Body,
  Controller,
  Get,
  Post,
  Req,
  ConflictException,
  BadRequestException,
} from '@nestjs/common'
import { IsUUID } from 'class-validator'
import type { Request } from 'express'
import { db } from '../../db'
import { limit, Storefront } from '../auth/auth'
import { lock } from '../catalog/rules'
import { discountBase, DiscountQuote } from '../orders/bills'
import { requireCustomer } from '../customers/session'
import { membership, offers } from './pricing'
import { wallet } from './rewards'

class Account {
  @IsUUID() accountId!: string
}
class Quote extends DiscountQuote {
  @IsUUID() accountId!: string
}
class Invite extends Account {
  @IsUUID() code!: string
}

@Storefront()
@Controller('customer/loyalty')
export class CustomerLoyalty {
  @Post('quote') async quote(@Req() req: Request, @Body() input: Quote) {
    limit('member-quote:' + req.ip, 60)
    return db.$transaction(async (tx) => {
      const customerId = await requireCustomer(req, tx, input.accountId)
      await lock(tx)
      const policy = await tx.loyalty.findUniqueOrThrow({ where: { id: 1 } })
      if (!policy.enabled) return { enabled: false }
      const { sku, base } = await discountBase(tx, input)
      return {
        enabled: true,
        priceVersion: sku.version,
        ...(await offers(tx, customerId, sku.id, base, policy)),
      }
    })
  }
  @Post('invite') async invite(@Req() req: Request, @Body() input: Invite) {
    limit('invite:' + req.ip, 10)
    return db.$transaction(async (tx) => {
      const customerId = await requireCustomer(req, tx, input.accountId)
      await lock(tx)
      const policy = await tx.loyalty.findUniqueOrThrow({ where: { id: 1 } })
      const inviter = await tx.customer.findUnique({
        where: { inviteCode: input.code },
        select: { id: true },
      })
      if (
        !policy.enabled ||
        !policy.referralReward ||
        !inviter ||
        inviter.id === customerId
      )
        throw new BadRequestException('Kode undangan tidak berlaku.')
      if (
        (await tx.order.findFirst({
          where: { customerId },
          select: { id: true },
        })) ||
        (await tx.invitation.findUnique({ where: { customerId } }))
      )
        throw new ConflictException(
          'Undangan hanya bisa dipakai sekali sebelum pesanan pertama.',
        )
      await tx.invitation.create({
        data: {
          customerId,
          inviterId: inviter.id,
          minimum: policy.referralMinimum,
          reward: policy.referralReward,
          rewardDays: policy.rewardDays,
          verificationDays: policy.verificationDays,
        },
      })
      return { ok: true }
    })
  }
  @Get() async dashboard(@Req() req: Request) {
    limit('member:' + req.ip, 60)
    return db.$transaction(async (tx) => {
      const customerId = await requireCustomer(req, tx)
      await lock(tx)
      const { inviteCode, campaign, invitation } =
        await tx.customer.findUniqueOrThrow({
          where: { id: customerId },
          select: {
            inviteCode: true,
            campaign: true,
            invitation: {
              select: { state: true, minimum: true, verifyAt: true },
            },
          },
        })
      const policy = await tx.loyalty.findUniqueOrThrow({ where: { id: 1 } })
      const { balances, active } = await wallet(tx, customerId)
      const level = await membership(tx, customerId, policy)
      const history = await tx.tierChange.findMany({
        where: { customerId },
        orderBy: { id: 'desc' },
        take: 20,
        select: { id: true, tier: true, count: true, at: true },
      })
      const entries = await tx.rewardEvent.findMany({
        where: { lot: { customerId } },
        orderBy: { id: 'desc' },
        take: 50,
        select: { id: true, kind: true, action: true, amount: true, at: true },
      })
      const invites = await tx.invitation.groupBy({
        by: ['state'],
        where: { inviterId: customerId },
        _count: true,
      })
      const commissions = campaign
        ? await tx.order.groupBy({
            by: ['commissionState'],
            where: { campaign: campaign.code, commissionState: { not: null } },
            _sum: { commission: true },
            _count: true,
          })
        : []
      const canInvite =
        !invitation &&
        !(await tx.order.findFirst({
          where: { customerId },
          select: { id: true },
        }))
      const prices = await tx.memberPrice.findMany({
        where: { sku: { active: true }, platinum: { gt: 0 } },
        include: {
          sku: { select: { label: true, product: { select: { name: true } } } },
        },
      })
      return {
        policy,
        ...level,
        history,
        balances,
        entries,
        expiring: active.map(({ balance, kind, expiresAt }) => ({
          balance,
          kind,
          expiresAt,
        })),
        inviteCode,
        invitation,
        canInvite,
        invites,
        campaign: campaign?.approved ? campaign.code : null,
        commissions,
        prices: prices.map(({ sku, ...p }) => ({
          ...p,
          name: [sku.product?.name, sku.label].join(' · '),
        })),
      }
    })
  }
}
