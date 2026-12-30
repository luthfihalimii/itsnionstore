import { ConflictException, Injectable } from '@nestjs/common'
import { Interval } from '@nestjs/schedule'
import type { Order, RewardLot } from '@prisma/client'
import { db, type Tx } from '../../db'
import { refreshEdition } from '../operations/editions'
import { lock } from '../catalog/rules'

export const day = 86400000
export type Currency = 'points' | 'cashback' | 'referral'

// Writers hold the account lock. Every balance adjustment has an immutable counterpart.
async function adjust(
  tx: Tx,
  lot: RewardLot,
  orderId: string,
  action: string,
  amount: bigint,
) {
  const { source, kind } = lot
  await tx.rewardEvent.create({
    data: { source, kind, orderId, action, amount },
  })
  return tx.rewardLot.update({
    where: { source_kind: { source, kind } },
    data: {
      balance: { increment: amount },
      revoked: action === 'REVERSE' ? true : undefined,
    },
  })
}

async function credit(
  tx: Tx,
  customerId: string,
  source: string,
  kind: Currency,
  amount: bigint,
  days: number,
  now: Date,
) {
  if (!amount) return
  await tx.rewardLot.create({
    data: {
      customerId,
      source,
      kind,
      balance: amount,
      expiresAt: new Date(+now + days * day),
      events: { create: { orderId: source, action: 'EARN', amount } },
    },
  })
}

export async function wallet(tx: Tx, customerId: string) {
  const lots = await tx.rewardLot.findMany({
    where: { customerId, balance: { not: 0 } },
    orderBy: [{ expiresAt: 'asc' }, { source: 'asc' }],
  })
  const balances = { points: 0n, cashback: 0n, referral: 0n }
  const active: RewardLot[] = []
  const now = new Date()
  for (const lot of lots) {
    if (lot.balance > 0n && lot.expiresAt <= now) {
      await adjust(tx, lot, lot.source, 'EXPIRE', -lot.balance)
      continue
    }
    balances[lot.kind as Currency] += lot.balance
    if (lot.balance > 0n) active.push(lot)
  }
  return { balances, active }
}

export async function redeem(
  tx: Tx,
  customerId: string,
  orderId: string,
  kind: Currency,
  amount: bigint,
) {
  const { balances, active } = await wallet(tx, customerId)
  if (balances[kind] >= amount) {
    for (const lot of active) {
      if (lot.kind !== kind || +lot.expiresAt <= Date.now()) continue
      const part = amount < lot.balance ? amount : lot.balance
      await adjust(tx, lot, orderId, 'USE', -part)
      amount -= part
      if (!amount) return
    }
  }
  throw new ConflictException('Saldo berubah. Periksa kembali potongan.')
}

export async function delivered(tx: Tx, o: Order, now: Date) {
  if (o.paymentStatus !== 'PAID' || o.refundStartedAt) return
  if (o.customerId && o.rewardDays) {
    for (const kind of ['points', 'cashback'] as const)
      await credit(tx, o.customerId, o.id, kind, o[kind], o.rewardDays, now)
    const invite = await tx.invitation.findUnique({ where: { orderId: o.id } })
    if (invite?.state === 'WAITING')
      await tx.invitation.update({
        where: { orderId: o.id },
        data: {
          state: o.total >= invite.minimum ? 'PENDING' : 'CANCELLED',
          verifyAt: new Date(+now + invite.verificationDays * day),
        },
      })
  }
  if (o.commission && o.verifyDays && !o.commissionState)
    await tx.order.update({
      where: { id: o.id },
      data: {
        commissionState: 'PENDING',
        verifyAt: new Date(+now + o.verifyDays * day),
      },
    })
}

export async function releaseDiscounts(tx: Tx, orderIds: string[]) {
  if (!orderIds.length) return
  await tx.invitation.updateMany({
    where: { orderId: { in: orderIds } },
    data: { state: 'CANCELLED' },
  })
  for (const event of await tx.rewardEvent.findMany({
    where: { orderId: { in: orderIds }, action: 'USE' },
    include: { lot: true },
  })) {
    const { lot, amount, orderId } = event
    const returned = await tx.rewardEvent.findFirst({
      where: { orderId, action: 'RETURN', source: lot.source, kind: lot.kind },
    })
    if (returned) continue
    await adjust(tx, lot, orderId, 'RETURN', -amount)
    if (!lot.revoked && +lot.expiresAt <= Date.now())
      await adjust(tx, lot, orderId, 'EXPIRE', amount)
  }
}

export async function cancelBenefits(tx: Tx, orderId: string) {
  await releaseDiscounts(tx, [orderId])
  for (const lot of await tx.rewardLot.findMany({
    where: { source: orderId, revoked: false },
    include: { events: true },
  })) {
    // Expired units are already gone. Spent units offset future earnings.
    const net = lot.events.reduce(
      (sum, e) =>
        ['EARN', 'EXPIRE'].includes(e.action) ? sum + e.amount : sum,
      0n,
    )
    await adjust(tx, lot, orderId, 'REVERSE', -net)
  }
  await cancelCommission(tx, orderId)
}

export async function cancelCommission(tx: Tx, orderId: string) {
  const cancelledCommissionAt = new Date()
  const cancelled = await tx.order.updateMany({
    where: {
      id: orderId,
      commission: { gt: 0 },
      OR: [
        { commissionState: null },
        { commissionState: { in: ['PENDING', 'VALID'] } },
      ],
    },
    data: { commissionState: 'CANCELLED', cancelledCommissionAt },
  })
  const corrected = await tx.order.updateMany({
    where: { id: orderId, commissionState: 'PAID' },
    data: { commissionState: 'CORRECTED', cancelledCommissionAt },
  })
  if (cancelled.count || corrected.count) {
    const delivery = await tx.delivery.findUnique({
      where: { orderId },
      select: { finished: true },
    })
    if (delivery?.finished) await refreshEdition(tx, delivery.finished)
  }
}

const eligible = {
  paymentStatus: 'PAID',
  fulfillmentStatus: 'SUCCESS',
  refundStartedAt: null,
  cases: { none: { blocks: true, resolved: null } },
}
@Injectable()
export class RewardReview {
  @Interval(60000)
  async run() {
    const now = new Date()
    const pending = { verifyAt: { lte: now } }
    await db.$transaction(async (tx) => {
      await lock(tx)
      await tx.order.updateMany({
        where: { ...eligible, ...pending, commissionState: 'PENDING' },
        data: { commissionState: 'VALID' },
      })
      const invites = await tx.invitation.findMany({
        where: { ...pending, state: 'PENDING', order: eligible },
        take: 100,
      })
      for (const i of invites) {
        await credit(
          tx,
          i.inviterId,
          i.orderId!,
          'referral',
          BigInt(i.reward),
          i.rewardDays,
          now,
        )
        await tx.invitation.update({
          where: { customerId: i.customerId },
          data: { state: 'VALID' },
        })
      }
      const expired = await tx.rewardLot.findMany({
        where: { expiresAt: { lte: now }, balance: { gt: 0 } },
        take: 100,
      })
      for (const lot of expired)
        await adjust(tx, lot, lot.source, 'EXPIRE', -lot.balance)
    })
  }
}
