import { liveProviders } from '../../provider-mode'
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
  mayarLive()
  if (
    !isUUID(setting('MAYAR_MERCHANT_ID')) ||
    !setting('MAYAR_API_KEY').trim() ||
    !setting('MAYAR_WEBHOOK_TOKEN').trim()
  )
    throw Error('Konfigurasi Mayar')
  const host = setting('MAYAR_CHECKOUT_HOST')
  if (liveProviders() && !host.endsWith('.myr.id'))
    throw Error('MAYAR_CHECKOUT_HOST')
  if (!/^[a-z0-9-]+\.(myr\.id|myr\.io|mayar\.io)$/.test(host))
    throw Error('MAYAR_CHECKOUT_HOST')
}
function mayarLive() {
  const live = liveProviders()
  if (
    localPayments() ||
    process.env.MAYAR_ENABLED !== 'true' ||
    (!live && process.env.MAYAR_SANDBOX !== 'true')
  )
    throw Error('Kanal Mayar tidak aktif')
  return live
}
// The global exception filter logs only the name. Keep provider data out of it.
function rejected(reason: string) {
  return Object.assign(new Error(reason), { name: 'Mayar: ' + reason })
}
async function request(
  route: 'payments' | 'transactions',
  input: string | object,
) {
  const origin = mayarLive() ? 'https://api.mayar.id' : 'https://api.mayar.io'
  const url = new URL('/hl/v2/payments/create', origin)
  if (typeof input === 'string') {
    if (!isUUID(input)) throw rejected('Referensi Mayar')
    url.pathname = '/hl/v2/' + route + '/' + encodeURIComponent(input)
  }
  const body = typeof input === 'string' ? undefined : input
  const response = await fetch(url.href, {
    method: body ? 'POST' : 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    headers: {
      Authorization: 'Bearer ' + setting('MAYAR_API_KEY'),
      'Content-Type': 'application/json',
    },
    body: body && JSON.stringify(body),
  })
  if (!response.ok) throw rejected('Permintaan Mayar gagal')
  const result = await response.json()
  if (result?.statusCode !== 200 || !result.data)
    throw rejected('Respons Mayar tidak valid')
  return result.data
}
export function safeUrl(value: string, invoice: string) {
  if (localPayments()) return doku.safeUrl(value, invoice)
  mayarLive()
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
  const data = await request('payments', {
    name: 'ItsNionStore',
    description: id,
    amount: Number(o.total),
    expiredAt: o.expiresAt.toISOString(),
    paymentMethod: 'qris',
  })
  if (!isUUID(data.id) || !isUUID(data.transactionId))
    throw rejected('Referensi Mayar')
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
    throw rejected('Referensi Mayar')
  const result = await transaction(transactionId)
  if (result.linkId !== linkId) throw rejected('Transaksi Mayar tidak cocok')
  return notification(o, result)
}

async function transaction(transactionId: string) {
  if (!isUUID(transactionId)) throw rejected('Referensi Mayar')
  const data = await request('transactions', transactionId)
  if (
    data.id !== transactionId ||
    !isUUID(data.paymentLink?.id) ||
    data.user?.id !== setting('MAYAR_MERCHANT_ID') ||
    !Number.isSafeInteger(data.amount) ||
    data.amount < 1 ||
    (data.currency !== undefined && data.currency !== 'IDR')
  )
    throw rejected('Transaksi Mayar tidak cocok')
  const status =
    data.status === 'paid'
      ? 'SUCCESS'
      : data.status === 'expired'
        ? 'EXPIRED'
        : 'PENDING'
  // Mayar exposes the last update, not a dedicated paid timestamp. Late updates require review.
  if (status === 'SUCCESS' && !Number.isSafeInteger(data.updatedAt))
    throw rejected('Waktu Mayar')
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

async function paymentDetails(linkId: string) {
  const link = await request('payments', linkId)
  if (
    link.id !== linkId ||
    link.type !== 'payment_request' ||
    link.userId !== setting('MAYAR_MERCHANT_ID')
  )
    throw rejected('Referensi Mayar tidak cocok')
  return link
}

export async function* callback(
  transactionId: string | undefined,
  productId: string | undefined,
) {
  // data.id identifies the webhook. Only Mayar can supply the linked transaction IDs.
  const details =
    !transactionId && productId ? await paymentDetails(productId) : undefined
  const ids = new Set<string>()
  let failure: unknown
  if (transactionId) ids.add(transactionId)
  else if (Array.isArray(details?.transactions)) {
    for (const item of details.transactions) {
      if (!isUUID(item?.id))
        failure = rejected('Referensi transaksi Mayar tidak cocok')
      else ids.add(item.id)
    }
  }
  if (!transactionId && productId) {
    const saved = await db.payment.findUnique({
      where: { linkId: productId },
      select: { gateway: true, transactionId: true },
    })
    if (saved?.gateway === 'mayar' && saved.transactionId)
      ids.add(saved.transactionId)
  }
  // Record each verified receipt before requesting a retry for any failed lookup.
  for (const id of ids) {
    try {
      const result = await transaction(id)
      if (productId && result.linkId !== productId)
        throw rejected('Tautan Mayar tidak cocok')
      if (result.status !== 'SUCCESS') continue
      const { linkId } = result
      let payment = await db.payment.findUnique({
        where: { linkId },
        include: { order: true },
      })
      if (!payment) {
        // Recover a lost creation response through the precommitted request UUID.
        const link = details ?? (await paymentDetails(linkId))
        if (!isUUID(link.description, '4'))
          throw rejected('Referensi Mayar tidak cocok')
        payment = await db.payment.findUnique({
          where: { requestId: link.description },
          include: { order: true },
        })
        if (
          !payment ||
          payment.gateway !== 'mayar' ||
          String(link.amount) !== String(payment.order.total)
        )
          throw rejected('Pesanan Mayar tidak cocok')
        await db.payment.updateMany({
          where: {
            orderId: payment.orderId,
            linkId: null,
            transactionId: null,
          },
          data: { linkId, transactionId: result.transactionId },
        })
        payment = await db.payment.findUnique({
          where: { linkId },
          include: { order: true },
        })
      }
      if (!payment || payment.gateway !== 'mayar')
        throw rejected('Tautan Mayar tidak cocok')
      yield notification(payment.order, result)
    } catch (error) {
      failure = error
    }
  }
  if (failure) throw failure
}
