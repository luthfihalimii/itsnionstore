<script setup lang="ts">
import type { Sku, SkuRules } from '@topup/shared'

interface Preview {
  at: string
  proof: string
  before: string
  after: string
  proposed: string
  priceHeld: boolean
  held: boolean
  samples: number
  failed: number
  history: { count: number; higher: number; lower: number; held: number }
  failures: {
    invoice: string
    ref: string
    supplierFailure: boolean | null
    finished: string
  }[]
}
const props = defineProps<{ sku: Sku }>()
const emit = defineEmits<{ saved: [sku: Sku] }>()
const { api } = useAdmin()
const path = 'skus/' + props.sku.id + '/automation'
const { autoMargin, autoStep, autoLimit, failRate, failSamples, waitMinutes } =
  props.sku
const rules = reactive<SkuRules>({
  autoMargin,
  autoStep,
  autoLimit,
  failRate,
  failSamples,
  waitMinutes,
})
const preview = ref<Preview>()
const busy = ref(false)
const message = ref('')
const error = ref('')
watch([rules, () => props.sku.version], () => {
  preview.value = undefined
  error.value = ''
})
watch(rules, () => (message.value = ''))

async function submit(failure?: { ref: string; supplier: boolean }) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  message.value = ''
  try {
    const version = props.sku.version
    if (failure) {
      const saved = await api<Sku>(path + '/failure', { version, ...failure })
      emit('saved', saved)
      message.value =
        'Penyebab tersimpan. Simulasikan ulang untuk melihat dampaknya.'
    } else if (preview.value) {
      const saved = await api<Sku>(
        path,
        { ...rules, version, proof: preview.value.proof },
        'PATCH',
      )
      emit('saved', saved)
      message.value = 'Aturan tersimpan.'
    } else {
      const result = await api<Preview>(path, { ...rules, version })
      if (version === props.sku.version) preview.value = result
    }
  } catch (e) {
    preview.value = undefined
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <details class="col-span-full">
    <summary class="cursor-pointer py-3 font-semibold">
      Aturan otomatis · {{ sku.code }}
    </summary>
    <div class="heading">
      <strong
        >{{ sku.autoMargin ? 'Harga dinamis' : 'Harga manual' }} ·
        {{ rp(sku.price.total) }}</strong
      >
      <NuxtLink :to="'/admin/audit?target=' + sku.id">Jejak tindakan</NuxtLink>
    </div>
    <p v-if="sku.priceHeld" role="alert">
      Perubahan di luar batas. Tinjau harga sebelum membuka checkout.
    </p>
    <p v-if="sku.heldUntil" role="status">
      Gangguan supplier. Pemeriksaan pemulihan paling awal
      {{ wib(sku.heldUntil) }}.
    </p>
    <form @submit.prevent="submit()">
      <fieldset class="split" :disabled="busy">
        <div class="stack">
          <h2>Harga dinamis</h2>
          <p>
            Isi minimum nol untuk memakai markup manual. Batas berlaku pada
            perubahan modal dan harga jual.
          </p>
          <label
            >Kontribusi minimum (Rp)<UInput
              type="number"
              v-model.number="rules.autoMargin"
              min="0"
              max="2147483647"
              required
          /></label>
          <div class="pair">
            <label
              >Batas perubahan (Rp)<UInput
                type="number"
                v-model.number="rules.autoLimit"
                min="0"
                max="2147483647"
                required
            /></label>
            <label
              >Pembulatan (Rp)<UInput
                type="number"
                v-model.number="rules.autoStep"
                min="1"
                max="2147483647"
                required
            /></label>
          </div>
        </div>
        <div class="stack">
          <h2>Gangguan supplier</h2>
          <p>
            Isi ambang nol untuk mematikan aturan. Penahanan memerlukan minimal
            dua gangguan terkonfirmasi dalam satu jam.
          </p>
          <label
            >Ambang gagal (%)<UInput
              type="number"
              v-model.number="rules.failRate"
              min="0"
              max="100"
              required
          /></label>
          <div class="pair">
            <label
              >Sampel minimum<UInput
                type="number"
                v-model.number="rules.failSamples"
                min="2"
                max="10000"
                required
            /></label>
            <label
              >Jeda (menit)<UInput
                type="number"
                v-model.number="rules.waitMinutes"
                min="1"
                max="1440"
                required
            /></label>
          </div>
        </div>
      </fieldset>
      <div v-if="preview" class="notice stack" aria-live="polite">
        <h2>Simulasi lokal · {{ wib(preview.at) }}</h2>
        <strong>{{ rp(preview.before) }} → {{ rp(preview.after) }}</strong>
        <p v-if="preview.priceHeld">
          Usulan {{ rp(preview.proposed) }} di luar batas. Harga dipertahankan
          dan checkout ditahan.
        </p>
        <p v-if="rules.autoMargin">
          Dari {{ preview.history.count }} pengiriman final dalam satu jam,
          {{ preview.history.higher }} naik, {{ preview.history.lower }} turun
          dan {{ preview.history.held }} di luar batas.
        </p>
        <p>
          {{ preview.failed }} gangguan dari {{ preview.samples }} sampel.
          {{
            preview.held
              ? 'Checkout ditahan karena gangguan.'
              : 'Tidak ada penahanan karena gangguan.'
          }}
        </p>
        <template v-if="preview.failures.length">
          <strong
            >Periksa penyebab di invoice. Pilihan langsung disimpan dan dapat
            menahan checkout.</strong
          >
          <div class="pair" v-for="f in preview.failures" :key="f.ref">
            <NuxtLink :to="'/admin/pesanan/' + f.invoice">{{
              f.invoice
            }}</NuxtLink>
            <span
              >{{ wib(f.finished) }} ·
              {{
                f.supplierFailure === null
                  ? 'Belum ditinjau'
                  : f.supplierFailure
                    ? 'Gangguan supplier'
                    : 'Kesalahan input'
              }}</span
            >
            <UButton
              v-for="supplier in [true, false]"
              :key="String(supplier)"
              type="button"
              variant="outline"
              :disabled="busy || f.supplierFailure === supplier"
              @click="submit({ ref: f.ref, supplier })"
              >{{ supplier ? 'Gangguan supplier' : 'Kesalahan input' }}</UButton
            >
          </div>
        </template>
      </div>
      <p v-if="message" role="status">{{ message }}</p>
      <p v-if="error" role="alert">{{ error }}</p>
      <UButton type="submit" :loading="busy">{{
        preview ? 'Terapkan aturan' : 'Simulasikan aturan'
      }}</UButton>
    </form>
  </details>
</template>
