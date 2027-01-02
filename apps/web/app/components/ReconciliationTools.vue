<script setup lang="ts">
const emit = defineEmits<{ imported: [] }>()
const { api } = useAdmin()
const names: Record<string, string> = {
  pay: 'Pembayaran',
  refund: 'Pemeriksaan refund',
  event: 'Notifikasi provider',
  send: 'Pengiriman',
  mail: 'Email',
  edition: 'Arsip',
}
type Queue = {
  task: string
  provider: string | null
  waiting: number
  running: number
  failed: number
  age: number
  archives: { kind: string; run: string }[] | null
}
const { data, error, load, busy } = useList<Queue[]>(
  () => 'reconciliation/queue',
)
const rows = ref(''),
  saving = ref(false),
  message = ref(''),
  problem = ref('')
const archives = computed(
  () => data.value?.flatMap((q) => q.archives ?? []) ?? [],
)
const selected = ref(''),
  note = ref(''),
  retrying = ref(false),
  retryResult = ref('')
async function retry() {
  retrying.value = true
  try {
    await api('reconciliation/archives/' + selected.value + '/retry', {
      verified: true,
      note: note.value,
    })
    retryResult.value = 'Arsip diantrekan ulang.'
    selected.value = note.value = ''
    await load()
  } catch (e) {
    retryResult.value = (e as Error).message
  } finally {
    retrying.value = false
  }
}
async function compare() {
  saving.value = true
  message.value = problem.value = ''
  try {
    const result = await api<{
      importId: number
      matched: number
      discrepancies: number
      duplicates: number
    }>('reconciliation/import', { rows: rows.value })
    message.value = `Impor #${result.importId} · ${result.matched} cocok, ${result.discrepancies} kasus baru, ${result.duplicates} duplikat.`
    rows.value = ''
    emit('imported')
  } catch (e) {
    problem.value = (e as Error).message
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <section class="panel">
    <div class="heading">
      <h2>Antrean pekerjaan</h2>
      <UButton variant="outline" :loading="busy" @click="load"
        >Perbarui antrean</UButton
      >
    </div>
    <p v-if="error" role="alert">Data antrean belum diperbarui. {{ error }}</p>
    <p v-else-if="data && !data.length">Antrean kosong.</p>
    <p v-for="q in data" :key="q.task + q.provider">
      <strong>{{ names[q.task] }} {{ q.provider }}</strong> ·
      {{ q.waiting }} siap · {{ q.running }} berjalan ·
      {{ q.failed }} dikarantina · tertua {{ q.age }} detik sejak jatuh tempo
    </p>
    <form v-if="archives.length" @submit.prevent="retry">
      <label
        >Arsip dalam karantina
        <select
          v-model="selected"
          required
          :disabled="retrying"
          @change="note = ''"
        >
          <option value="" disabled>Pilih arsip</option>
          <option v-for="item in archives" :key="item.run" :value="item.run">
            {{ item.kind }} · {{ item.run }}
          </option>
        </select>
      </label>
      <label
        >Hasil pemeriksaan audit dan laporan langsung
        <input
          v-model.trim="note"
          required
          minlength="3"
          maxlength="300"
          :disabled="retrying"
        />
      </label>
      <UButton
        type="submit"
        :loading="retrying"
        :disabled="!archives.some((a) => a.run === selected) || note.length < 3"
        >Konfirmasi pemeriksaan dan antrekan ulang</UButton
      >
    </form>
    <p v-if="retryResult" role="status">{{ retryResult }}</p>
    <details>
      <summary>Bandingkan laporan provider</summary>
      <form @submit.prevent="compare">
        <p>
          Tempel hingga 100 baris tanpa judul. Gunakan doku atau mayar untuk
          receipt, fee, net dan refund dengan referensi pembayaran asal.
          Net adalah penerimaan dikurangi biaya settlement terakhir, sebelum refund.
          Impor ulang baris net setelah koreksi settlement. Gunakan
          digiflazz atau nusademo (simulasi) untuk delivery dengan referensi
          pengiriman per item.
        </p>
        <label for="statement">Provider,jenis,referensi,rupiah</label>
        <textarea
          id="statement"
          v-model="rows"
          rows="5"
          maxlength="10000"
          required
          :disabled="saving"
          placeholder="doku,receipt,REF001,24500"
        ></textarea>
        <p>
          Jangan sertakan identitas atau tujuan pelanggan. Selisih ditugaskan
          kepada Anda. Saldo dan status transaksi tetap.
        </p>
        <UButton type="submit" :loading="saving">Bandingkan</UButton>
        <p v-if="problem" role="alert">{{ problem }}</p>
        <p v-if="message" role="status">{{ message }}</p>
      </form>
    </details>
  </section>
</template>
