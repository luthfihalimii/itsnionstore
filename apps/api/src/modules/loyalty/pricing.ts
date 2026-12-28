import { ConflictException } from '@nestjs/common'
import type { Loyalty } from '@prisma/client'
import type { Tx } from '../../db'
import type { price } from '../catalog/rules'
import { today } from '../operations/reports'
import { day, wallet, type Currency } from './rewards'

export async function membership(tx: Tx, customerId: string, policy: Loyalty) {
  const midnight = +new Date(today() + 'T00:00:00+07:00')
  const count = await tx.order.count({
    where: {
      customerId,
      paymentStatus: 'PAID',
      fulfillmentStatus: 'SUCCESS',
      refundStartedAt: null,
      delivery: {
        finished: { gte: new Date(midnight - (policy.period - 1) * day) },
      },
    },
  })
  const tier =
    count >= policy.platinum
      ? 'platinum'
      : count >= policy.gold
        ? 'gold'
        : count >= policy.silver
          ? 'silver'
          : 'member'
  const prior = await tx.tierChange.findFirst({
    where: { customerId },
    orderBy: { id: 'desc' },
  })
  if (policy.enabled && prior?.tier !== tier)
    await tx.tierChange.create({ data: { customerId, count, tier } })
  return { tier, count, nextEvaluation: new Date(midnight + day) } as const
}

type Price = ReturnType<typeof price>
const min = (a: bigint, b: bigint) => (a < b ? a : b)
const rate = (base: bigint, bps: number) => (base * BigInt(bps)) / 10000n

export async function offers(
  tx: Tx,
  customerId: string,
  skuId: string,
  base: Price,
  policy: Loyalty,
) {
  const { tier } = await membership(tx, customerId, policy)
  const prices = await tx.memberPrice.findUnique({ where: { skuId } })
  const { balances } = await wallet(tx, customerId)
  const member = BigInt(prices?.[tier] ?? 0)
  const room = min(base.total - 1n, base.contribution - base.minimum)
  const cap = min(room, BigInt(policy.redeemCap))
  const limit = (amount: bigint) =>
    cap > 0n && amount > 0n ? min(amount, cap) : 0n
  const discounts = {
    member: member <= room ? member : 0n,
    points: limit(balances.points),
    cashback: limit(balances.cashback),
    referral: limit(balances.referral),
  }
  const points = rate(base.total, policy.pointsBps)
  const cashback = rate(base.total, policy.cashbackBps)
  const funded = points + cashback <= room
  return {
    tier,
    discounts,
    points: funded ? points : 0n,
    cashback: funded ? cashback : 0n,
    rewardDays: policy.rewardDays,
    redeemCap: policy.redeemCap,
    version: policy.version,
  }
}

export type Selection = {
  benefit?: Currency | 'member'
  loyaltyVersion?: number
  visitId?: string
}
export async function benefits(
  tx: Tx,
  customerId: string | null | undefined,
  skuId: string,
  base: Price,
  promo: bigint,
  input: Selection,
) {
  const { benefit, loyaltyVersion, visitId } = input
  const policy = await tx.loyalty.findUniqueOrThrow({ where: { id: 1 } })
  const quote =
    customerId && policy.enabled
      ? await offers(tx, customerId, skuId, base, policy)
      : null
  const discount = benefit ? quote?.discounts[benefit] : promo
  if (
    (benefit && (promo || !discount)) ||
    (quote?.version ?? 0) !== (loyaltyVersion ?? 0)
  )
    throw new ConflictException({
      code: 'LOYALTY_CHANGED',
      message: 'Manfaat berubah. Periksa kembali harga dan potongan.',
    })
  const points = discount ? 0n : (quote?.points ?? 0n)
  const cashback = discount ? 0n : (quote?.cashback ?? 0n)
  const visit = visitId
    ? await tx.campaignVisit.findUnique({ where: { id: visitId } })
    : null
  const campaign =
    visit &&
    +(visit.expiresAt ?? new Date(+visit.createdAt + 1800000)) > Date.now()
      ? visit.code
      : undefined
  let commission = 0n
  if (campaign && policy.enabled && policy.partnerBps) {
    const partner = await tx.campaign.findFirst({
      where: { code: campaign, approved: true, partnerCode: { not: null } },
      select: { partner: { select: { id: true } } },
    })
    const fee = rate(base.total - (discount ?? 0n), policy.partnerBps)
    if (
      partner?.partner &&
      partner.partner.id !== customerId &&
      fee + points + cashback + (discount ?? 0n) <=
        base.contribution - base.minimum
    )
      commission = fee
  }
  return {
    discount: discount ?? 0n,
    snapshot: {
      campaign,
      benefit,
      memberTier: quote?.tier,
      points,
      cashback,
      rewardDays: quote?.rewardDays,
      commission,
      verifyDays: commission ? policy.verificationDays : undefined,
    },
  }
}
