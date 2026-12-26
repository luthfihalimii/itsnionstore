import type { Choice, Detail, Ticket } from '@topup/shared'
export function useStore() {
  const baseURL = useRuntimeConfig().public.api.replace(/admin\/?$/, '')
  function get<T>(path: string, attempt?: string) {
    return $fetch<T>(path, {
      baseURL,
      credentials: 'include',
      retry: 0,
      headers: attempt ? { 'Idempotency-Key': attempt } : undefined,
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
  async function pay(invoice: string, simulate = false) {
    const { token } = await get<{ token: string }>('guest-sessions/csrf')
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
          'Idempotency-Key': crypto.randomUUID(),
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
  return { get, checkout, pay, recover, reveal }
}
export const useDraft = () =>
  useState<{
    product: Detail
    choice: Choice
    playerId: string
    zoneId: string
  } | null>('draft', () => null)
export function paymentLabel(o: Ticket) {
  const refund = o.refunds.find((r) => r.primary)
  if (refund)
    return refund.status === 'REFUNDED'
      ? 'Dana sudah dikembalikan.'
      : 'Pengembalian dana sedang diproses.'
  if (o.caseStatus === 'OPEN')
    return o.fulfillmentStatus === 'SUCCESS' && !o.resultAvailable
      ? 'Pengisian tercatat. Bukti masih diperiksa.'
      : 'Pesanan sedang diperiksa. Jangan bayar ulang.'
  if (o.fulfillmentStatus === 'SUCCESS') return 'Top-up berhasil.'
  if (o.paymentStatus === 'PAID')
    return o.fulfillmentStatus === 'FAILED'
      ? 'Pembayaran diterima. Produk gagal dikirim.'
      : 'Pembayaran diterima. Produk sedang dikirim.'
  if (o.paymentStatus === 'EXPIRED') return 'Waktu pembayaran sudah habis.'
  return o.verifying
    ? 'Kami sedang memeriksa pembayaran. Jangan bayar ulang.'
    : 'Belum dibayar'
}
