import { liveProviders } from '../../provider-mode'
import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import type { Order } from '@prisma/client'
import { setting } from '../../db'
import { fixture, localPayments } from '../catalog/provider'
import { simulationCase } from '../fulfillment/digiflazz'
import { key } from '../auth/security'

export function configure() {
  const dataKey = key('PROVIDER_DATA_KEY')
  if (dataKey.equals(key()) || dataKey.equals(key('DESTINATION_KEY')))
    throw Error('Pisahkan kunci provider')
  if (!['', 'true', 'false'].includes(process.env.DOKU_SANDBOX ?? ''))
    throw Error('DOKU_SANDBOX')
  if (!localPayments()) {
    liveProviders()
    for (const name of ['DOKU_CLIENT_ID', 'DOKU_SECRET'])
      if (!setting(name).trim()) throw Error(name)
  }
  if (!fixture()) setting('DIGIFLAZZ_WEBHOOK_SECRET')
}
export const client = () =>
  localPayments() ? 'fixture' : setting('DOKU_CLIENT_ID')
export function secret(provider: 'doku' | 'digiflazz') {
  return (provider === 'doku' ? localPayments() : fixture())
    ? createHmac('sha256', key('PROVIDER_DATA_KEY')).update(provider).digest()
    : setting(provider === 'doku' ? 'DOKU_SECRET' : 'DIGIFLAZZ_WEBHOOK_SECRET')
}
export const timestamp = () => new Date().toISOString().slice(0, 19) + 'Z'
export function equal(a: string, b: string) {
  const x = Buffer.from(a),
    y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}
export function signature(
  id: string,
  date: string,
  target: string,
  raw?: Buffer,
  response = false,
) {
  const parts = [
    'Client-Id:' + client(),
    'Request-Id:' + id,
    (response ? 'Response' : 'Request') + '-Timestamp:' + date,
    'Request-Target:' + target,
  ]
  if (raw)
    parts.push('Digest:' + createHash('sha256').update(raw).digest('base64'))
  return (
    'HMACSHA256=' +
    createHmac('sha256', secret('doku'))
      .update(parts.join('\n'))
      .digest('base64')
  )
}
async function request(path: string, id: string, body?: object) {
  const date = timestamp()
  const payload = body ? JSON.stringify(body) : undefined
  const origin = liveProviders()
    ? 'https://api.doku.com'
    : 'https://api-sandbox.doku.com'
  const res = await fetch(origin + path, {
    method: body ? 'POST' : 'GET',
    body: payload,
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    headers: {
      'Content-Type': 'application/json',
      'Client-Id': client(),
      'Request-Id': id,
      'Request-Timestamp': date,
      Signature: signature(
        id,
        date,
        path,
        payload ? Buffer.from(payload) : undefined,
      ),
    },
  })
  const raw = Buffer.from(await res.arrayBuffer()),
    time = res.headers.get('response-timestamp')
  if (
    !res.ok ||
    !time ||
    res.headers.get('client-id') !== client() ||
    res.headers.get('request-id') !== id ||
    !equal(
      signature(id, time, path, body ? raw : undefined, true),
      res.headers.get('signature') || '',
    )
  )
    throw Error('Respons DOKU tidak terverifikasi')
  return JSON.parse(raw.toString())
}
export function safeUrl(value: string, invoice: string) {
  const url = new URL(value)
  if (
    url.username ||
    url.password ||
    !(localPayments()
      ? url.href === setting('WEB_ORIGIN') + '/simulasi/' + invoice
      : url.origin ===
          (liveProviders()
            ? 'https://jokul.doku.com'
            : 'https://sandbox.doku.com') &&
        /^\/checkout-link-v2\/[A-Za-z0-9_-]+$/.test(url.pathname) &&
        !url.search &&
        !url.hash)
  )
    throw Error('URL Checkout ditolak')
  return url.href
}
export async function createSession(o: Order, id: string) {
  const origin = setting('WEB_ORIGIN')
  if (localPayments())
    return { url: origin + '/simulasi/' + o.invoice, expiresAt: o.expiresAt }
  if (o.billId || simulationCase(o)) throw Error('Produk hanya untuk simulasi.')
  const callback = origin + '/invoice/' + o.invoice
  const minutes = Math.ceil((+o.expiresAt - Date.now()) / 60000)
  if (minutes < 1 || !Number.isSafeInteger(Number(o.total)))
    throw Error('Parameter checkout')
  const { response } = await request('/checkout/v1/payment', id, {
    order: {
      invoice_number: o.invoice,
      amount: Number(o.total),
      currency: 'IDR',
      callback_url: callback + '?return=1',
      callback_url_result: callback + '?return=1',
      callback_url_cancel: callback,
    },
    payment: { payment_due_date: minutes, payment_method_types: ['QRIS'] },
  })
  const { order, payment } = response
  if (
    order.invoice_number !== o.invoice ||
    order.currency !== 'IDR' ||
    String(order.amount) !== o.total.toString()
  )
    throw Error('Order berbeda')
  const date = String(payment.expired_date)
  if (!/^\d{14}$/.test(date)) throw Error('Tenggat DOKU')
  const expiresAt = new Date(
    date.replace(/^(....)(..)(..)(..)(..)(..)$/, '$1-$2-$3T$4:$5:$6+07:00'),
  )
  if (!Number.isFinite(+expiresAt)) throw Error('Tenggat DOKU')
  return { url: safeUrl(payment.url, o.invoice), expiresAt }
}
export interface Notification {
  order?: {
    invoice_number?: string
    currency?: string
    amount?: number | string
  }
  transaction?: { status?: string; date?: string }
  channel?: { id?: string }
  service?: { id?: string }
  emoney_payment?: { approval_code?: string }
}
export async function check(o: Order, id: string): Promise<Notification> {
  if (localPayments())
    return {
      order: {
        invoice_number: o.invoice,
        amount: String(o.total),
        currency: 'IDR',
      },
      transaction: {
        status: o.expiresAt <= new Date() ? 'EXPIRED' : 'PENDING',
      },
    }
  if (o.billId || simulationCase(o)) throw Error('Produk hanya untuk simulasi.')
  return request('/orders/v1/status/' + encodeURIComponent(o.invoice), id)
}
