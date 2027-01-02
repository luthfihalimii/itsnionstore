<script setup lang="ts">
const { api } = useAdmin()
interface Settings {
  policy: {
    version: number
    dokuEnabled: boolean
    dokuFixed: number
    dokuBps: number
    mayarEnabled: boolean
    mayarFixed: number
    mayarBps: number
  }
  available: boolean
  local: boolean
  live: boolean
  stats: { paid: string; mayar: string; difference: string }
}
interface Quote {
  gateway: 'doku' | 'mayar' | null
  dokuFee: string
  mayarFee: string
  budget: string
}
const data = ref<Settings>()
const result = ref<Quote>()
const total = ref(25000)
const busy = ref(false)
const error = ref('')
const notice = ref('')
const channels = ['doku', 'mayar'] as const
async function run(action: 'load' | 'save' | 'simulate') {
  busy.value = true
  error.value = notice.value = ''
  result.value = undefined
  try {
    if (action === 'simulate') {
      result.value = await api<Quote>('gateways/simulate', {
        ...data.value!.policy,
        total: total.value,
      })
      return
    }
    if (action === 'save') {
      await api('gateways', data.value!.policy)
      notice.value = 'Tarif disimpan untuk sesi pembayaran baru.'
    }
    data.value = await api<Settings>('gateways')
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
onMounted(() => run('load'))
</script>
<template>
  <div class="heading">
    <h1>Pembayaran QRIS</h1>
    <UButton variant="outline" :disabled="busy" @click="run('load')"
      >Muat ulang</UButton
    >
  </div>
  <p v-if="error" role="alert">{{ error }}</p>
  <p v-if="notice" role="status" class="notice">{{ notice }}</p>
  <form
    v-if="data"
    @submit.prevent="run('simulate')"
    @input="result = undefined"
  >
    <fieldset class="stack" :disabled="busy">
      <section class="panel stack">
        <h2>
          Tarif versi {{ data.policy.version }} ·
          {{
            data.live
              ? 'Live · uang asli'
              : data.local
                ? 'Simulasi lokal'
                : 'Sandbox'
          }}
        </h2>
        <p>
          Biaya kanal adalah biaya tetap ditambah persentase yang dibulatkan ke
          atas. 100 basis poin sama dengan 1%. DOKU dipilih jika biayanya sama.
        </p>
        <div class="split">
          <fieldset
            v-for="key in channels"
            :key="key"
            class="stack"
            :disabled="
              key === 'mayar' && !data.available && !data.policy.mayarEnabled
            "
          >
            <legend>{{ key === 'doku' ? 'DOKU' : 'Mayar' }}</legend>
            <label
              ><input type="checkbox" v-model="data.policy[`${key}Enabled`]" />
              Aktif</label
            >
            <label
              >Biaya tetap (Rp)<UInput
                type="number"
                min="0"
                max="2147483647"
                required
                v-model.number="data.policy[`${key}Fixed`]"
            /></label>
            <label
              >Basis poin<UInput
                type="number"
                min="0"
                max="10000"
                required
                v-model.number="data.policy[`${key}Bps`]"
            /></label>
          </fieldset>
        </div>
        <p v-if="!data.available">
          Mayar belum dikonfigurasi.
          <span v-if="data.policy.mayarEnabled"
            >Nonaktifkan Mayar sebelum menyimpan tarif.</span
          >
        </p>
        <p
          v-if="!data.policy.dokuEnabled && !data.policy.mayarEnabled"
          role="alert"
        >
          Kedua kanal nonaktif. Sesi baru tidak dapat dibuat.
        </p>
        <UButton class="justify-self-start" @click="run('save')"
          >Simpan tarif</UButton
        >
      </section>
      <section class="panel stack">
        <h2>Simulasi biaya</h2>
        <p>
          Gunakan tarif di atas tanpa menyimpan perubahan. Kanal yang melebihi
          anggaran invoice tidak dipilih.
        </p>
        <label
          >Nominal invoice (Rp)<UInput
            type="number"
            min="1"
            required
            v-model.number="total"
        /></label>
        <UButton type="submit" class="justify-self-start" variant="outline"
          >Bandingkan biaya</UButton
        >
        <div v-if="result" role="status">
          <p>
            DOKU {{ rp(result.dokuFee) }} · Mayar {{ rp(result.mayarFee) }} ·
            Batas {{ rp(result.budget) }}
          </p>
          <strong>{{
            result.gateway === 'mayar'
              ? 'Mayar dipilih'
              : result.gateway === 'doku'
                ? 'DOKU dipilih'
                : 'Tidak ada kanal yang memenuhi syarat'
          }}</strong>
        </div>
      </section>
      <section class="panel stack">
        <h2>Estimasi penghematan dibanding DOKU</h2>
        <strong>{{ rp(data.stats.difference) }}</strong>
        <p>
          {{ data.stats.paid }} invoice lunas sejak pencatatan dimulai, termasuk
          {{ data.stats.mayar }} melalui Mayar. Selisih memakai tarif saat sesi
          dibuat. Angka negatif menunjukkan biaya tambahan. Biaya aktual dan
          refund ada di laporan keuangan.
        </p>
      </section>
    </fieldset>
  </form>
</template>
