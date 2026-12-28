import { Injectable } from '@nestjs/common'
import { Interval } from '@nestjs/schedule'
import { db, audit } from '../../db'
import { lock } from '../catalog/rules'
import { review, minute } from '../../jobs/state'

@Injectable()
export class Reconciliation {
  @Interval(60000)
  async tick() {
    const now = new Date()
    const hour = new Date(Math.floor(+now / 3600000) * 3600000)
    await db.$transaction(async (tx) => {
      const claimed = await tx.job.createMany({
        data: [{ kind: 'compare:' + hour.toISOString(), state: 'DONE' }],
        skipDuplicates: true,
      })
      if (!claimed.count) return
      await lock(tx)
      const cutoff = new Date(+now - 15 * minute)
      const orders = await tx.order.findMany({
        where: {
          OR: [
            {
              paymentStatus: 'PAID',
              NOT: { payment: { receipts: { some: { primary: true } } } },
            },
            {
              fulfillmentStatus: {
                in: ['SUCCESS', 'FAILED', 'PARTIAL', 'PROCESSING'],
              },
              delivery: null,
            },
            {
              fulfillmentStatus: 'PROCESSING',
              delivery: { started: { lte: cutoff } },
            },
            { fulfillmentStatus: 'QUEUED', updatedAt: { lte: cutoff } },
            {
              fulfillmentStatus: { in: ['SUCCESS', 'PARTIAL'] },
              delivery: { actualCost: null },
            },
            {
              payment: {
                receipts: { some: { primary: true, refund: { isNot: null } } },
              },
              fulfillmentStatus: { notIn: ['FAILED', 'PARTIAL'] },
            },
          ],
        },
        include: {
          cases: { where: { reason: 'SUPPLIER_COST' }, select: { id: true } },
          delivery: { select: { actualCost: true } },
          payment: {
            select: {
              receipts: {
                where: { primary: true },
                select: { refund: { select: { id: true } } },
              },
            },
          },
        },
      })
      for (const o of orders) {
        const primary = o.payment?.receipts[0]
        if (!primary && o.paymentStatus === 'PAID')
          await review(tx, 'PAYMENT_NOT_MATCHED', o)
        if (
          primary?.refund &&
          !['FAILED', 'PARTIAL'].includes(o.fulfillmentStatus)
        )
          await review(tx, 'REFUND_CONFLICT', o)
        if (o.fulfillmentStatus === 'QUEUED')
          await review(tx, 'QUEUE_DELAY', o, undefined, undefined, false)
        else if (o.fulfillmentStatus === 'PROCESSING' && o.delivery)
          await review(tx, 'DELIVERY_PENDING', o)
        else if (
          ['SUCCESS', 'FAILED', 'PARTIAL', 'PROCESSING'].includes(
            o.fulfillmentStatus,
          ) &&
          !o.delivery
        )
          await review(tx, 'MISSING_REFERENCE', o)
        else if (
          ['SUCCESS', 'PARTIAL'].includes(o.fulfillmentStatus) &&
          !o.delivery?.actualCost &&
          !o.cases.length
        )
          await review(tx, 'SUPPLIER_COST', o, undefined, undefined, false)
      }
      const unmatched = await tx.receipt.findMany({
        where: { primary: false, reviews: { none: {} } },
        include: { payment: { include: { order: true } } },
      })
      for (const r of unmatched)
        await review(
          tx,
          'PAYMENT_MISMATCH',
          r.payment?.order,
          r.eventId,
          r.id,
          false,
        )
      await audit(
        tx,
        'scheduler',
        hour.getUTCHours() === 17 ? 'WIB_CLOSE' : 'RECONCILE',
        hour.toISOString(),
        { orders: orders.length, unmatched: unmatched.length },
      )
    })
  }
}
