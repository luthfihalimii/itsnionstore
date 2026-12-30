<script setup lang="ts">
const props = defineProps<{ reconcile?: boolean }>()
const route = useRoute()
const { api, email } = useAdmin()
interface CaseRow {
  id: string
  invoice?: string
  reason: string
  opened: string
  resolved: string | null
  assignee: string | null
  editor: string | null
  note: string | null
  summary: string | null
  proof: string | null
  version: number
  channel?: string
  currency?: string
  reference?: string
  importId?: number
  rowNumber?: number
  paidAt?: string
  local?: string
  provider?: string
  difference?: string
  settlement?: string
}
const { data, error, load, busy } = useList<CaseRow[]>(
  () =>
    (props.reconcile ? 'reconciliation' : 'cases') + queryString(route.query),
)
const selected = ref(''),
  message = ref(''),
  saving = ref(false)
const form = reactive({
  assignee: '',
  note: '',
  summary: '',
  proof: '',
  invoice: '',
  version: 0,
})
const current = computed(() => data.value?.find((c) => c.id === selected.value))
function edit(c?: CaseRow) {
  selected.value = c?.id || 'new'
  message.value = ''
  Object.assign(form, {
    assignee: c?.assignee || email.value,
    note: c?.note || '',
    summary: '',
    proof: '',
    invoice: c?.invoice || String(route.query.invoice || ''),
    version: c?.version || 0,
  })
}
watch(
  () => route.fullPath,
  () => {
    selected.value = ''
    form.proof = ''
  },
)
onMounted(() => {
  if (route.query.invoice) edit()
})
async function save(close = false) {
  saving.value = true
  try {
    const { assignee, note, summary, proof, invoice, version } = form
    if (selected.value === 'new')
      await api('cases', { assignee, note, invoice: invoice || undefined })
    else
      await api(
        'cases/' + selected.value,
        {
          assignee,
          note,
          version,
          ...(close
            ? { summary, proof: current.value?.resolved ? undefined : proof }
            : {}),
        },
        'PATCH',
      )
    form.proof = ''
    selected.value = ''
    message.value = close ? 'Kasus selesai.' : 'Catatan disimpan.'
    await load()
  } catch (e) {
    message.value = (e as Error).message
    if ((e as { status?: number }).status === 409) await load()
  } finally {
    saving.value = false
  }
}
const path = computed(() =>
  props.reconcile ? '/admin/laporan/selisih' : '/admin/kasus',
)
</script>
<template>
  <div class="heading">
    <h1>{{ reconcile ? 'Rekonsiliasi' : 'Kasus' }}</h1>
    <UButton v-if="!reconcile" @click="edit()">Buka kasus</UButton
    ><NuxtLink v-else to="/admin/laporan">Laporan</NuxtLink>
  </div>
  <ReconciliationTools v-if="reconcile" @imported="load" />
  <div class="heading">
    <NuxtLink :to="path">Terbuka</NuxtLink
    ><NuxtLink :to="path + '?state=aged'">Lebih dari 15 menit</NuxtLink
    ><NuxtLink :to="path + '?state=closed'">Selesai</NuxtLink
    ><NuxtLink v-if="!reconcile" to="/admin/kasus?state=risk"
      >Transaksi tidak wajar</NuxtLink
    ><UButton variant="outline" :loading="busy" @click="load"
      >Muat ulang</UButton
    >
  </div>
  <p v-if="error" role="alert">{{ error }}</p>
  <p v-if="message" role="status" class="notice">{{ message }}</p>
  <div :class="{ split: selected }">
    <section class="panel">
      <h2>
        {{
          route.query.id
            ? 'Kasus terpilih'
            : route.query.state === 'closed'
              ? 'Selesai'
              : route.query.state === 'aged'
                ? 'Terbuka lebih dari 15 menit'
                : 'Terbuka'
        }}
      </h2>
      <p v-if="data && !data.length">Tidak ada kasus di daftar ini.</p>
      <article v-for="c in data" :key="c.id" class="record">
        <div class="pair">
          <strong>{{ labels[c.reason] || c.reason }}</strong><NuxtLink
            v-if="c.invoice"
            :to="'/admin/pesanan/' + c.invoice"
            >{{ c.invoice }}</NuxtLink
          ><span v-else>Tanpa invoice</span>
        </div>
        <p>
          {{ wib(c.opened) }} · {{ c.assignee || 'Belum ditugaskan' }} ·
          {{ c.resolved ? 'Selesai' : 'Terbuka' }}
        </p>
        <p v-if="c.importId">
          <NuxtLink
            :to="{ path: '/admin/audit', query: { importId: c.importId } }"
            >Impor #{{ c.importId }}</NuxtLink
          >
          · baris {{ c.rowNumber }}
        </p>
        <p v-if="c.reference">
          {{ c.channel || 'Referensi' }} {{ c.reference }}
          {{ c.paidAt ? wib(c.paidAt) : '' }}
        </p>
        <dl v-if="c.provider != null">
          <div>
            <dt>Toko</dt>
            <dd>{{ c.local == null ? 'Tanpa pasangan' : rp(c.local) }}</dd>
          </div>
          <div>
            <dt>Provider</dt>
            <dd>
              {{
                c.currency && c.currency !== 'IDR'
                  ? c.currency + ' ' + c.provider
                  : rp(c.provider)
              }}
            </dd>
          </div>
          <div
            v-if="c.difference != null && (!c.currency || c.currency === 'IDR')"
          >
            <dt>Selisih</dt>
            <dd>{{ rp(c.difference) }}</dd>
          </div>
        </dl>
        <p v-if="c.settlement">Bukti settlement {{ c.settlement }}</p>
        <p>{{ c.note }}</p>
        <p v-if="c.resolved" class="ok">
          {{ c.summary || 'Hasil diterima' }} · {{ wib(c.resolved) }}
          {{ c.proof }}
        </p>
        <UButton v-else variant="link" @click="edit(c)">Tangani kasus</UButton>
        <UButton
          v-if="c.resolved && c.reason === 'UNUSUAL_ACTIVITY'"
          variant="link"
          @click="edit(c)"
          >Koreksi hasil</UButton
        >
        <NuxtLink v-if="!c.invoice" :to="'/admin/audit?target=' + c.id"
          >Riwayat</NuxtLink
        >
      </article>
    </section>
    <form v-if="selected" class="panel" @submit.prevent="save()">
      <h2>
        {{
          selected === 'new'
            ? 'Kasus baru'
            : current?.invoice || 'Tanpa invoice'
        }}
      </h2>
      <div
        v-if="selected !== 'new' && current?.version !== form.version"
        role="alert"
      >
        Data berubah. Versi server {{ current?.version || 'sudah ditutup' }} ·
        {{ current?.editor }} {{ current?.note
        }}<UButton v-if="current" @click="edit(current)"
          >Gunakan versi server</UButton
        >
      </div>
      <label v-if="selected === 'new'"
        >Invoice (opsional)<UInput
          v-model.trim="form.invoice"
          pattern="INV-[A-F0-9]{20}"
      /></label>
      <label
        >Penanggung jawab<UInput
          v-model.trim="form.assignee"
          required
          minlength="2"
      /></label>
      <label
        >Alasan dan catatan<UInput
          v-model.trim="form.note"
          required
          minlength="3"
          maxlength="300"
      /></label>
      <UButton v-if="!current?.resolved" type="submit" :loading="saving"
        >Simpan catatan</UButton
      >
      <p v-if="current?.reason === 'WAITING_NOTIFICATION' && !current.resolved">
        Kasus akan ditutup otomatis setelah notifikasi pembayaran cocok.
      </p>
      <template
        v-else-if="
          current &&
          (!current.resolved || current.reason === 'UNUSUAL_ACTIVITY')
        "
        ><h2>Penyelesaian</h2>
        <label v-if="current.reason === 'UNUSUAL_ACTIVITY'"
          >Hasil pemeriksaan<select v-model="form.summary">
            <option value="">Pilih hasil</option>
            <option>Salah deteksi</option>
            <option>Aktivitas terkonfirmasi</option>
          </select></label
        >
        <label v-else
          >Ringkasan hasil<UInput v-model.trim="form.summary"
        /></label>
        <p v-if="current.resolved">Koreksi mempertahankan bukti asli.</p>
        <label v-else
          >Referensi bukti resmi<UInput
            v-model.trim="form.proof"
            autocomplete="off"
        /></label>
        <UButton
          :loading="saving"
          :disabled="
            (!current.resolved && form.proof.length < 3) ||
            form.summary.length < 3 ||
            form.version !== current.version
          "
          @click="save(true)"
          >{{
            current.resolved ? 'Simpan koreksi' : 'Tutup dengan bukti'
          }}</UButton
        ></template
      >
      <UButton variant="outline" @click="selected = ''">Batal</UButton>
    </form>
  </div>
</template>
