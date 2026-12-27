<script setup lang="ts">
import type { Detail, Ticket } from '@topup/shared'
definePageMeta({ key: (route) => route.path })
const { get, pay } = useStore()
const route = useRoute()
const path = 'orders/' + encodeURIComponent(String(route.params.invoice))
const data = ref<Ticket>(),
  denied = ref(false),
  error = ref(false),
  busy = ref(false),
  paying = ref(false)
const message = ref(''),
  copy = ref(''),
  returned = ref(route.query.return === '1')
const seconds = ref(0)
let start = 0,
  deadline = 0,
  stopped = false
let poll: ReturnType<typeof setTimeout>, clock: ReturnType<typeof setInterval>
const verifying = computed(
  () =>
    data.value?.paymentStatus === 'PENDING' &&
    (returned.value || seconds.value === 0 || data.value.verifying),
)
const label = computed(() =>
  !data.value
    ? ''
    : verifying.value && data.value.caseStatus !== 'OPEN'
      ? 'Kami sedang memeriksa pembayaran. Jangan bayar ulang.'
      : paymentLabel(data.value),
)
const countdown = computed(
  () =>
    Math.floor(seconds.value / 60) +
    ':' +
    String(seconds.value % 60).padStart(2, '0'),
)
const canPay = computed(
  () =>
    !verifying.value &&
    !error.value &&
    data.value?.actions.some((a) => a === 'PAY' || a === 'RESUME'),
)
const delivery = {
  WAITING_PAYMENT: 'Menunggu pembayaran',
  QUEUED: 'Menunggu pengiriman',
  PROCESSING: 'Sedang dikirim',
  SUCCESS: 'Berhasil',
  FAILED: 'Gagal',
  CANCELLED: 'Dibatalkan',
}
function tick() {
  const previous = seconds.value
  seconds.value = Math.max(0, Math.ceil((deadline - performance.now()) / 1000))
  if (previous > 0 && !seconds.value && data.value?.paymentStatus === 'PENDING')
    load()
}
function schedule() {
  clearTimeout(poll)
  const elapsed = performance.now() - start
  if (
    stopped ||
    document.hidden ||
    denied.value ||
    elapsed >= 300000 ||
    (data.value && !data.value.actions.includes('REFRESH'))
  )
    return
  poll = setTimeout(load, elapsed < 60000 ? 5000 : 15000)
}
async function load() {
  if (busy.value || stopped || document.hidden) return
  busy.value = true
  const sent = performance.now()
  try {
    const ticket = await get<Ticket>(path)
    if (data.value && data.value.version > ticket.version) return
    data.value = ticket
    deadline =
      sent + Date.parse(ticket.expiresAt) - Date.parse(ticket.serverTime)
    tick()
    denied.value = false
    error.value = false
    if (ticket.paymentStatus !== 'PENDING' || ticket.caseStatus === 'OPEN')
      message.value = ''
  } catch (e) {
    if ((e as { status?: number }).status === 404) {
      data.value = undefined
      denied.value = true
    } else error.value = true
  } finally {
    busy.value = false
    schedule()
  }
}
function resume() {
  clearTimeout(poll)
  if (!document.hidden) {
    start = performance.now()
    load()
  }
}
async function checkout() {
  if (!data.value || !canPay.value || paying.value) return
  paying.value = true
  message.value = ''
  try {
    const result = await pay(data.value.invoice)
    if (result.url) {
      window.location.assign(result.url)
      return
    }
    message.value = 'Sesi pembayaran sedang diperiksa.'
  } catch {
    message.value =
      'Status pembayaran belum diperbarui. Periksa invoice sebelum melanjutkan.'
  } finally {
    paying.value = false
    await load()
  }
}
const draft = useDraft(),
  repeating = ref(false),
  repeatUnavailable = ref(false)
