import { refreshEdition } from '../operations/editions'
import { releaseDiscounts } from '../loyalty/rewards'
import { randomUUID } from 'node:crypto'
import { db, type Tx } from '../../db'
import { lock } from '../catalog/rules'
import { change, locked, minute, queue, review } from '../../jobs/state'
import { hash } from '../auth/security'
import { queueEmail } from '../customers/mailketing'
import { record } from './webhooks'
import * as mayar from './mayar'
import * as doku from './doku'

export function receiptReference(
  gateway: string,
  channel: string,
  code: string,
) {
  return hash(
    JSON.stringify(
      gateway === 'mayar'
        ? ['mayar', code.trim()]
        : [doku.client(), channel, code.trim()],
    ),
  )
}

function amount(value: unknown) {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) return null
  return typeof value === 'string' || typeof value === 'number'
    ? /^[1-9]\d{0,17}$/.test(String(value))
      ? BigInt(value)
      : null
    : null
}
export async function receive(
  tx: Tx,
  data: doku.Notification,
  eventId: string,
  gateway = 'doku',
) {
  const number = data.order?.invoice_number
  const found =
    typeof number === 'string'
      ? await tx.order.findUnique({ where: { invoice: number } })
      : null
  const o = found ? await locked(tx, found.id) : undefined
  const status = data.transaction?.status
  if (status === 'FAILED' || status === 'PENDING' || status === 'EXPIRED')
    return
  if (status !== 'SUCCESS') return review(tx, 'PAYMENT_UNKNOWN', o, eventId)
  const value = amount(data.order?.amount),
    code = data.emoney_payment?.approval_code,
    channel = data.channel?.id
  const date = data.transaction?.date
  const currency =
    data.order?.currency ??
    (o?.payment?.url && data.service?.id === 'QRIS' ? 'IDR' : undefined)
  if (
    !value ||
    typeof code !== 'string' ||
    !code.trim() ||
    typeof channel !== 'string' ||
    !channel ||
    typeof currency !== 'string' ||
    typeof date !== 'string' ||
    !/(Z|[+-]\d\d:\d\d)$/.test(date) ||
    !Number.isFinite(Date.parse(date))
  )
    return review(tx, 'RECEIPT_UNVERIFIED', o, eventId)
  const paidAt = new Date(date)
  const reference = receiptReference(gateway, channel, code)
  const prior = await tx.receipt.findUnique({ where: { reference } })
  if (prior) {
    if (
      prior.orderId !== o?.id ||
      prior.amount !== value ||
      prior.currency !== currency
    )
      await review(tx, 'RECEIPT_CONFLICT', o, eventId)
    return
  }
  const extra = o?.paymentStatus === 'PAID'
  const late = o && (o.paymentStatus === 'EXPIRED' || paidAt > o.expiresAt)
  const matched =
    o?.payment?.gateway === gateway &&
    currency === 'IDR' &&
    o.total === value &&
    data.service?.id === 'QRIS' &&
    channel === (gateway === 'mayar' ? 'QRIS_MAYAR' : 'QRIS_DOKU') &&
    +paidAt >= +o.paymentStartedAt! - 1000 &&
    +paidAt < Date.now() + minute
  const primary = !!matched && !late && !extra
  const receipt = await tx.receipt.create({
    data: {
      orderId: o?.payment?.orderId,
      reference,
      gateway,
      paidAt,
      currency,
      channel,
      amount: value,
      primary,
      eventId,
    },
  })
  if (currency === 'IDR') await refreshEdition(tx, paidAt)
  if (!o || !primary) {
    await review(
      tx,
      extra ? 'EXTRA_PAYMENT' : late ? 'LATE_PAYMENT' : 'PAYMENT_MISMATCH',
      o,
      eventId,
      receipt.id,
      !extra,
    )
    return
  }
  await tx.review.updateMany({
    where: { orderId: o.id, reason: 'WAITING_NOTIFICATION', resolved: null },
    data: { resolved: new Date() },
  })
  const blocked = !!(
    o.cases.some((c) => c.reason !== 'WAITING_NOTIFICATION') ||
    o.refundStartedAt ||
    o.reservation.releasedAt
  )
  await change(tx, o, 'PAYMENT_CONFIRMED', {
    paymentStatus: 'PAID',
    fulfillmentStatus: blocked ? 'WAITING_PAYMENT' : 'QUEUED',
  })
  await queueEmail(tx, o, 'PAID')
  if (blocked) return review(tx, 'DELIVERY_HELD', o, eventId)
  await queue(tx, 'send:' + o.id, 'digiflazz')
}

export async function reconcile(id: string) {
  const o = await db.order.findUniqueOrThrow({
    where: { id },
    include: { payment: true },
  })
  if (o.paymentStatus !== 'PENDING' || !o.paymentStartedAt) return
  const soonest = +o.paymentStartedAt + minute
  if (Date.now() < soonest) return new Date(soonest)
  await db.order.update({ where: { id }, data: { lastCheck: new Date() } })
  const isMayar = o.payment?.gateway === 'mayar'
  const data = await (
    isMayar
      ? mayar.check(o, o.payment!.linkId, o.payment!.transactionId)
      : doku.check(o, randomUUID())
  ).catch(() => null)
  if (isMayar && data?.transaction?.status === 'SUCCESS') {
    await record('mayar', Buffer.from(JSON.stringify(data)))
    return
  }
  return db.$transaction(async (tx) => {
    await lock(tx)
    const current = await locked(tx, id)
    if (current.paymentStatus !== 'PENDING') return
    const now = new Date()
    const same =
      data?.order?.invoice_number === o.invoice &&
      amount(data?.order?.amount) === o.total &&
      (!data?.order?.currency || data.order.currency === 'IDR')
    if (data?.transaction?.status === 'SUCCESS') {
      await review(
        tx,
        same ? 'WAITING_NOTIFICATION' : 'STATUS_MISMATCH',
        current,
      )
      return
    }
    if (
      same &&
      data?.transaction?.status === 'EXPIRED' &&
      now >= current.expiresAt &&
      !current.cases.length
    ) {
      if (current.rewardDays) await releaseDiscounts(tx, [current.id])
      await change(tx, current, 'PAYMENT_EXPIRED', {
        paymentStatus: 'EXPIRED',
        fulfillmentStatus: 'CANCELLED',
        expiredAt: now,
      })
      await tx.reservation.update({
        where: { orderId: id },
        data: { releasedAt: now },
      })
      return
    }
    if (
      Date.now() - +o.paymentStartedAt! >= 15 * minute &&
      (!current.payment?.url || now >= current.expiresAt)
    ) {
      await review(tx, 'PAYMENT_REVIEW', current)
      return
    }
    return new Date(Date.now() + minute)
  })
}
