<script setup lang="ts">
import type { Balance } from '@topup/shared'
const { api } = useAdmin()
interface Overview {
  chart: { day: string; total: string; count: number }[]
  at: string
  day: string
  balance: Balance
  available: number | null
  mapped: number
  cases: string
  pending: number
  aged: number
  refunds: number
  contribution: string | null
  estimated: boolean
  queue: {
    id: string
    reason: string
    assignee: string | null
    opened: string
    order: {
      invoice: string
      product: string
      total: string
      paymentStatus: string
      fulfillmentStatus: string
    } | null
  }[]
}
const overview = ref<Overview>()
const peak = computed(() =>
  Math.max(1, ...(overview.value?.chart.map((d) => Number(d.total)) ?? [])),
)
const info = computed(() => overview.value?.balance)
const error = ref('')
const catalog = ref<{ available: number; mapped: number; at: string }>()
const performance = ref<{ at: string; count: number; success: number }>()
const stale = ref(false)
const loading = ref(false)
async function load() {
  if (loading.value) return
  loading.value = true
  try {
    const current = await api<Overview>('overview')
    overview.value = current
    if (current.available !== null)
      catalog.value = {
        available: current.available,
        mapped: current.mapped,
        at: current.at,
      }
    try {
      const result = await api<{
        at: string
        rows: { success: number; count: number }[]
      }>('reports/suppliers?group=provider&from=' + current.day)
      performance.value = {
        at: result.at,
        count: result.rows.reduce((n, r) => n + r.count, 0),
        success: result.rows.reduce((n, r) => n + r.success, 0),
      }
      stale.value = false
    } catch {
      stale.value = true
    }
    error.value = ''
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    loading.value = false
  }
}
let timer: ReturnType<typeof setInterval>
onMounted(() => {
  load()
  timer = setInterval(load, 30000)
})
onUnmounted(() => clearInterval(timer))
</script>
<template>
  <div class="heading">
    <h1>Operasional toko {{ info?.fixture ? '· Simulasi' : '' }}</h1>
    <UButton to="/admin/produk">Kelola produk</UButton>
  </div>
  <p v-if="error" role="alert">
    {{ error }} Data usang. Nilai terakhir tetap ditampilkan.
  </p>
  <USkeleton
    v-if="!overview && !error"
    class="h-52"
    aria-label="Memuat dashboard"
  /><template v-if="overview">
    <p>Diperbarui {{ wib(overview.at) }}</p>
    <dl class="metrics">
      <div>
        <dt><NuxtLink to="/admin/produk">SKU tersedia</NuxtLink></dt>
        <dd>
          {{ catalog ? catalog.available + ' / ' + catalog.mapped : '—' }}
        </dd>
        <small v-if="overview.available === null || error"
          >Data usang · {{ wib(catalog?.at ?? null) }}</small
        >
      </div>
      <div>
        <dt>
          <NuxtLink
            :to="'/admin/laporan/analitik?group=provider&from=' + overview.day"
            >Sukses dari pengiriman hari ini</NuxtLink
          >
        </dt>
        <dd>
          {{
            performance?.count
              ? ((performance.success * 100) / performance.count).toFixed(1) +
                '%'
              : '—'
          }}
        </dd>
        <small v-if="stale || error" role="status"
          >Data usang · {{ wib(performance?.at ?? null) }}</small
        >
        <small v-else-if="performance"
          >{{ performance.success }} dari
          {{ performance.count }} pengiriman</small
        >
      </div>
      <div>
        <dt>
          <NuxtLink :to="'/admin/laporan?metric=cases&from=' + overview.day"
            >Kasus hari ini yang masih terbuka</NuxtLink
          >
        </dt>
        <dd>{{ overview.cases }}</dd>
      </div>
      <div>
        <dt>
          <NuxtLink to="/admin/kasus">Umur kasus terbuka terlama</NuxtLink>
        </dt>
        <dd>
          {{
            overview.queue[0]
              ? Math.max(
                  0,
                  Math.floor(
                    (Date.parse(overview.at) -
                      Date.parse(overview.queue[0].opened)) /
                      60000,
                  ),
                ) + ' menit'
              : '—'
          }}
        </dd>
      </div>
      <div>
        <dt>
          <NuxtLink to="/admin/pesanan?filter=pending"
            >Dibayar, belum ada hasil</NuxtLink
          >
        </dt>
        <dd>{{ overview.pending }}</dd>
      </div>
      <div>
        <dt>
          <NuxtLink to="/admin/kasus?state=aged"
            >Kasus lebih dari 15 menit</NuxtLink
          >
        </dt>
        <dd>{{ overview.aged }}</dd>
      </div>
      <div>
        <dt><NuxtLink to="/admin/refund">Refund terbuka</NuxtLink></dt>
        <dd>{{ overview.refunds }}</dd>
      </div>
      <div>
        <dt>
          <NuxtLink
            :to="
              '/admin/laporan?metric=contribution&from=' +
              overview.day +
              '&to=' +
              overview.day
            "
            >Kontribusi hari ini
            {{ overview.estimated ? '· Estimasi' : '' }}</NuxtLink
          >
        </dt>
        <dd>{{ rp(overview.contribution) }}</dd>
      </div>
    </dl>
    <section class="panel">
      <h2>Penjualan berhasil · 7 hari</h2>
      <p>Berdasarkan tanggal pengiriman selesai dalam WIB.</p>
      <ol class="sales">
        <li v-for="d in overview.chart" :key="d.day">
          <span>{{ d.day.slice(8) }}/{{ d.day.slice(5, 7) }}</span>
          <div>
            <div :style="{ width: (100 * Number(d.total)) / peak + '%' }"></div>
          </div>
          <strong>{{ rp(d.total) }} · {{ d.count }} pesanan</strong>
        </li>
      </ol>
    </section>
    <section class="panel">
      <h2>Kasus terlama</h2>
      <p class="empty" v-if="!overview.queue.length">
        Tidak ada kasus terbuka.
      </p>
      <article v-for="c in overview.queue" :key="c.id" class="record">
        <NuxtLink :to="'/admin/kasus?id=' + c.id"
          >{{ labels[c.reason] || c.reason }} ·
          {{ c.order?.invoice || 'Tanpa invoice' }}</NuxtLink
        >
        <div v-if="c.order" class="pair">
          <strong>{{ c.order.product }} · {{ rp(c.order.total) }}</strong
          ><span
            >{{ labels[c.order.paymentStatus] }} ·
            {{ labels[c.order.fulfillmentStatus] }}</span
          >
        </div>
        <p>
          {{
            Math.max(
              0,
              Math.floor(
                (Date.parse(overview.at) - Date.parse(c.opened)) / 60000,
              ),
            )
          }}
          menit · {{ c.assignee || 'Belum ditugaskan' }} · {{ wib(c.opened) }}
        </p>
      </article>
    </section>
  </template>
  <section v-if="info" class="panel split">
    <div>
      <h2>Saldo efektif</h2>
      <p>DigiFlazz {{ info.enabled ? '' : '· Nonaktif' }}</p>
      <NuxtLink v-if="info.secondary" to="/admin/produk"
        >Lihat kedua deposit dan kelola supplier</NuxtLink
      >
      <NuxtLink class="amount" to="/admin/pesanan?filter=reserved">{{
        rp(info.effective)
      }}</NuxtLink>
      <p>Terakhir diperiksa {{ wib(info.observed) }}</p>
      <p v-if="!info.valid" role="alert">
        ⚠ Saldo belum terverifikasi atau sudah usang. Penjualan ditahan.
      </p>
      <p v-else-if="info.low" role="alert">
        ⚠ Saldo mencapai ambang peringatan.
      </p>
      <UButton variant="link" @click="load">Perbarui tampilan</UButton>
    </div>
    <dl>
      <div>
        <dt>Saldo supplier</dt>
        <dd>{{ rp(info.balance) }}</dd>
      </div>
      <div>
        <dt>Cadangan pesanan</dt>
        <dd>{{ rp(info.reserved) }}</dd>
      </div>
      <div>
        <dt>Debit belum tercatat</dt>
        <dd>{{ rp(info.debit) }}</dd>
      </div>
      <div>
        <dt>Cadangan toko</dt>
        <dd>{{ rp(info.buffer) }}</dd>
      </div>
      <div>
        <dt>Ambang peringatan</dt>
        <dd>{{ rp(info.warning) }}</dd>
      </div>
    </dl>
  </section>
</template>
<style scoped>
.sales li {
  display: grid;
  grid-template-columns: 48px 1fr minmax(120px, auto);
  align-items: center;
  gap: 10px;
  margin-top: 14px;
  font-size: 13px;
}
.sales li > div {
  height: 12px;
  background: var(--ui-bg-elevated);
  border-radius: 6px;
}
.sales li > div > div {
  height: 100%;
  background: linear-gradient(90deg, #9235dd, #df66ff);
  border-radius: 6px;
}
@media (max-width: 540px) {
  .sales li {
    grid-template-columns: 48px auto;
  }
  .sales li > div {
    grid-area: 2/1/3/-1;
  }
}
</style>
