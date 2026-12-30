<script setup lang="ts">
type Overview = {
  at: string
  simulation: boolean
  providers: {
    provider: string
    status: string
    catalogAt: string | null
    catalogValid: boolean
    observed: string | null
    valid: boolean
    effective: string | null
    low: boolean
    stats?: {
      success: number
      failed: number
      pending: number
      avgMs: number | null
      p95Ms: number | null
      causes: Record<string, number>
    }
  }[]
  offers: {
    provider: string
    code: string
    nominal: number
    region: string
    bonus: number
    mapping: string
    cost: string
    contribution: string | null
    spike: boolean
    reasons: string[]
    history: { at: string; cost: string }[]
  }[]
  recommended: string | null
  selected: string
  total: string
  fee: string
  minimum: string
}
const { api } = useAdmin(10000)
const data = ref<Overview>()
const error = ref('')
const busy = ref(false)
const nameOf = (provider: string) =>
  provider === 'nusademo' ? 'Nusa Demo' : 'DigiFlazz'
const duration = (ms: number | null) =>
  ms === null ? '—' : Math.round(ms).toLocaleString('id-ID') + ' ms'
async function load() {
  if (busy.value) return
  busy.value = true
  try {
    data.value = await api<Overview>('reports/supplier-overview')
    error.value = ''
  } catch (e) {
    if ([401, 403].includes((e as { status?: number }).status ?? 0))
      data.value = undefined
    error.value = (e as Error).message
  } finally {
    busy.value = false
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
  <NuxtLink to="/admin/produk">Kembali ke produk</NuxtLink>
  <div class="heading">
    <h1>Pantau supplier {{ data?.simulation ? '· Simulasi' : '' }}</h1>
    <UButton :loading="busy" @click="load">Muat ulang</UButton>
  </div>
  <p v-if="error" role="alert">
    {{
      data ? 'Data usang. Menampilkan hasil terakhir.' : 'Data tidak tersedia.'
    }}
    {{ error }}
  </p>
  <template v-if="data">
    <p>{{ wib(data.at) }} · Diperbarui setiap 30 detik</p>
    <h2>Kesehatan supplier</h2>
    <p>
      Pengiriman dalam 24 jam terakhir. Tingkat keberhasilan dihitung dari hasil
      final. Tiga kegagalan supplier terkonfirmasi dalam maksimal lima hasil
      terakhir menandakan gangguan. Status normal memerlukan lima sukses.
      Kesalahan input dan kegagalan yang belum ditinjau tidak dihitung untuk
      status.
    </p>
    <div class="suppliers">
      <article v-for="p in data.providers" :key="p.provider" class="record">
        <div class="pair">
          <h3>{{ nameOf(p.provider) }}</h3>
          <strong :class="{ hold: p.status !== 'Normal' }">{{
            p.status
          }}</strong>
        </div>
        <template v-if="p.stats">
          <p v-if="p.stats.success + p.stats.failed">
            <strong
              >{{
                (
                  (100 * p.stats.success) /
                  (p.stats.success + p.stats.failed)
                ).toLocaleString('id-ID', { maximumFractionDigits: 1 })
              }}% berhasil</strong
            >
          </p>
          <p>
            {{ p.stats.success }} sukses · {{ p.stats.failed }} gagal ·
            {{ p.stats.pending }} menunggu
          </p>
          <p>
            Gangguan terkonfirmasi {{ p.stats.causes.SUPPLIER_FAILED || 0 }} ·
            Kesalahan input {{ p.stats.causes.INPUT_ERROR || 0 }}
          </p>
          <p>
            Rata-rata {{ duration(p.stats.avgMs) }} · P95
            {{ duration(p.stats.p95Ms) }}
          </p>
        </template>
        <p v-else>Belum ada pengiriman.</p>
        <p>
          Saldo efektif <strong>{{ rp(p.effective) }}</strong>
          {{
            !p.valid
              ? '· Belum terverifikasi atau usang'
              : p.low
                ? '· Menipis'
                : ''
          }}
        </p>
        <p>Cek saldo {{ wib(p.observed) }}</p>
        <p>
          Katalog {{ wib(p.catalogAt) }} {{ p.catalogValid ? '' : '· Usang' }}
        </p>
      </article>
    </div>
    <NuxtLink to="/admin/laporan/analitik">Lihat kinerja per SKU</NuxtLink>
    <template v-if="data.offers.length">
      <h2>Perbandingan GAME170</h2>
      <p>
        Harga jual saat ini {{ rp(data.total) }} · Biaya kanal
        {{ rp(data.fee) }} · Margin minimum {{ rp(data.minimum) }}
      </p>
      <p>
        Estimasi kontribusi memakai harga jual yang sama sebelum promo dan
        komisi. Memilih supplier secara manual bisa mengubah harga jual.
      </p>
      <p v-if="error">Rekomendasi ditunda sampai data diperbarui.</p>
      <p v-else>
        <strong>{{
          data.recommended
            ? 'Modal terendah yang memenuhi syarat · ' +
              nameOf(data.recommended)
            : 'Belum ada rekomendasi harga'
        }}</strong>
      </p>
      <div class="suppliers">
        <article class="record" v-for="o in data.offers" :key="o.provider">
          <h3>
            {{ nameOf(o.provider) }}
            {{ o.provider === data.selected ? '· Terpilih' : '' }}
          </h3>
          <p>
            {{ o.code }} · {{ o.nominal }} koin · Bonus {{ o.bonus }} ·
            {{ o.region }} · {{ o.mapping }}
          </p>
          <p>
            Modal {{ rp(o.cost) }} · Kontribusi
            <strong>{{ rp(o.contribution) }}</strong>
          </p>
          <p v-if="o.spike" class="hold">Modal naik setidaknya 10%</p>
          <p v-for="reason in o.reasons" :key="reason" class="hold">
            {{ reason }}
          </p>
          <details>
            <summary>Riwayat modal</summary>
            <p v-if="!o.history.length">Sinkronkan katalog terlebih dahulu.</p>
            <p v-for="h in o.history" :key="h.at">
              {{ wib(h.at) }} · {{ rp(h.cost) }}
            </p>
          </details>
        </article>
      </div>
    </template>
    <p v-else>
      Perbandingan GAME170 tersedia setelah sinkronisasi dalam simulasi lokal
      penuh.
    </p>
  </template>
</template>
<style scoped>
.suppliers {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 22rem), 1fr));
  gap: 1rem;
}
h2 {
  margin-top: 1.5rem;
}
summary {
  cursor: pointer;
}
</style>
