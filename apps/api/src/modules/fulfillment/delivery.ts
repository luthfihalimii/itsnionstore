import { liveProviders } from '../../provider-mode'
import { refundRejected } from '../operations/auto-refund'
import { prepareRoute } from './routing'
import { localSuppliers } from '../catalog/provider'
import { refreshEdition } from '../operations/editions'
import { currentBill } from '../orders/bills'
import { delivered } from '../loyalty/rewards'
import type { OrderLine } from '@prisma/client'
import { randomUUID } from 'node:crypto'
import { db, audit, type Tx } from '../../db'
import {
  change,
  locked,
  minute,
  protect,
  review,
  type Locked,
} from '../../jobs/state'
import { lock } from '../catalog/rules'
import { fixture, integer, isVoucher } from '../catalog/provider'
import { queueEmail } from '../customers/mailketing'
import { adapterFor } from './adapters'
import { target as destination, type Result } from './contract'
import * as digi from './digiflazz'

export async function result(
  tx: Tx,
  r: Result,
  eventId?: string,
  expected?: string,
  provider = 'digiflazz',
) {
  const ref = typeof r?.ref_id === 'string' ? r.ref_id : ''
  const match = await tx.orderLine.findUnique({
    where: { ref: expected || ref },
    select: { orderId: true },
  })
  const target =
    match ??
    (await tx.delivery.findUnique({
      where: { ref: expected || ref },
      select: { orderId: true },
    }))
  if (!target) {
    const rejected = await tx.supplierRoute.findUnique({
      where: { rejectedRef: expected || ref },
    })
    if (!rejected) return review(tx, 'UNKNOWN_REFERENCE', undefined, eventId)
    const order = await locked(tx, rejected.orderId)
    if (
      ref === rejected.rejectedRef &&
      provider === rejected.initial &&
      r.buyer_sku_code === rejected.code &&
      r.customer_no === destination(order) &&
      r.status === 'Gagal' &&
      r.rc === '02'
    )
      return
    return review(tx, 'CONFLICTING_RESULT', order, eventId)
  }
  const o = await locked(tx, target.orderId)
  if (o.billId) return review(tx, 'SUPPLIER_MISMATCH', o, eventId)
  const delivery = o.delivery
  if (!delivery) return review(tx, 'UNKNOWN_REFERENCE', undefined, eventId)
  const line = o.lines.find((l) => l.ref === (expected || ref))
  if (
    ref !== (line?.ref ?? delivery.ref) ||
    provider !== o.supplier ||
    r.buyer_sku_code !==
      (line?.supplierCode ?? o.offerCode ?? o.supplierCode) ||
    r.customer_no !== destination(line ?? o)
  )
    return review(tx, 'SUPPLIER_MISMATCH', o, eventId)
  const success = r.status === 'Sukses' && r.rc === '00'
  const failed = r.status === 'Gagal' && r.rc === '02'
  if (!success && !failed) return
  const final = success ? 'SUCCESS' : 'FAILED'
  const now = new Date()
  let actual: bigint | null = null
  if (success) {
    try {
      const value = integer(r.price)
      if (value > 0) actual = BigInt(value)
    } catch {
      actual = null
    }
  }
  const value = typeof r.sn === 'string' ? r.sn.trim() : ''
  const serial =
    o.category === 'Token PLN'
      ? /^\d{20}$/.test(value.replace(/[ -]/g, ''))
        ? protect(value.replace(/[ -]/g, ''))
        : null
      : value && (!isVoucher(o.category) || digi.voucherPattern.test(value))
        ? protect(value)
        : null
  if (line?.finished) {
    if (line.status !== final)
      return review(tx, 'CONFLICTING_RESULT', o, eventId)
    if (actual && line.actualCost === null) {
      // A newer supplier balance already includes this completed line.
      const { observed } = await tx.account.findUniqueOrThrow({
        where: { supplier: o.supplier },
      })
      const entry = await tx.orderLine.update({
        where: { ref },
        data: {
          actualCost: actual,
          debitPending: !observed || observed <= line.finished,
        },
      })
      await settleLineCost(tx, o, entry, now)
      if (delivery.finished) await refreshEdition(tx, delivery.finished)
      await change(tx, o, 'BUNDLE_COST_RECEIVED')
    }
    if (success && serial && !line.serial) {
      await tx.orderLine.update({ where: { ref }, data: { serial } })
      if (line.category === 'Game')
        await tx.review.updateMany({
          where: { orderId: o.id, reason: 'MISSING_RESULT', resolved: null },
          data: { resolved: new Date() },
        })
      await change(tx, o, 'RESULT_RECEIVED')
    }
    return
  }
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
  if (line) {
    await finishLine(tx, o, line, final, actual, serial, now)
    return
  }
  await finishSingle(tx, o, ref, final, actual, serial, now, eventId)
}

