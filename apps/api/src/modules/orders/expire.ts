import { releaseDiscounts } from '../loyalty/rewards'
import { Interval } from '@nestjs/schedule'
import { Injectable } from '@nestjs/common'
import { db } from '../../db'
import { lock } from '../catalog/rules'

@Injectable()
export class Expiry {
  @Interval(15000)
  async release() {
    const where = {
      paymentStartedAt: null,
      paymentStatus: 'PENDING',
      expiresAt: { lte: new Date() },
    }
    if (!(await db.order.findFirst({ where, select: { id: true } }))) return
    await db.$transaction(async (tx) => {
      await lock(tx)
      const now = new Date()
      const expired = await tx.order.updateManyAndReturn({
        where,
        data: {
          paymentStatus: 'EXPIRED',
          fulfillmentStatus: 'CANCELLED',
          version: { increment: 1 },
          updatedAt: now,
        },
        select: { id: true, rewardDays: true },
      })
      if (!expired.length) return
      await releaseDiscounts(
        tx,
        expired.filter((o) => o.rewardDays).map((o) => o.id),
      )
      const orderId = { in: expired.map((o) => o.id) }
      await tx.orderLine.updateMany({
        where: { orderId, finished: null },
        data: { status: 'CANCELLED' },
      })
      await tx.reservation.updateMany({
        where: { orderId, releasedAt: null },
        data: { releasedAt: now },
      })
      await tx.audit.createMany({
        data: expired.map((o) => ({
          actor: 'scheduler',
          action: 'EXPIRE_LOCAL_ORDER',
          target: o.id,
          changes: {},
          at: now,
        })),
      })
    })
  }
}