async function repeat() {
  const ticket = data.value
  if (!ticket || repeating.value) return
  repeating.value = true
  repeatUnavailable.value = false
  message.value = ''
  try {
    const { skuId } = await get<{ skuId: string }>(path + '/repeat')
    const product = await get<Detail>('products/' + ticket.slug)
    const choice = product.choices.find((c) => c.skuId === skuId && c.available)
    if (!choice) {
      repeatUnavailable.value = true
      return
    }
    draft.value = {
      product,
      choice,
      playerId: ticket.destinationMasked,
      zoneId: '',
      repeatInvoice: ticket.invoice,
    }
    await navigateTo('/checkout')
  } catch (e) {
    const status = (e as { status?: number }).status
    if (status === 404 || status === 409) repeatUnavailable.value = true
    else message.value = 'Harga terbaru belum bisa dimuat. Coba lagi.'
  } finally {
    repeating.value = false
  }
}
async function duplicate(value: string) {
  try {
    await navigator.clipboard.writeText(value)
    copy.value = 'Berhasil disalin.'
  } catch {
    copy.value = 'Belum tersalin. Pilih teks untuk menyalin.'
  }
}
onMounted(() => {
  resume()
  clock = setInterval(tick, 1000)
  document.addEventListener('visibilitychange', resume)
  window.addEventListener('pageshow', resume)
  window.addEventListener('online', resume)
})
onUnmounted(() => {
  stopped = true
  clearTimeout(poll)
  clearInterval(clock)
  document.removeEventListener('visibilitychange', resume)
  window.removeEventListener('pageshow', resume)
  window.removeEventListener('online', resume)
})
</script>
<template>
  <section class="panel narrow stack receipt">
    <template v-if="denied"
      ><h1>Invoice tidak dapat dibuka</h1>
      <p>
        Gunakan browser saat memesan atau hubungi bantuan resmi toko. Jangan
        bagikan OTP atau PIN.
      </p>
      <NuxtLink to="/bantuan/pulihkan"
        >Pulihkan akses invoice</NuxtLink
      ></template
    >
    <template v-else-if="data">
      <PurchaseHeader :step="3"
        ><h1 aria-live="polite">{{ label }}</h1></PurchaseHeader
      >
      <div>
        <strong>{{ data.invoice }}</strong><UButton
          variant="link"
          @click="duplicate(data.invoice)"
          >Salin nomor invoice</UButton
        >
        <p role="status">{{ copy }}</p>
      </div>
      <TokenReveal
        v-if="data.actions.includes('REVEAL_TOKEN')"
        :invoice="data.invoice"
      />
      <ol class="steps">
        <li :class="{ ok: data.paymentStatus === 'PAID' }">
          <strong
            >{{ data.paymentStatus === 'PAID' ? '✓' : '1.' }} Pembayaran</strong
          >
          <span>{{
            data.paymentStatus === 'PAID'
              ? 'Diterima'
              : data.paymentStatus === 'EXPIRED'
                ? 'Kedaluwarsa'
                : verifying
                  ? 'Diperiksa'
                  : 'Menunggu pembayaran'
          }}</span>
        </li>
        <li :class="{ ok: data.fulfillmentStatus === 'SUCCESS' }">
          <strong
            >{{
              data.fulfillmentStatus === 'SUCCESS' ? '✓' : '2.'
            }}
            Pengiriman</strong
          >
          <span>{{
            data.paymentStatus === 'PAID' &&
            data.fulfillmentStatus === 'WAITING_PAYMENT'
              ? 'Ditahan untuk pemeriksaan'
              : delivery[data.fulfillmentStatus]
          }}</span>
        </li>
      </ol>
      <dl>
        <div>
          <dt>Produk</dt>
          <dd>{{ data.product }}</dd>
        </div>
        <div>
          <dt>Tujuan</dt>
          <dd>{{ data.destinationMasked }}</dd>
        </div>
        <div v-if="data.discount">
          <dt>Potongan · {{ data.promoCode }}</dt>
          <dd>− {{ rp(data.discount) }}</dd>
        </div>
        <div class="total">
          <dt>Total</dt>
          <dd>{{ rp(data.total) }}</dd>
        </div>
        <div>
          <dt>Dibuat</dt>
          <dd>{{ wib(data.createdAt) }}</dd>
        </div>
        <div v-if="data.paymentStatus === 'PENDING'">
          <dt>Batas pembayaran</dt>
          <dd>{{ wib(data.expiresAt) }}</dd>
        </div>
        <div v-if="data.completedAt">
          <dt>Selesai</dt>
          <dd>{{ wib(data.completedAt) }}</dd>
        </div>
        <div v-if="data.reference">
          <dt>Referensi toko</dt>
          <dd>
            {{ data.reference }}
            <UButton variant="link" @click="duplicate(data.reference)"
              >Salin referensi</UButton
            >
          </dd>
        </div>
      </dl>
      <p
        v-if="
          data.fulfillmentStatus === 'FAILED' &&
          !data.refunds.some((r) => r.primary)
        "
      >
        Hubungi bantuan untuk proses pengembalian dana. Siapkan nomor invoice.
      </p>
      <p
        v-for="(amount, index) in data.additionalPayments"
        :key="index"
        class="notice"
      >
        Pembayaran tambahan {{ rp(amount) }} sedang diperiksa.
      </p>
      <p v-for="(r, i) in data.refunds" :key="'r' + i" class="notice">
        Pengembalian {{ r.primary ? 'pembayaran utama' : 'dana tambahan' }}
        {{ rp(r.amount) }} ·
        {{
          r.status === 'REQUESTED'
            ? 'Diajukan'
            : r.status === 'IN_PROGRESS'
              ? 'Sedang diproses'
              : 'Dana dikembalikan'
        }}
        · {{ wib(r.confirmed || r.requested) }} · {{ r.reference }}
      </p>
      <UButton
        v-if="
          data.fulfillmentStatus === 'SUCCESS' &&
          data.paymentStatus === 'PAID' &&
          !data.refunds.some((r) => r.primary) &&
          data.caseStatus !== 'OPEN'
        "
        block
        :loading="repeating"
        @click="repeat"
        >Beli lagi</UButton
      >
      <p v-if="repeatUnavailable" role="status">
        Pilihan ini tidak tersedia untuk pembelian ulang.
        <NuxtLink to="/#produk">Pilih produk lain</NuxtLink>
      </p>
      <p>Terakhir diperbarui {{ wib(data.updatedAt) }}</p>
      <p v-if="message" role="status">{{ message }}</p>
      <template v-if="canPay">
        <div class="pair countdown">
          Sisa waktu <strong>{{ countdown }}</strong>
        </div>
        <UButton block :loading="paying" @click="checkout"
          >{{
            data.actions.includes('PAY')
              ? 'Lanjut ke DOKU'
              : 'Lanjutkan pembayaran'
          }}
          · {{ rp(data.total) }}</UButton
        >
      </template>
      <NuxtLink
        v-if="data.actions.includes('NEW_ORDER')"
        :to="'/produk/' + data.slug"
        >Buat pesanan baru</NuxtLink
      >
      <NuxtLink :to="{ path: '/bantuan', query: { invoice: data.invoice } }"
        >Hubungi bantuan</NuxtLink
      >
    </template>
    <USkeleton v-else-if="!error" class="h-64" aria-label="Memuat invoice" />
    <p v-if="error" role="alert">Belum diperbarui. Periksa koneksi Anda.</p>
    <UButton
      v-if="error || data?.actions.includes('REFRESH')"
      variant="outline"
      :loading="busy"
      @click="load"
      >Perbarui status</UButton
    >
    <NuxtLink to="/">Kembali ke beranda</NuxtLink>
  </section>
</template>
<style scoped>
.steps {
  display: grid;
  gap: 8px;
  padding: 16px;
  background: #181b1b;
  border-left: 3px solid #bf00ff;
  border-radius: 12px;
}
.steps li {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: space-between;
}
</style>