async function finishSingle(
  tx: Tx,
  o: Locked,
  ref: string,
  final: 'SUCCESS' | 'FAILED',
  actual: bigint | null,
  serial: string | null,
  now: Date,
  eventId?: string,
) {
  const success = final === 'SUCCESS'
  await clearPending(tx, o.id, now)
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
        where: { supplier: o.supplier },
        data: { debit: { increment: actual } },
      })
  }
  if (success) await refreshEdition(tx, now)
  if (success && (!actual || actual > o.maxCost))
    await review(tx, 'SUPPLIER_COST', o, eventId, undefined, false)
  if (success && !serial && !['Pulsa', 'Paket data'].includes(o.category))
    await review(tx, 'MISSING_RESULT', o)
}

async function clearPending(tx: Tx, orderId: string, now: Date) {
  await tx.review.updateMany({
    where: {
      orderId,
      reason: { in: ['DELIVERY_PENDING', 'CHECK_BLOCKED'] },
      resolved: null,
    },
    data: { resolved: now },
  })
}

async function finishLine(
  tx: Tx,
  o: Locked,
  line: OrderLine,
  status: 'SUCCESS' | 'FAILED',
  actualCost: bigint | null,
  serial: string | null,
  now: Date,
) {
  const success = status === 'SUCCESS'
  const entry = await tx.orderLine.update({
    where: { ref: line.ref },
    data: {
      status,
      finished: now,
      actualCost,
      debitPending: !!actualCost,
      serial: success ? serial : null,
    },
  })
  await audit(tx, 'system', 'BUNDLE_' + status, o.id, {
    position: line.position,
    amount: String(line.total),
  })
  if (success && !serial && line.category === 'Game')
    await review(tx, 'MISSING_RESULT', o, undefined, undefined, false)
  const final = await settleLineCost(tx, o, entry, now)
  if (!final) return change(tx, o, 'BUNDLE_PROGRESS')
  await clearPending(tx, o.id, now)
  await change(tx, o, 'DELIVERY_' + final, { fulfillmentStatus: final })
  if (final === 'SUCCESS') await delivered(tx, o, now)
  else
    await tx.invitation.updateMany({
      where: { orderId: o.id },
      data: { state: 'CANCELLED' },
    })
  if (final !== 'FAILED') await refreshEdition(tx, now)
  await queueEmail(tx, o, final)
}

async function settleLineCost(tx: Tx, o: Locked, entry: OrderLine, now: Date) {
  const lines = o.lines.map((l) => (l.ref === entry.ref ? entry : l))
  const complete = lines.every((l) => l.finished)
  const sent = lines.filter((l) => l.status === 'SUCCESS')
  const known = sent.every((l) => l.actualCost !== null)
  if (entry.debitPending && entry.actualCost)
    await tx.account.update({
      where: { supplier: o.supplier },
      data: { debit: { increment: entry.actualCost } },
    })
  if (entry.actualCost || entry.status === 'FAILED')
    await tx.reservation.update({
      where: { orderId: o.id },
      data:
        complete && known
          ? { releasedAt: now }
          : { amount: { decrement: entry.maxCost } },
    })
  if (
    entry.status === 'SUCCESS' &&
    (!entry.actualCost || entry.actualCost > entry.maxCost)
  )
    await review(tx, 'SUPPLIER_COST', o, undefined, undefined, false)
  if (!complete) return
  if (known && sent.every((l) => l.actualCost! <= l.maxCost))
    await tx.review.updateMany({
      where: { orderId: o.id, reason: 'SUPPLIER_COST', resolved: null },
      data: { resolved: now },
    })
  await tx.delivery.update({
    where: { orderId: o.id },
    data: {
      finished: o.delivery?.finished ?? now,
      actualCost: known
        ? sent.reduce((sum, l) => sum + l.actualCost!, 0n)
        : null,
    },
  })
  return !sent.length
    ? 'FAILED'
    : sent.length === lines.length
      ? 'SUCCESS'
      : 'PARTIAL'
}

