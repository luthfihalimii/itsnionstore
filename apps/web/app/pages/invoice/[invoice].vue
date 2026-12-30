<script setup lang="ts">
import type { Ticket } from '@topup/shared'
definePageMeta({ key: (route) => route.path })
const { get, pay } = useStore()
const offline = useState('offline', () => false)
const { customer, post } = useCustomer()
const consent = ref(false),
  claiming = ref(false)
async function claim() {
  if (!consent.value || claiming.value) return
  claiming.value = true
  try {
    await post(path + '/claim', {
      consent: true,
      accountId: customer.value?.id,
    })
    if (busy.value) reloadAfterRead = true
    else await load()
  } catch (e) {
    message.value = (e as Error).message
  } finally {
    claiming.value = false
  }
}
const route = useRoute()
const path = 'orders/' + encodeURIComponent(String(route.params.invoice))
const pdf =
  useRuntimeConfig().public.api.replace(/admin\/?$/, '') + path + '/pdf'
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
  reloadAfterRead = false,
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
    !offline.value &&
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
  PARTIAL: 'Terkirim sebagian',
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
    if (reloadAfterRead) {
      reloadAfterRead = false
      await load()
    } else schedule()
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
  } catch (e) {
    message.value =
      (e as { data?: { code?: string } }).data?.code === 'BILL_CHANGED'
        ? 'Tagihan berubah. Jangan bayar. Cek ulang setelah invoice kedaluwarsa.'
        : 'Status pembayaran belum diperbarui. Periksa invoice sebelum melanjutkan.'
  } finally {
    paying.value = false
    await load()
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
        v-if="
          data.actions.includes('REVEAL_TOKEN') ||
          data.actions.includes('REVEAL_VOUCHER')
        "
        :key="data.invoice"
        :voucher="data.actions.includes('REVEAL_VOUCHER')"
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
            >{{ data.fulfillmentStatus === 'SUCCESS' ? '✓' : '2.' }}
            {{ data.bill ? 'Pelunasan' : 'Pengiriman' }}</strong
          >
          <span>{{
            data.paymentStatus === 'PAID' &&
            data.fulfillmentStatus === 'WAITING_PAYMENT'
              ? 'Ditahan untuk pemeriksaan'
              : data.bill &&
                  ['PROCESSING', 'QUEUED'].includes(data.fulfillmentStatus)
                ? 'Sedang diperiksa'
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
        <BillDetails
          v-if="data.bill"
          :bill="data.bill"
          :category="data.category"
        />
        <div v-if="data.bill?.receipt">
          <dt>Bukti pelunasan</dt>
          <dd class="break-all">{{ data.bill.receipt }}</dd>
        </div>
        <div v-if="data.discount">
          <dt>
            Potongan ·
            {{ data.benefit ? benefitNames[data.benefit] : data.promoCode }}
          </dt>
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
        <div
          v-if="
            data.rewardDays && (data.points !== '0' || data.cashback !== '0')
          "
        >
          <dt>Manfaat jika sukses</dt>
          <dd>
            {{ data.points }} poin · {{ rp(data.cashback ?? '0') }} cashback
            kredit diskon · berlaku {{ data.rewardDays }} hari
          </dd>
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
      <BundleLines v-if="data.lines?.length" :lines="data.lines" />
      <p
        v-if="
          ['FAILED', 'PARTIAL'].includes(data.fulfillmentStatus) &&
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
      <RepeatPurchase
        v-if="
          !data.lines?.length &&
          !isVoucher(data.category) &&
          !data.bill &&
          data.fulfillmentStatus === 'SUCCESS' &&
          data.paymentStatus === 'PAID' &&
          !data.refunds.some((r) => r.primary) &&
          data.caseStatus !== 'OPEN'
        "
        :ticket="data"
      />
      <p v-if="data.claimed" role="status">Tersimpan di akun Anda.</p>
      <div v-else-if="customer?.id" class="stack">
        <p>
          Setelah diklaim, invoice ini hanya bisa dibuka dari akun
          {{ customer.email }}.
        </p>
        <label
          ><input type="checkbox" v-model="consent" /> Simpan hanya invoice ini
          ke akun saya</label
        >
        <UButton :disabled="!consent" :loading="claiming" @click="claim"
          >Klaim invoice</UButton
        >
      </div>
      <NuxtLink
        v-else-if="customer && data.paymentStatus === 'PAID'"
        to="/akun?daftar=1"
        >Daftar setelah pembelian</NuxtLink
      >
      <p>Terakhir diperbarui {{ wib(data.updatedAt) }}</p>
      <a :href="pdf" download>Unduh invoice PDF</a>
      <p v-if="message" role="status">{{ message }}</p>
      <template v-if="canPay">
        <div class="pair countdown">
          Sisa waktu <strong>{{ countdown }}</strong>
        </div>
        <p v-if="data.actions.includes('PAY') && !data.gateway" role="status">
          Kanal pembayaran belum tersedia. Periksa kembali sebelum waktu habis.
        </p>
        <UButton v-else block :loading="paying" @click="checkout"
          >{{
            data.actions.includes('PAY')
              ? data.gateway === 'mayar'
                ? 'Lanjut ke Mayar'
                : 'Lanjut ke DOKU'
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
