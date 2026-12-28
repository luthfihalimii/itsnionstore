import { delivered } from '../loyalty/rewards'
import { randomUUID } from 'node:crypto'
import { db, type Tx } from '../../db'
import { change, locked, minute, protect, review } from '../../jobs/state'
import { lock } from '../catalog/rules'
import { integer } from '../catalog/provider'
import { queueEmail } from '../customers/mailketing'
import * as digi from './digiflazz'

export async function result(
  tx: Tx,
  r: digi.Result,
  eventId?: string,
  expected?: string,
) {
  const ref = typeof r?.ref_id === 'string' ? r.ref_id : ''
  const delivery = await tx.delivery.findUnique({
    where: { ref: expected || ref },
  })
  if (!delivery) return review(tx, 'UNKNOWN_REFERENCE', undefined, eventId)
  const o = await locked(tx, delivery.orderId)
  if (
    ref !== delivery.ref ||
    r.buyer_sku_code !== o.supplierCode ||
    r.customer_no !== digi.target(o)
  )
    return review(tx, 'SUPPLIER_MISMATCH', o, eventId)
  const success = r.status === 'Sukses' && r.rc === '00'
  const failed = r.status === 'Gagal' && r.rc === '02'
  if (!success && !failed) return
  const final = success ? 'SUCCESS' : 'FAILED'
  const value = typeof r.sn === 'string' ? r.sn.trim() : ''
  const serial =
    o.category === 'Token PLN'
      ? /^\d{20}$/.test(value.replace(/[ -]/g, ''))
        ? protect(value.replace(/[ -]/g, ''))
        : null
      : value
        ? protect(value)
        : null
  if (delivery.finished) {
    if (o.fulfillmentStatus !== final)
      return review(tx, 'CONFLICTING_RESULT', o, eventId)
    if (success && serial && !delivery.serial) {
      await tx.delivery.update({ where: { ref }, data: { serial } })
      await tx.review.updateMany({
        where: { orderId: o.id, reason: 'MISSING_RESULT', resolved: null },
        data: { resolved: new Date() },
      })
      await change(tx, o, 'RESULT_RECEIVED')
    }
    return
  }
  const now = new Date()
  await tx.review.updateMany({
    where: {
      orderId: o.id,
      reason: { in: ['DELIVERY_PENDING', 'CHECK_BLOCKED'] },
      resolved: null,
    },
    data: { resolved: now },
  })
  let actual: bigint | null = null
  if (success) {
    try {
      const value = integer(r.price)
      if (value > 0) actual = BigInt(value)
    } catch {
      actual = null
    }
  }
  await tx.delivery.update({
    where: { ref },
    data: {
      finished: now,
      serial: success ? serial : null,
      actualCost: actual,
      debitPending: success && !!actual,
    },
  })
  await change(tx, o, 'DELIVERY_' + final, { fulfillmentStatus: final })
  if (success) await delivered(tx, o, now)
  else
    await tx.invitation.updateMany({
      where: { orderId: o.id },
      data: { state: 'CANCELLED' },
    })
  await queueEmail(tx, o, final)
  if (!success || actual) {
    await tx.reservation.update({
      where: { orderId: o.id },
      data: { releasedAt: now },
    })
    if (actual)
      await tx.account.update({
        where: { id: 1 },
        data: { debit: { increment: actual } },
      })
  }
  if (success && (!actual || actual > o.maxCost))
    await review(tx, 'SUPPLIER_COST', o, eventId, undefined, false)
  if (success && !serial && !['Pulsa', 'Paket data'].includes(o.category))
    await review(tx, 'MISSING_RESULT', o)
}

export const deliveryDue = (d: { lastSent: Date; checks: number }) =>
  +d.lastSent + minute * 2 ** Math.min(d.checks, 3)
export async function deliver(id: string, manual = false) {
  const plan = await db.$transaction(async (tx) => {
    const o = await locked(tx, id)
    const d = o.delivery
    if (
      o.paymentStatus !== 'PAID' ||
      o.refundStartedAt ||
      o.reservation.releasedAt ||
      (manual && !d) ||
      o.cases.some((c) => !manual || c.reason !== 'DELIVERY_PENDING') ||
      !['QUEUED', 'PROCESSING'].includes(o.fulfillmentStatus) ||
      d?.finished
    )
      return
    const receipt = await tx.receipt.findFirst({
      where: { orderId: id, primary: true, amount: o.total, currency: 'IDR' },
    })
    if (!receipt) return review(tx, 'PAYMENT_NOT_MATCHED', o)
    const now = new Date()
    if (d) {
      if (+now - +d.started >= 24 * 60 * minute)
        return review(tx, 'CHECK_BLOCKED', o)
      if (!manual && +now - +d.started >= 15 * minute)
        return review(tx, 'DELIVERY_PENDING', o)
      const due = deliveryDue(d)
      if (+now < due) return new Date(Math.min(due, +d.started + 15 * minute))
      await tx.delivery.update({
        where: { orderId: id },
        data: { lastSent: now, checks: { increment: 1 } },
      })
    } else {
      await tx.delivery.create({
        data: { orderId: id, ref: randomUUID(), started: now, lastSent: now },
      })
      await change(tx, o, 'DELIVERY_STARTED', {
        fulfillmentStatus: 'PROCESSING',
      })
    }
    const current = await tx.delivery.findUniqueOrThrow({
      where: { orderId: id },
    })
    return { o, delivery: current }
  })
  if (!plan || plan instanceof Date) return plan
  const { o, delivery } = plan
  const response = await digi.send(o, delivery.ref).catch(() => null)
  return db.$transaction(async (tx) => {
    await lock(tx)
    if (response) await result(tx, response, undefined, delivery.ref)
    const current = await locked(tx, id)
    if (
      current.delivery?.finished ||
      current.cases.length ||
      (manual && Date.now() - +delivery.started >= 15 * minute)
    )
      return
    return new Date(
      Math.min(
        +delivery.started + 15 * minute,
        +delivery.lastSent + minute * 2 ** Math.min(delivery.checks, 3),
      ),
    )
  })
}