export const deliveryDue = (d: { lastSent: Date; checks: number }) =>
  +d.lastSent + minute * 2 ** Math.min(d.checks, 3)
export async function deliver(id: string, manual = false, lease?: string) {
  const plan = await db.$transaction(async (tx) => {
    await lock(tx)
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
    if (o.route && !localSuppliers()) return review(tx, 'ROUTING_BLOCKED', o)
    if (
      o.route &&
      lease &&
      !(await tx.job.findFirst({
        where: {
          kind: 'send:' + id,
          lease,
          provider: o.supplier,
          until: { gt: new Date() },
        },
      }))
    )
      return
    const decision = o.route && !d ? await prepareRoute(tx, o) : 'send'
    if (decision === 'hold') return
    const adapter = adapterFor(o.supplier)
    if (!adapter?.supports(o) || (o.supplier !== 'digiflazz' && o.lines.length))
      return review(tx, 'SUPPLIER_MISMATCH', o)
    const simulation = digi.simulationCase(o)
    if (simulation && !fixture()) return review(tx, simulation, o)
    const ref = d?.ref ?? o.lines[0]?.ref ?? randomUUID()
    // Reject the whole pending batch before writing a delivery or sending any item.
    if (liveProviders()) {
      const invalid = o.lines.length
        ? o.lines.some(
            (line) =>
              !line.finished && !digi.validSubmission(line.ref, line.maxCost),
          )
        : !digi.validSubmission(ref, o.maxCost)
      if (invalid) return review(tx, 'DELIVERY_INVALID_LIMIT', o)
    }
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
        data: {
          orderId: id,
          ref,
          started: now,
          lastSent: now,
        },
      })
      await change(tx, o, 'DELIVERY_STARTED', {
        fulfillmentStatus: 'PROCESSING',
      })
    }
    const current = await tx.delivery.findUniqueOrThrow({
      where: { orderId: id },
    })
    if (decision === 'reject') {
      await audit(tx, 'system', 'FIXTURE_NOT_DELIVERED', id, {
        provider: o.supplier,
      })
      await tx.delivery.update({
        where: { orderId: id },
        data: { supplierFailure: true },
      })
      await finishSingle(
        tx,
        await locked(tx, id),
        current.ref,
        'FAILED',
        null,
        null,
        now,
      )
      await review(tx, 'ROUTING_EXHAUSTED', o, undefined, undefined, false)
      return refundRejected(tx, id)
    }
    if (simulation === 'BILL_SIMULATION_ONLY') {
      const number = destination(o)
      // In the fixture the submission and its simulated supplier record commit together.
      if (d) {
        if (!manual) return review(tx, 'DELIVERY_PENDING', o)
        const withheld = await tx.audit.findFirst({
          where: { target: id, action: 'BILL_CHANGED' },
        })
        if (!!d.serial === !!withheld) return review(tx, 'DELIVERY_PENDING', o)
        await audit(tx, 'system', 'BILL_STATUS_CHECKED', id)
        return finishSingle(
          tx,
          o,
          d.ref,
          d.serial ? 'SUCCESS' : 'FAILED',
          d.serial ? o.cost : null,
          d.serial,
          now,
        )
      }
      if (!o.billId || !currentBill(o, number, 'settle')) {
        await audit(tx, 'system', 'BILL_CHANGED', id)
        return review(tx, 'DELIVERY_PENDING', o)
      }
      const serial = protect('LUNAS-' + current.ref.toUpperCase())
      await audit(tx, 'system', 'BILL_SUBMITTED', id)
      if (number.endsWith('007')) {
        await tx.delivery.update({ where: { orderId: id }, data: { serial } })
        return review(tx, 'DELIVERY_PENDING', o)
      }
      return finishSingle(tx, o, current.ref, 'SUCCESS', o.cost, serial, now)
    }
    return { o, delivery: current, adapter }
  })
  if (!plan || plan instanceof Date) return plan
  const { o, delivery, adapter } = plan
  const pending = o.lines.length
    ? o.lines.filter((l) => !l.finished)
    : [{ ...o, ref: delivery.ref }]
  const submit = o.delivery ? adapter.check : adapter.send
  const responses = await Promise.all(
    pending.map(async (item) => ({
      ref: item.ref,
      response: await submit({ ...o, ...item }, item.ref).catch(() => null),
    })),
  )
  return db.$transaction(async (tx) => {
    await lock(tx)
    for (const { response, ref } of responses)
      if (response) await result(tx, response, undefined, ref, o.supplier)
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
