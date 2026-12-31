<script setup lang="ts">
import { publicReport } from '../../shared/status'
import { serviceNames, serviceStates, type ServiceReport } from '@topup/shared'
useHead({ title: 'Status layanan · ItsNionStore' })
const report = ref<ServiceReport>()
const baseURL = useRuntimeConfig().public.api.replace(/admin\/?$/, '')
const busy = ref(false),
  stale = ref(false),
  now = ref(Date.now())
const key = 'public-service-status-v1'
const age = computed(() =>
  Math.max(
    0,
    Math.floor((now.value - Date.parse(report.value?.at ?? '')) / 60000),
  ),
)
let timer: ReturnType<typeof setInterval>
function savedReport() {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (saved) return publicReport(saved)
  } catch {
    /* Storage may be disabled or contain invalid data. */
  }
}
async function load() {
  if (busy.value) return
  busy.value = true
  try {
    const result = await $fetch<{
      report: ServiceReport | null
      stale: boolean
    }>('/status-data', { retry: 0, timeout: 5000 })
    // On private staging the API may accept the visitor's IP only.
    if (!result.report && result.stale) {
      result.report = publicReport(
        await $fetch<ServiceReport>('service-status', {
          baseURL,
          credentials: 'omit',
          retry: 0,
          timeout: 3500,
        }),
      )
      result.stale = false
    }
    const saved = savedReport()
    if (saved && (!report.value || saved.at > report.value.at))
      report.value = saved
    if (result.report && report.value && result.report.at < report.value.at) {
      stale.value = true
      return
    }
    stale.value = result.stale
    if (result.report) {
      report.value = result.report
      try {
        localStorage.setItem(key, JSON.stringify(report.value))
      } catch {
        /* Storage may be disabled. */
      }
    }
  } catch {
    stale.value = true
  } finally {
    now.value = Date.now()
    busy.value = false
  }
}
onMounted(() => {
  report.value = savedReport()
  stale.value = !!report.value
  void load()
  timer = setInterval(() => {
    now.value = Date.now()
    if (!document.hidden) void load()
  }, 30000)
})
onUnmounted(() => clearInterval(timer))
</script>
<template>
  <div class="heading">
    <h1>Status layanan</h1>
    <UButton variant="outline" :loading="busy" @click="load"
      >Perbarui status</UButton
    >
  </div>
  <p v-if="stale" role="alert">
    {{
      report
        ? 'Data terakhir tersimpan. Pembaruan belum tersedia.'
        : 'Status belum tersedia. Coba lagi nanti.'
    }}
  </p>
  <p v-else-if="!report" role="status">Memeriksa layanan…</p>
  <template v-if="report">
    <p>
      Diperbarui {{ wib(report.at) }} ·
      {{ age === 0 ? 'kurang dari satu menit' : age + ' menit' }} lalu
    </p>
    <p v-if="!report.monitoring" role="alert">
      Pemantauan otomatis terputus. Pemberitahuan admin tetap ditampilkan.
    </p>
    <div class="split">
      <section class="panel">
        <h2>Pembayaran dan pengiriman</h2>
        <details
          v-for="row in report.rows"
          :key="row.category"
          class="record"
          :open="
            row.payment !== 'Tidak ada laporan gangguan' ||
            row.delivery !== 'Tidak ada laporan gangguan'
          "
        >
          <summary class="cursor-pointer">
            <strong>{{ row.category }}</strong> ·
            {{ row.payment === row.delivery ? row.payment : 'Lihat rincian' }}
          </summary>
          <dl>
            <div>
              <dt>Pembayaran</dt>
              <dd>{{ row.payment }}</dd>
            </div>
            <div>
              <dt>Pengiriman</dt>
              <dd>{{ row.delivery }}</dd>
            </div>
          </dl>
        </details>
      </section>
      <section class="panel self-start">
        <h2>Insiden dan pemeliharaan</h2>
        <p v-if="!report.history.length">Belum ada pemberitahuan.</p>
        <article v-for="(event, i) in report.history" :key="i" class="record">
          <strong
            >{{ event.category }} · {{ serviceNames[event.service] }}</strong
          >
          <p>{{ serviceStates[event.state] }} · {{ wib(event.at) }}</p>
        </article>
        <p>Sudah membayar? Periksa invoice sebelum mencoba lagi.</p>
        <NuxtLink to="/bantuan">Pusat bantuan</NuxtLink>
      </section>
    </div>
  </template>
</template>
