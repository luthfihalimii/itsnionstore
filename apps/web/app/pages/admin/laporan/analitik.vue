<script setup lang="ts">
type Supplier = {
  supplier: string
  sku: string | null
  count: number
  success: number
  failed: number
  pending: number
  oldestMs: number
  p95Ms: number | null
  timed: number
  causes: Record<string, number>
}
type Amounts = {
  sales: string
  discount: string
  cost: string | null
  actualFee: string
  estimatedFee: string
  commission: string
  contribution: string | null
  estimated: boolean
}
type Totals = Amounts & { count: number }
type Summary = { key: string; current: Totals; previous: Totals }
type Entry = Amounts & { invoice: string; at: string; sku: string }
type Report = { at: string; latest: string | null } & (
  | { rows: Supplier[] }
  | {
      rows: Summary[]
      previousFrom: string
      previousTo: string
      entries: Entry[]
    }
)
const groups = {
  supplier: 'Kinerja supplier per SKU',
  provider: 'Kinerja per supplier',
  sku: 'Kontribusi per SKU',
  category: 'Kontribusi per kategori',
  channel: 'Kontribusi per kanal',
  campaign: 'Kontribusi per kampanye',
}
const amounts = {
  sales: 'Penjualan bersih',
  discount: 'Potongan',
  cost: 'Modal aktual',
  actualFee: 'Biaya aktual',
  estimatedFee: 'Biaya estimasi',
  commission: 'Komisi',
  contribution: 'Kontribusi',
}
const route = useRoute()
const form = reactive({ from: '', to: '', group: 'supplier' })
watch(
  () => route.query,
  (q) => {
    form.from = String(q.from || wibDay())
    form.to = String(q.to || form.from)
    form.group = String(q.group || 'supplier')
  },
  { immediate: true },
)
const page = '/admin/laporan/analitik'
const group = computed(() => String(route.query.group || 'supplier'))
const { data, busy, error, load } = useList<Report>(
  () =>
    'reports/' +
    (['supplier', 'provider'].includes(group.value)
      ? 'suppliers'
      : 'contribution') +
    queryString(route.query),
)
function duration(ms: number | null) {
  if (ms === null) return '—'
  if (ms < 1000) return ms + ' ms'
  if (ms < 60000) return Math.round(ms / 1000) + ' dtk'
  return Math.floor(ms / 60000) + ' mnt'
}
function percent(count: number, total: number) {
  return (count / total).toLocaleString('id-ID', {
    style: 'percent',
    maximumFractionDigits: 1,
  })
}
</script>
<template>
  <div class="heading">
    <h1>Analitik operasional</h1>
    <NuxtLink to="/admin/laporan">Kembali ke laporan</NuxtLink>
  </div>
  <form
    class="panel pair"
    @submit.prevent="navigateTo(page + queryString(form))"
  >
    <label
      >Laporan<select v-model="form.group">
        <option v-for="(name, key) in groups" :key="key" :value="key">
          {{ name }}
        </option>
      </select></label
    >
    <label>Dari (WIB)<UInput type="date" required v-model="form.from" /></label>
    <label>Sampai (WIB)<UInput type="date" required v-model="form.to" /></label>
    <UButton type="submit">Tampilkan</UButton>
  </form>
  <p v-if="error" role="alert">
    {{ error }} <UButton @click="load">Muat ulang</UButton>
  </p>
  <p v-else-if="busy" role="status">Menghitung…</p>
  <section v-else-if="data" class="panel">
    <div class="pair">
      <h2>{{ groups[group as keyof typeof groups] }}</h2>
      <UButton variant="outline" @click="load">Perbarui data</UButton>
    </div>
    <p>Dihitung {{ wib(data.at) }} · Data terakhir {{ wib(data.latest) }}</p>
    <template v-if="'entries' in data">
      <p>
        Bandingkan dengan {{ data.previousFrom }} sampai
        {{ data.previousTo }} WIB. Urutan berdasarkan penjualan bersih
        tertinggi. Potongan sudah termasuk dalam harga jual. Pilih nilai
        kontribusi untuk menelusuri invoice.
      </p>
      <article class="record" v-for="r in data.rows" :key="r.key">
        <div class="pair">
          <h2>{{ r.key }}</h2>
          <strong v-if="r.current.contribution?.startsWith('-')" class="hold"
            >Kontribusi negatif</strong
          >
          <NuxtLink
            :to="{
              path: page,
              query: {
                ...route.query,
                detail: route.query.detail === r.key ? undefined : r.key,
              },
            }"
            :aria-expanded="route.query.detail === r.key"
            :aria-label="
              'Rincian ' + r.key + ' · ' + rp(r.current.contribution)
            "
          >
            {{ r.current.count ? rp(r.current.contribution) : '—' }} ·
            {{ route.query.detail === r.key ? 'Tutup' : 'Rincian' }}
          </NuxtLink>
        </div>
        <table class="figures" :aria-label="'Perbandingan ' + r.key">
          <thead>
            <tr>
              <th scope="col">Komponen</th>
              <th scope="col">Kini · {{ r.current.count }}</th>
              <th scope="col">Sebelum · {{ r.previous.count }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(label, k) in amounts" :key="k">
              <th scope="row">{{ label }}</th>
              <td v-for="(v, i) in [r.current, r.previous]" :key="i">
                {{ v.count ? rp(v[k]) : '—' }}
                <small v-if="k === 'contribution' && v.estimated"
                  >Sementara</small
                >
              </td>
            </tr>
          </tbody>
        </table>
        <div v-if="route.query.detail === r.key" class="notice">
          <div
            v-for="entry in data.entries"
            :key="entry.invoice + entry.sku"
            class="record"
          >
            <NuxtLink :to="'/admin/pesanan/' + entry.invoice">{{
              entry.invoice
            }}</NuxtLink>
            <p>{{ entry.sku }} · {{ wib(entry.at) }}</p>
            <p>
              Penjualan {{ rp(entry.sales) }} · Potongan
              {{ rp(entry.discount) }} · Modal {{ rp(entry.cost) }} · Biaya
              aktual {{ rp(entry.actualFee) }} · Estimasi
              {{ rp(entry.estimatedFee) }} · Komisi {{ rp(entry.commission) }}
            </p>
            <strong>Kontribusi {{ rp(entry.contribution) }}</strong>
          </div>
        </div>
      </article>
    </template>
    <template v-else>
      <p>
        Periode mengikuti pengiriman awal. Tiap komponen bundel dihitung sekali.
        P95 menunjukkan waktu yang dibutuhkan 95% pengiriman dengan hasil akhir.
        Penyebab mencakup riwayat kasus pada invoice terkait.
      </p>
      <article class="record" v-for="r in data.rows" :key="r.sku ?? r.supplier">
        <div class="pair">
          <h2>
            {{ r.supplier }}<template v-if="r.sku"> · {{ r.sku }}</template>
          </h2>
          <strong>{{ r.count }} pengiriman</strong>
        </div>
        <div class="bar" aria-hidden="true">
          <span :style="{ width: (r.success * 100) / r.count + '%' }"></span
          ><span :style="{ width: (r.failed * 100) / r.count + '%' }"></span>
        </div>
        <div class="pair">
          <strong class="ok"
            >Sukses {{ r.success }} · {{ percent(r.success, r.count) }}</strong
          >
          <span>Gagal {{ r.failed }} · {{ percent(r.failed, r.count) }}</span>
          <span class="hold"
            >Pending {{ r.pending }} · {{ percent(r.pending, r.count) }}</span
          >
        </div>
        <p>
          P95 {{ duration(r.p95Ms) }} ({{ r.timed }} hasil) · Pending terlama
          {{ r.pending ? duration(r.oldestMs) : '—' }}
        </p>
        <p v-for="(count, reason) in r.causes" :key="reason">
          {{ labels[reason] || reason }} · {{ count }}
        </p>
      </article>
    </template>
    <p v-if="!data.rows.length" role="status">
      Belum ada pengiriman pada periode ini.
    </p>
  </section>
</template>
<style scoped>
.figures {
  width: 100%;
  table-layout: fixed;
  font-size: 14px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.figures th:first-child {
  text-align: left;
}
.figures th,
.figures td {
  padding: 6px 2px;
  border-bottom: 1px solid #39383f;
}
small {
  display: block;
}
.bar {
  display: flex;
  height: 8px;
  border-radius: 4px;
  overflow: hidden;
  background: #ffcb70;
  margin: 12px 0;
}
.bar span:first-child {
  background: #46c694;
}
.bar span:last-child {
  background: #e47171;
}
form label:first-child {
  flex-basis: 230px;
}
</style>
