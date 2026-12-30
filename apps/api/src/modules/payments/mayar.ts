import type { Order } from '@prisma/client'
import { isUUID } from 'class-validator'
import { db, setting } from '../../db'
import { localPayments } from '../catalog/provider'
import { simulationCase } from '../fulfillment/digiflazz'
import * as doku from './doku'

export function configureMayar() {
  if (!['', 'true', 'false'].includes(process.env.MAYAR_ENABLED ?? ''))
    throw Error('MAYAR_ENABLED')
  if (process.env.MAYAR_ENABLED !== 'true') return
  sandbox()
  if (
    !isUUID(setting('MAYAR_MERCHANT_ID')) ||
    !setting('MAYAR_API_KEY').trim() ||
    !setting('MAYAR_WEBHOOK_TOKEN').trim()
  )
    throw Error('Konfigurasi Mayar')
  const host = setting('MAYAR_CHECKOUT_HOST')
  if (!/^[a-z0-9-]+\.(myr\.id|myr\.io|mayar\.io)$/.test(host))
    throw Error('MAYAR_CHECKOUT_HOST')
}
function sandbox() {
  if (
    localPayments() ||
    process.env.MAYAR_ENABLED !== 'true' ||
    process.env.MAYAR_SANDBOX !== 'true' ||
    process.env.NODE_ENV === 'production'
  )
    throw Error('Sandbox Mayar tidak aktif')
}
async function request(path: string, body?: object) {
  sandbox()
  // Mayar V2 sandbox is api.mayar.io. Production uses api.mayar.id.
  const response = await fetch('https://api.mayar.io/hl/v2/' + path, {
    method: body ? 'POST' : 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: {
      Authorization: 'Bearer ' + setting('MAYAR_API_KEY'),
      'Content-Type': 'application/json',
    },
    body: body && JSON.stringify(body),
  })
  if (!response.ok) throw Error('Permintaan Mayar gagal')
  const result = await response.json()
  if (result?.statusCode !== 200 || !result.data)
    throw Error('Respons Mayar tidak valid')
  return result.data
}
export function safeUrl(value: string, invoice: string) {
  if (localPayments()) return doku.safeUrl(value, invoice)
  sandbox()
  const url = new URL(value)
  if (
    url.origin !== 'https://' + setting('MAYAR_CHECKOUT_HOST') ||
    url.username ||
    url.password ||
    !/^\/pl\/[A-Za-z0-9_-]+$/.test(url.pathname) ||
    url.search ||
    url.hash
  )
    throw Error('URL Mayar ditolak')
  return url.href
}
export async function createSession(o: Order, id: string) {
  if (localPayments()) return doku.createSession(o, id)
  if (
    o.billId ||
    simulationCase(o) ||
    !Number.isSafeInteger(Number(o.total)) ||
    o.expiresAt <= new Date()
  )
    throw Error('Parameter Mayar')
  const data = await request('payments/create', {
    name: 'ItsNionStore',
    description: id,
    amount: Number(o.total),
    expiredAt: o.expiresAt.toISOString(),
    paymentMethod: 'qris',
  })
  if (!isUUID(data.id) || !isUUID(data.transactionId))
    throw Error('Referensi Mayar')
  return {
    url: safeUrl(data.link, o.invoice),
    expiresAt: o.expiresAt,
    transactionId: data.transactionId as string,
    linkId: data.id as string,
  }
}

export async function check(
  o: Order,
  linkId: string | null,
  transactionId: string | null,
): Promise<doku.Notification> {
  if (localPayments()) return doku.check(o, '')
  if (o.billId || simulationCase(o) || !linkId || !transactionId)
    throw Error('Referensi Mayar')
  const result = await transaction(transactionId)
  if (result.linkId !== linkId) throw Error('Transaksi Mayar tidak cocok')
  return notification(o, result)
}

async function transaction(transactionId: string) {
  if (!isUUID(transactionId)) throw Error('Referensi Mayar')
  const data = await request('transactions/' + transactionId)
  if (
    data.id !== transactionId ||
    !isUUID(data.paymentLink?.id) ||
    data.user?.id !== setting('MAYAR_MERCHANT_ID') ||
    !Number.isSafeInteger(data.amount) ||
    data.amount < 1 ||
    (data.currency !== undefined && data.currency !== 'IDR')
  )
    throw Error('Transaksi Mayar tidak cocok')
  const status =
    data.status === 'paid'
      ? 'SUCCESS'
      : data.status === 'expired'
        ? 'EXPIRED'
        : 'PENDING'
  // Mayar exposes the last update, not a dedicated paid timestamp. Late updates require review.
  if (status === 'SUCCESS' && !Number.isSafeInteger(data.updatedAt))
    throw Error('Waktu Mayar')
  return {
    transactionId,
    linkId: data.paymentLink.id as string,
    status,
    amount: data.amount as number,
    qris: data.paymentMethod === 'QRIS',
    date:
      status === 'SUCCESS' ? new Date(data.updatedAt).toISOString() : undefined,
  }
}

function notification(
  o: Order,
  data: Awaited<ReturnType<typeof transaction>>,
): doku.Notification {
  if (o.billId || simulationCase(o)) throw Error('Produk hanya untuk simulasi.')
  return {
    order: { invoice_number: o.invoice, amount: data.amount, currency: 'IDR' },
    transaction: { status: data.status, date: data.date },
    channel: { id: data.qris ? 'QRIS_MAYAR' : 'OTHER_MAYAR' },
    service: { id: data.qris ? 'QRIS' : 'OTHER' },
    emoney_payment: { approval_code: data.transactionId },
  }
}

export async function callback(transactionId: string) {
  const result = await transaction(transactionId)
  if (result.status !== 'SUCCESS') return
  const { linkId } = result
  let payment = await db.payment.findUnique({
    where: { linkId },
    include: { order: true },
  })
  if (!payment) {
    // A timeout can hide both provider IDs. Recover only via our precommitted request UUID.
    const link = await request('payments/' + linkId)
    if (
      link.id !== linkId ||
      link.type !== 'payment_request' ||
      link.userId !== setting('MAYAR_MERCHANT_ID') ||
      !isUUID(link.description, '4')
    )
      throw Error('Referensi Mayar tidak cocok')
    payment = await db.payment.findUnique({
      where: { requestId: link.description },
      include: { order: true },
    })
    if (
      !payment ||
      payment.gateway !== 'mayar' ||
      String(link.amount) !== String(payment.order.total)
    )
      throw Error('Pesanan Mayar tidak cocok')
    await db.payment.updateMany({
      where: { orderId: payment.orderId, linkId: null, transactionId: null },
      data: { linkId, transactionId },
    })
    payment = await db.payment.findUnique({
      where: { linkId },
      include: { order: true },
    })
  }
  if (!payment || payment.gateway !== 'mayar')
    throw Error('Tautan Mayar tidak cocok')
  return notification(payment.order, result)
}
