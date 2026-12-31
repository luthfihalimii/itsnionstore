<script setup lang="ts">
type Policy = { version: number; priority: string; failover: boolean }
const priorities: Record<string, string> = {
  manual: 'Manual',
  cost: 'Otomatis · kontribusi tertinggi',
  digiflazz: 'Otomatis · utamakan DigiFlazz',
  nusademo: 'Otomatis · utamakan Nusa Demo',
}
type Overview = {
  policy?: Policy
  preview: Record<string, string | null>
  attempts: number
  successes: number
  recent: {
    invoice: string
    initial: string
    priority: string
    reason: string | null
    createdAt: string
    provider: string
    status: string
    first?: string
    ref?: string
    decision: {
      provider: string
      cost: string
      status: string
      reasons: string[]
    }[]
  }[]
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
const draft = ref<Policy>()
const note = ref('')
const saving = ref(false)
const dirty = computed(
  () =>
    draft.value?.priority !== data.value?.policy?.priority ||
    draft.value?.failover !== data.value?.policy?.failover,
)
const choice = computed(
  () => data.value?.preview?.[draft.value?.priority ?? 'manual'],
)
function priorityChanged() {
  note.value = ''
  if (draft.value?.priority === 'manual') draft.value.failover = false
}
function reset() {
  draft.value = data.value?.policy ? { ...data.value.policy } : undefined
  note.value = ''
}
async function save(stop = false) {
  if (saving.value || busy.value || !data.value?.policy || !draft.value) return
  saving.value = true
  try {
    await api(
      'catalog/routing',
      stop
        ? {
            version: data.value.policy.version,
            priority: 'manual',
            failover: false,
          }
        : draft.value,
    )
    draft.value = undefined
    await load()
    note.value = stop
      ? 'Otomatisasi dihentikan. Aktifkan kembali sebelum menutup kasus pemilihan supplier yang tertahan.'
      : 'Pengaturan disimpan.'
  } catch (e) {
    note.value = (e as Error).message
  } finally {
    saving.value = false
  }
}
const nameOf = (provider: string) =>
  provider === 'nusademo' ? 'Nusa Demo' : 'DigiFlazz'
const duration = (ms: number | null) =>
  ms === null ? '—' : Math.round(ms).toLocaleString('id-ID') + ' ms'
async function load() {
  if (busy.value) return
  busy.value = true
  try {
    const report = await api<Overview>('reports/supplier-overview')
    const editing = dirty.value && draft.value
    data.value = report
    if (!editing || !data.value.policy)
      draft.value = data.value.policy ? { ...data.value.policy } : undefined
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
  timer = setInterval(() => {
    if (!saving.value) load()
  }, 30000)
})
onUnmounted(() => clearInterval(timer))
</script>
<template>
  <NuxtLink to="/admin/produk">Kembali ke produk</NuxtLink>
  <div class="heading">
    <h1>Pantau supplier {{ data?.simulation ? '· Simulasi' : '' }}</h1>
    <UButton :loading="busy" :disabled="saving" @click="load"
      >Muat ulang</UButton
    >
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
    <template v-if="data.policy">
      <section v-if="data.policy && draft" class="record grid gap-3">
        <div class="pair">
          <h2>Pemilihan supplier otomatis</h2>
          <UButton
            v-if="data.policy.priority !== 'manual'"
            color="error"
            :disabled="busy || saving"
            @click="save(true)"
            >Hentikan otomatisasi</UButton
          >
        </div>
        <p>
          GAME170 · {{ priorities[data.policy.priority] }} · Failover
          {{ data.policy.failover ? 'aktif' : 'nonaktif' }}
        </p>
        <p>
          Prioritas pertama adalah kesehatan normal. Jika setara, pilihan di
          bawah berlaku, lalu kontribusi tertinggi. Harga pembeli tetap
          mengikuti SKU. Mode otomatis hanya untuk satu item.
        </p>
        <label
          >Prioritas layanan
          <select
            v-model="draft.priority"
            :disabled="saving"
            @change="priorityChanged"
          >
            <option v-for="(title, key) in priorities" :key="key" :value="key">
              {{ title }}
            </option>
          </select>
        </label>
        <label
          ><input
            v-model="draft.failover"
            type="checkbox"
            :disabled="saving || draft.priority === 'manual'"
            @change="note = ''"
          />
          Izinkan satu failover</label
        >
        <p>
          Pengalihan setelah percobaan hanya berlaku untuk bukti penolakan final
          tanpa pengiriman atau debit. Jika hasil belum pasti, periksa referensi
          awal.
        </p>
        <strong v-if="dirty">Pratinjau belum disimpan</strong>
        <p v-if="!error && draft.priority !== 'manual'">
          Pilihan saat ini ·
          {{ choice ? nameOf(choice) : 'Tidak ada penawaran layak' }}
        </p>
        <p v-if="draft.version !== data.policy.version" role="alert">
          Pengaturan berubah. Batalkan perubahan lalu tinjau kembali.
        </p>
        <div class="pair">
          <UButton
            :loading="saving"
            :disabled="
              busy || !!error || !dirty || draft.version !== data.policy.version
            "
            @click="save()"
            >Simpan pengaturan</UButton
          >
          <UButton
            v-if="dirty || draft.version !== data.policy.version"
            variant="outline"
            :disabled="saving"
            @click="reset"
            >Batalkan perubahan</UButton
          >
        </div>
        <p role="status">{{ note }}</p>
        <details>
          <summary>
            Riwayat keputusan · {{ data.successes }} dari
            {{ data.attempts }} failover berhasil
          </summary>
          <p v-if="!data.recent.length">Belum ada keputusan otomatis.</p>
          <article class="record" v-for="r in data.recent" :key="r.invoice">
            <NuxtLink :to="'/admin/pesanan/' + r.invoice">{{
              r.invoice
            }}</NuxtLink>
            <p>{{ wib(r.createdAt) }} · {{ priorities[r.priority] }}</p>
            <strong
              >{{ nameOf(r.initial) }} {{ r.first ? '…' + r.first : '' }}
              {{ r.reason ? '→ ' + nameOf(r.provider) : '' }}
              {{ r.ref ? '…' + r.ref : '' }} ·
              {{ labels[r.status] || r.status }}</strong
            >
            <p v-if="r.reason">
              {{
                r.first
                  ? 'Ditolak sebelum pengiriman dan debit'
                  : 'Pilihan awal tidak tersedia sebelum pengiriman'
              }}
            </p>
            <p v-for="o in r.decision" :key="o.provider">
              {{ nameOf(o.provider) }} · {{ rp(o.cost) }} · {{ o.status }}
              {{ o.reasons.join(', ') }}
            </p>
          </article>
        </details>
      </section>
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
            {{ o.provider === data.selected ? '· Acuan harga' : '' }}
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
