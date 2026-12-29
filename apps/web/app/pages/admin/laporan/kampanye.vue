<script setup lang="ts">
type Row = {
  code: string
  label?: string
  visits: number
  selected: number
  invoices: number
  paid: number
  expired: number
  delivered: number
  discount: string
  sales: string
  contribution: string | null
  estimated: boolean
}
const { api } = useAdmin()
const route = useRoute()
const form = reactive({ from: wibDay(), to: wibDay() })
watch(
  () => route.query,
  (q) => {
    form.from = String(q.from || wibDay())
    form.to = String(q.to || form.from)
  },
  { immediate: true },
)
const { data, busy, error, load } = useList<Row[]>(
  () => 'reports/campaigns' + queryString(route.query),
)
const code = ref(''),
  saving = ref(false),
  problem = ref('')
const origin =
  useRuntimeConfig().public.siteUrl ||
  (import.meta.client ? location.origin : '')
async function register() {
  if (saving.value) return
  saving.value = true
  problem.value = ''
  try {
    await api('store/campaigns', { code: code.value })
    code.value = ''
    await load()
  } catch (e) {
    problem.value = (e as Error).message
  } finally {
    saving.value = false
  }
}
function conversion(r: Row) {
  const final = r.paid + r.expired
  return final
    ? (r.paid / final).toLocaleString('id-ID', {
        style: 'percent',
        maximumFractionDigits: 1,
      })
    : '—'
}
</script>
<template>
  <div class="heading">
    <h1>Analitik kampanye</h1>
    <NuxtLink to="/admin/laporan">Kembali ke laporan</NuxtLink>
  </div>
  <section class="panel stack">
    <form class="pair" @submit.prevent="register">
      <label
        >Kode kampanye publik<UInput
          v-model.trim="code"
          required
          pattern="[a-z][a-z0-9\x2d]{2,39}"
          maxlength="40"
          placeholder="libur-sekolah"
      /></label>
      <UButton type="submit" :loading="saving">Daftarkan kampanye</UButton>
    </form>
    <small
      >Gunakan 3–40 huruf kecil, angka atau tanda hubung, diawali huruf. Hindari
      data pribadi dan kode voucher. Kunjungan mengikuti kampanye terdaftar
      terakhir selama 30 menit per tab.</small
    >
    <p v-if="problem" role="alert">{{ problem }}</p>
    <form
      class="pair"
      @submit.prevent="
        navigateTo('/admin/laporan/kampanye' + queryString(form))
      "
    >
      <label
        >Dari (WIB)<UInput type="date" v-model="form.from" required
      /></label>
      <label
        >Sampai (WIB)<UInput type="date" v-model="form.to" required
      /></label>
      <UButton type="submit">Tampilkan kampanye</UButton>
    </form>
    <p>
      Kunjungan dan invoice mengikuti tanggal dibuat. Konversi dihitung dari
      invoice dibayar dan kedaluwarsa. Penjualan, potongan dan kontribusi hanya
      mencakup pengiriman sukses. Biaya dapat berubah setelah rekonsiliasi.
    </p>
  </section>
  <p v-if="error" role="alert">
    {{ error }} <UButton @click="load">Muat ulang</UButton>
  </p>
  <p v-else-if="busy" role="status">Menghitung…</p>
  <div v-else class="split">
    <section
      class="panel stack"
      v-for="row in data"
      :key="row.code || row.label"
    >
      <h2>{{ row.code || row.label }}</h2>
      <label v-if="row.code"
        >Tautan kampanye<input
          readonly
          :value="origin + '/?utm_campaign=' + row.code"
          @focus="($event.target as HTMLInputElement).select()"
      /></label>
      <dl>
        <div v-if="row.code">
          <dt>Kunjungan</dt>
          <dd>{{ row.visits }}</dd>
        </div>
        <div v-if="row.code">
          <dt>Memilih nominal</dt>
          <dd>{{ row.selected }}</dd>
        </div>
        <div>
          <dt>Invoice dibuat</dt>
          <dd>{{ row.invoices }}</dd>
        </div>
        <div>
          <dt>Dibayar / kedaluwarsa</dt>
          <dd>{{ row.paid }} / {{ row.expired }}</dd>
        </div>
        <div>
          <dt>Konversi pembayaran</dt>
          <dd>{{ conversion(row) }}</dd>
        </div>
        <div>
          <dt>Terkirim</dt>
          <dd>{{ row.delivered }}</dd>
        </div>
        <div>
          <dt>Potongan</dt>
          <dd>{{ rp(row.discount) }}</dd>
        </div>
        <div>
          <dt>Penjualan</dt>
          <dd>{{ rp(row.sales) }}</dd>
        </div>
        <div>
          <dt>Kontribusi {{ row.estimated ? '· Estimasi' : '' }}</dt>
          <dd>{{ rp(row.contribution) }}</dd>
        </div>
      </dl>
    </section>
  </div>
</template>
