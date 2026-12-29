<script setup lang="ts">
const route = useRoute()
const metrics: Record<string, string> = {
  receipts: 'Penerimaan bruto',
  sales: 'Produk terkirim',
  cost: 'Modal aktual',
  fees: 'Biaya aktual · settlement',
  estimated: 'Biaya estimasi · belum settlement',
  refunds: 'Dana dikembalikan',
  contribution: 'Kontribusi produk terkirim',
  cases: 'Kasus dibuka dan belum selesai',
}
const form = reactive({ from: '', to: '', category: '' })
watch(
  () => route.query,
  (q) => {
    form.from = String(q.from || wibDay())
    form.to = String(q.to || form.from)
    form.category = String(q.category || '')
  },
  { immediate: true },
)
const active = computed(() => String(route.query.metric || ''))
interface Entry {
  invoice: string | null
  sku: string | null
  value: string | null
  at: string
  reference: string
  estimated: boolean
}
interface Summary {
  totals: Record<string, string | null>
  estimated: boolean
  at: string
}
const { data, error, busy, load } = useList<Summary>(
  () => 'reports' + queryString(route.query),
)
const { api } = useAdmin()
const rows = ref<Entry[]>([]),
  problem = ref('')
watch(
  () => route.fullPath,
  async (path) => {
    rows.value = []
    problem.value = ''
    if (active.value)
      try {
        const result = await api<Entry[]>(
          'reports/entries' + queryString(route.query),
        )
        if (path === route.fullPath) rows.value = result
      } catch (e) {
        problem.value = (e as Error).message
      }
  },
  { immediate: true },
)
function amount(key: string, value: string | null) {
  return key === 'cases' ? value : rp(value)
}
</script>
<template>
  <div class="heading">
    <h1>Laporan</h1>
    <NuxtLink to="/admin/laporan/pelanggan">Analitik pelanggan</NuxtLink>
    <NuxtLink to="/admin/laporan/deposit">Kebutuhan deposit</NuxtLink>
    <NuxtLink to="/admin/laporan/arsip">Arsip keuangan</NuxtLink>
    <NuxtLink to="/admin/laporan/analitik">Kinerja supplier</NuxtLink>
    <NuxtLink to="/admin/laporan/analitik?group=sku"
      >Kontribusi per SKU</NuxtLink
    >
    <NuxtLink to="/admin/laporan/kampanye">Analitik kampanye</NuxtLink>
    <NuxtLink to="/admin/laporan/selisih">Rekonsiliasi</NuxtLink
    ><NuxtLink to="/admin/audit">Jejak tindakan</NuxtLink>
  </div>
  <form
    class="panel"
    @submit.prevent="navigateTo('/admin/laporan' + queryString(form))"
  >
    <div class="pair">
      <label
        >Dari (WIB)<UInput v-model="form.from" type="date" required /></label
      ><label
        >Sampai (WIB)<UInput v-model="form.to" type="date" required /></label
      ><label
        >Kategori<UInput
          v-model.trim="form.category"
          placeholder="Semua kategori"
      /></label>
    </div>
    <UButton type="submit">Tampilkan laporan</UButton>
  </form>
  <p v-if="error" role="alert">
    {{ error }} <UButton @click="load">Muat ulang</UButton>
  </p>
  <p v-else-if="busy">Menghitung…</p>
  <div v-else-if="data" class="split">
    <section class="panel">
      <h2>Ringkasan IDR</h2>
      <p>Dihitung {{ wib(data.at) }}</p>
      <dl>
        <div v-for="(value, key) in data.totals" :key="key">
          <dt>
            {{ metrics[key] }}
            {{ key === 'contribution' && data.estimated ? '· Estimasi' : '' }}
          </dt>
          <dd>
            <NuxtLink
              :to="{
                path: '/admin/laporan',
                query: { ...route.query, metric: key },
              }"
              >{{ amount(key, value) }}</NuxtLink
            >
          </dd>
        </div>
      </dl>
      <p>
        Penerimaan mengikuti waktu pembayaran, penjualan dan kontribusi
        mengikuti pengiriman sukses, refund mengikuti konfirmasi. Biaya aktual
        mengikuti tanggal settlement.
      </p>
    </section>
    <section v-if="active" class="panel">
      <h2>{{ metrics[active] }}</h2>
      <p v-if="problem" role="alert">{{ problem }}</p>
      <p v-else-if="!rows.length">Belum ada rincian.</p>
      <article v-for="(row, i) in rows" :key="i" class="record">
        <div class="pair">
          <NuxtLink
            :to="
              active === 'cases'
                ? '/admin/kasus?id=' + row.reference
                : row.invoice
                  ? '/admin/pesanan/' + row.invoice
                  : '/admin/laporan/selisih'
            "
            >{{ row.invoice || 'Tanpa invoice' }}</NuxtLink><strong>{{
            amount(active, row.value)
          }}</strong>
        </div>
        <p>
          {{ wib(row.at) }} · {{ row.sku }}
          {{ active === 'cases' ? '' : row.reference }}
          {{ row.estimated ? '· Estimasi' : '' }}
        </p>
      </article>
    </section>
  </div>
</template>
