import { releaseDiscounts } from '../loyalty/rewards'
import { Interval } from '@nestjs/schedule'
import { Injectable } from '@nestjs/common'
import { db } from '../../db'
import { lock } from '../catalog/rules'

@Injectable()
export class Expiry {
  @Interval(60000)
  async cleanup() {
    const now = new Date()
    const cutoff = new Date(+now - 90 * 86400000)
    await db.customerCode.deleteMany({
      where: { expires: { lt: now } },
      limit: 500,
    })
    await db.codeRequest.deleteMany({
      where: { sent: { lte: new Date(+now - 60000) } },
      limit: 500,
    })
    await db.guest.deleteMany({
      where: {
        expires: { lt: now },
        orders: { none: {} },
        recovered: { none: {} },
      },
      limit: 500,
    })
    await db.$executeRaw`
      DELETE FROM "PaymentAttempt" WHERE ("guestId", attempt) IN (
        SELECT p."guestId", p.attempt FROM "PaymentAttempt" p
        JOIN "Order" o ON o.id=p."orderId"
        WHERE p."createdAt" < ${cutoff} AND o."updatedAt" < ${cutoff}
          AND (o."paymentStatus"='EXPIRED' OR
             (o."paymentStatus"='PAID' AND o."fulfillmentStatus" IN ('SUCCESS','FAILED','PARTIAL')))
          AND NOT EXISTS (SELECT FROM "Review" r WHERE r."orderId"=o.id AND r.resolved IS NULL)
        ORDER BY p."createdAt" LIMIT 500
      )`
    // Keep historical WIB reports intact when removing expired attribution IDs.
    await db.$executeRaw`
      WITH archived AS (
        DELETE FROM "CampaignVisit" WHERE id IN (
          SELECT id FROM "CampaignVisit" WHERE "createdAt" < ${cutoff}
            AND ("expiresAt" IS NULL OR "expiresAt" < ${now})
          ORDER BY "createdAt" LIMIT 500
        ) RETURNING *
      )
      INSERT INTO "VisitDay" (day, code, visits, selected)
        SELECT date_trunc('day', "createdAt" + interval '7 hours') - interval '7 hours',
               code, count(*), count("skuId") FROM archived GROUP BY 1,2
      ON CONFLICT (day, code) DO UPDATE SET visits="VisitDay".visits+excluded.visits,
        selected="VisitDay".selected+excluded.selected`
  }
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
