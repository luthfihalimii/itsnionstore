<script setup lang="ts">
import type { Ticket } from '@topup/shared'
const { get } = useStore()
const { customer } = useCustomer()
const guest = ref(false)
const filters = reactive({ from: '', to: '', category: '', status: '' })
const scope = computed(() =>
  customer.value?.id && !guest.value ? 'account' : 'guest',
)
const params = computed(() =>
  new URLSearchParams({ ...filters, scope: scope.value }).toString(),
)
type Row = Pick<
  Ticket,
  | 'invoice'
  | 'slug'
  | 'product'
  | 'createdAt'
  | 'destinationMasked'
  | 'total'
  | 'paymentStatus'
  | 'fulfillmentStatus'
> & { refundStartedAt: string | null; canRepeat: boolean }
const page = ref(1)
watch(params, () => {
  page.value = 1
})
const { data, status, refresh } = await useLazyAsyncData(
  'history',
  () =>
    get<{ items: Row[]; more: boolean }>(
      'orders/history?page=' + page.value + '&' + params.value,
    ),
  { watch: [page, params] },
)
onUnmounted(() => clearNuxtData('history'))
function label(o: Row) {
  if (o.fulfillmentStatus === 'PARTIAL') return 'Terkirim sebagian'
  if (o.refundStartedAt) return 'Cek pengembalian dana'
  if (o.paymentStatus === 'EXPIRED') return 'Kedaluwarsa'
  if (o.paymentStatus === 'PENDING') return 'Menunggu pembayaran'
  return o.fulfillmentStatus === 'SUCCESS'
    ? 'Berhasil'
    : o.fulfillmentStatus === 'FAILED'
      ? 'Gagal'
      : 'Diproses'
}
</script>
<template>
  <section class="narrow stack">
    <h1>Riwayat transaksi</h1>
    <div class="pair" v-if="customer?.id">
      <UButton :variant="guest ? 'outline' : 'solid'" @click="guest = false"
        >Pesanan akun</UButton
      >
      <UButton :variant="guest ? 'solid' : 'outline'" @click="guest = true"
        >Pesanan tamu</UButton
      >
    </div>
    <p v-if="scope === 'guest'">
      Pesanan tamu yang bisa dibuka di browser ini. Buka invoice untuk
      mengklaimnya setelah masuk.
    </p>
    <div class="panel stack">
      <div class="pair">
        <label>Dari (WIB)<UInput type="date" v-model="filters.from" /></label>
        <label>Sampai (WIB)<UInput type="date" v-model="filters.to" /></label>
      </div>
      <div class="pair">
        <label
          >Kategori<select v-model="filters.category">
            <option value="">Semua kategori</option>
            <option
              v-for="c in [
                'Game',
                'Pulsa',
                'Paket data',
                'Token PLN',
                'E-wallet',
                ...voucherCategories,
                ...billCategories,
                'Bundel',
              ]"
              :key="c"
            >
              {{ c }}
            </option>
          </select></label
        >
        <label
          >Status<select v-model="filters.status">
            <option value="">Semua status</option>
            <option
              v-for="(name, key) in {
                PENDING: 'Belum dibayar',
                PAID: 'Dibayar',
                EXPIRED: 'Kedaluwarsa',
                QUEUED: 'Antrean',
                PROCESSING: 'Diproses',
                SUCCESS: 'Berhasil',
                FAILED: 'Gagal',
                PARTIAL: 'Terkirim sebagian',
                REFUND: 'Pengembalian dana',
              }"
              :key="key"
              :value="key"
            >
              {{ name }}
            </option>
          </select></label
        >
      </div>
    </div>
    <USkeleton v-if="status === 'pending'" class="h-44" />
    <UButton v-else-if="status === 'error'" @click="refresh()"
      >Muat ulang riwayat</UButton
    >
    <template v-else-if="data">
      <p v-if="!data.items.length" class="empty">
        {{
          Object.values(filters).some(Boolean)
            ? 'Tidak ada pesanan yang cocok.'
            : scope === 'account'
              ? 'Belum ada pesanan di akun ini.'
              : 'Belum ada pesanan di sesi ini.'
        }}
      </p>
      <article v-for="o in data.items" :key="o.invoice" class="panel">
        <div class="pair">
          <strong>{{ o.product }}</strong><strong>{{ rp(o.total) }}</strong>
        </div>
        <p>{{ o.destinationMasked }} · {{ wib(o.createdAt) }}</p>
        <div class="pair">
          <NuxtLink :to="'/invoice/' + o.invoice">{{
            o.invoice
          }}</NuxtLink><span>{{ label(o) }}</span>
        </div>
        <RepeatPurchase v-if="o.canRepeat" :ticket="o" />
      </article>
      <div class="pair" v-if="page > 1 || data.more">
        <UButton :disabled="page === 1" @click="page--">Sebelumnya</UButton
        >{{ page
        }}<UButton :disabled="!data.more" @click="page++">Berikutnya</UButton>
      </div>
    </template>
    <NuxtLink to="/bantuan/pulihkan">Pulihkan akses invoice</NuxtLink>
  </section>
</template>
