import { isVoucher } from '@topup/shared'
import type {
  BillQuote,
  Choice,
  Detail,
  DiscountInput,
  Ticket,
} from '@topup/shared'
export const billCategories = [
  'PLN Pascabayar',
  'PDAM',
  'BPJS',
  'Internet',
  'Angsuran',
]
export { isVoucher, voucherCategories } from '@topup/shared'
export function useStore() {
  const visitorHeaders = useRequestEvent()?.context.visitorHeaders
  const baseURL = useRuntimeConfig().public.api.replace(/admin\/?$/, '')
  async function get<T>(path: string, attempt?: string, signal?: AbortSignal) {
    return $fetch<T>(path, {
      baseURL,
      credentials: 'include',
      retry: 0,
      signal,
      headers: attempt
        ? { 'Idempotency-Key': attempt }
        : await visitorHeaders?.(path),
      redirect: visitorHeaders ? 'error' : 'follow',
    }) as Promise<T>
  }
  async function checkout(body: object, attempt: string, retry: boolean) {
    const { token } = await get<{ token: string }>('guest-sessions/csrf')
    const opts = {
      baseURL,
      method: 'POST' as const,
      credentials: 'include' as const,
      retry: 0,
      headers: { 'x-csrf-token': token },
    }
    if (!retry) await $fetch('guest-sessions', opts)
    return $fetch<Ticket>('orders', {
      ...opts,
      body,
      headers: { ...opts.headers, 'Idempotency-Key': attempt },
    })
  }
  const paymentKeys = new Map<string, string>()
  async function pay(invoice: string, simulate = false) {
    const { token } = await get<{ token: string }>('guest-sessions/csrf')
    const attempt = paymentKeys.get(invoice) ?? crypto.randomUUID()
    paymentKeys.set(invoice, attempt)
    return $fetch<{ url?: string; code?: string }>(
      simulate ? 'payments/simulate' : 'payments',
      {
        baseURL,
        credentials: 'include',
        method: 'POST',
        body: { invoice },
        retry: 0,
        headers: {
          'x-csrf-token': token,
          'Idempotency-Key': attempt,
        },
      },
    )
  }
  async function recover(code: string) {
    const { token } = await get<{ token: string }>('guest-sessions/csrf')
    const opts = {
      baseURL,
      credentials: 'include' as const,
      method: 'POST' as const,
      retry: 0,
      headers: { 'x-csrf-token': token },
    }
    await $fetch('guest-sessions', opts)
    return $fetch<{ invoice: string }>('orders/recover', {
      ...opts,
      body: { code },
    })
  }
  async function reveal(invoice: string) {
    const { token } = await get<{ token: string }>('guest-sessions/csrf')
    return $fetch<{ token: string }>(
      'orders/' + encodeURIComponent(invoice) + '/reveal',
      {
        baseURL,
        credentials: 'include',
        method: 'POST',
        retry: 0,
        headers: { 'x-csrf-token': token },
      },
    )
  }
  async function quote(input: DiscountInput, code: string) {
    const { token } = await get<{ token: string }>('guest-sessions/csrf')
    return $fetch<{
      total: string
      discount: string
      priceVersion: number
      ends: string
      now: string
      flash: boolean
    }>('promo-quote', {
      baseURL,
      credentials: 'include',
      method: 'POST',
      headers: { 'x-csrf-token': token },
      body: { ...input, code },
      retry: 0,
    })
  }
  return { get, checkout, pay, recover, reveal, quote }
}
export type Nickname = {
  pending?: boolean
  invalid?: boolean
  error?: string
  name?: string
  simulation?: boolean
  proof?: string
}
export function needsNickname(product: Detail, result?: Nickname) {
  return !!(
    result?.pending ||
    result?.invalid ||
    (product.nickname === 'required' && !result?.proof)
  )
}
export const useDraft = () =>
  useState<{
    bill?: BillQuote
    nickname?: Nickname
    product: Detail
    choice: Choice
    playerId: string
    zoneId: string
    flashCode?: string
    repeatInvoice?: string
  } | null>('draft', () => null)
export function paymentLabel(o: Ticket) {
  const refund = o.refunds.find((r) => r.primary)
  if (o.fulfillmentStatus === 'PARTIAL') {
    const summary =
      refund?.status === 'REFUNDED'
        ? 'Terkirim sebagian. Dana produk gagal sudah dikembalikan.'
        : refund
          ? 'Terkirim sebagian. Refund sedang diproses.'
          : 'Sebagian produk berhasil dikirim.'
    return o.proofUnderReview ? summary + ' Bukti masih diperiksa.' : summary
  }
  if (refund)
    return refund.status === 'REFUNDED'
      ? 'Dana sudah dikembalikan.'
      : 'Pengembalian dana sedang diproses.'
  if (o.bill && o.paymentStatus === 'PAID') {
    if (o.bill.receipt) return 'Tagihan lunas.'
    if (o.fulfillmentStatus === 'FAILED')
      return 'Pembayaran diterima. Tagihan belum dilunasi.'
    return 'Pembayaran diterima, pelunasan sedang diperiksa.'
  }
  if (o.caseStatus === 'OPEN')
    return o.fulfillmentStatus === 'SUCCESS' && !o.resultAvailable
      ? 'Pengisian tercatat. Bukti masih diperiksa.'
      : 'Pesanan sedang diperiksa. Jangan bayar ulang.'
  if (o.fulfillmentStatus === 'SUCCESS')
    return isVoucher(o.category) ? 'Voucher siap dibuka.' : 'Top-up berhasil.'
  if (o.paymentStatus === 'PAID')
    return o.fulfillmentStatus === 'FAILED'
      ? 'Pembayaran diterima. Produk gagal dikirim.'
      : 'Pembayaran diterima. Produk sedang dikirim.'
  if (o.paymentStatus === 'EXPIRED') return 'Waktu pembayaran sudah habis.'
  return o.verifying
    ? 'Kami sedang memeriksa pembayaran. Jangan bayar ulang.'
    : 'Belum dibayar'
}

export function cover(category: string, slug: string) {
  const n = ['Pulsa', 'Paket data', 'Token PLN'].indexOf(category)
  return (
    'cover-' + (n < 0 ? slug.charCodeAt(slug.length - 1) % 3 : n + 3) + '.webp'
  )
}
export function productImage(icon: string, category: string, slug: string) {
  return /^[a-zA-Z0-9_-]+[.](webp|png|jpe?g|avif)$/.test(icon)
    ? icon
    : cover(category, slug)
}
