import { ServiceUnavailableException } from '@nestjs/common'
import { db, setting, type Tx } from '../../db'
import type { Order } from '@prisma/client'
import { isVoucher, billCategories } from '../catalog/provider'
import { queue } from '../../jobs/state'

export async function sendCode(
  recipient: string,
  purpose: 'register' | 'reset',
  code: string,
  minutes: number,
) {
  const subject =
    purpose === 'register'
      ? 'Verifikasi email pelanggan'
      : 'Atur ulang kata sandi'
  return send(
    recipient,
    subject,
    `<p>${subject}</p><p>Salin kode berikut ke halaman akun toko dalam ${minutes} menit.</p><p><strong>${code}</strong></p><p>Jangan bagikan kode ini. Abaikan email ini jika Anda tidak memintanya.</p>`,
  )
}
async function send(recipient: string, subject: string, content: string) {
  try {
    const response = await fetch('https://api.mailketing.co.id/api/v2/send', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      headers: {
        'Content-Type': 'application/json',
        'X-Api-Token': setting('MAILKETING_API_TOKEN'),
      },
      body: JSON.stringify({
        from_name: setting('MAILKETING_FROM_NAME'),
        from_email: setting('MAILKETING_FROM_EMAIL'),
        recipient,
        subject,
        content,
      }),
    })
    if (!response.ok || (await response.json()).success !== true) throw Error()
  } catch {
    throw new ServiceUnavailableException(
      'Email belum bisa dikirim. Coba lagi nanti.',
    )
  }
}

export async function queueEmail(tx: Tx, order: Order, event: string) {
  if (!order.customerId) return
  const { emailSubscription } = await tx.customer.findUniqueOrThrow({
    where: { id: order.customerId },
    select: { emailSubscription: true },
  })
  if (emailSubscription)
    await queue(
      tx,
      `mail:${order.id}:${event}:${emailSubscription}`,
      'mailketing',
    )
}

export async function sendUpdate(
  id: string,
  event: string,
  subscription: string,
) {
  const order = await db.order.findUniqueOrThrow({
    where: { id },
    select: {
      invoice: true,
      category: true,
      total: true,
      paymentStatus: true,
      fulfillmentStatus: true,
      refundStartedAt: true,
      customer: { select: { email: true, emailSubscription: true } },
    },
  })
  if (!subscription || order.customer?.emailSubscription !== subscription)
    return
  let subject: string
  let amount = order.total
  if (event === 'PAID') {
    if (
      order.paymentStatus !== 'PAID' ||
      ['SUCCESS', 'FAILED', 'PARTIAL'].includes(order.fulfillmentStatus)
    )
      return
    subject = 'Pembayaran diterima'
  } else if (event === 'SUCCESS' || event === 'FAILED' || event === 'PARTIAL') {
    if (order.fulfillmentStatus !== event || order.refundStartedAt) return
    subject = billCategories.includes(order.category)
      ? 'Periksa status pelunasan di invoice'
      : event === 'PARTIAL'
        ? 'Sebagian produk terkirim'
        : event === 'SUCCESS'
          ? isVoucher(order.category)
            ? 'Periksa status voucher di invoice'
            : 'Top-up berhasil'
          : 'Pengiriman gagal'
  } else {
    const refund = await db.refund.findFirst({
      where: { id: event, status: 'REFUNDED', receipt: { orderId: id } },
      select: {
        amount: true,
        receipt: { select: { amount: true, primary: true } },
      },
    })
    if (!refund) return
    subject = refund.receipt.primary
      ? 'Dana dikembalikan'
      : 'Pembayaran tambahan dikembalikan'
    amount = refund.amount ?? refund.receipt.amount
  }
  await send(
    order.customer.email,
    subject,
    `<p><strong>${subject}</strong></p><p>${order.invoice} · ${order.category} · Rp${amount.toLocaleString('id-ID')}</p><p>Buka Riwayat di ItsNionStore untuk status terbaru. Atur notifikasi di halaman Akun.</p>`,
  )
}
