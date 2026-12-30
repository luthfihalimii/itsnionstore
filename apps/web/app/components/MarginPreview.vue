<script setup lang="ts">
import type { Mode, Sku, Price } from '@topup/shared'
const props = defineProps<{ sku: Sku; automation: boolean }>()
const emit = defineEmits<{ saved: [value: Sku] }>()
const { api } = useAdmin()
const mode = ref<Mode>(props.sku.mode),
  value = ref(
    String(Number(props.sku.markup) / (mode.value === 'RP' ? 1 : 100)),
  )
const preview = ref<Price>(),
  busy = ref(false),
  message = ref(''),
  error = ref('')
watch([mode, value, () => props.sku.version], () => {
  preview.value = undefined
  error.value = ''
})
watch([mode, value], () => (message.value = ''))
async function submit() {
  busy.value = true
  error.value = ''
  message.value = ''
  try {
    const path = 'skus/' + props.sku.id
    const [whole, fraction = ''] = String(value.value).split('.')
    const markup =
      mode.value === 'RP'
        ? String(value.value)
        : String(BigInt(whole! + fraction.padEnd(2, '0')))
    const body = { version: props.sku.version, mode: mode.value, markup }
    if (!preview.value)
      preview.value = await api<Price>(path + '/preview', body)
    else {
      const updated = await api<Sku>(path, body, 'PATCH')
      emit('saved', updated)
      preview.value = undefined
      message.value = 'Harga tersimpan.'
    }
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <section class="panel split">
    <form @submit.prevent="submit">
      <h2>{{ sku.label }} · {{ sku.code }}</h2>
      <p>Modal {{ rp(sku.cost) }} · Harga saat ini {{ rp(sku.price.total) }}</p>
      <div class="pair">
        <label
          >Jenis markup<select
            v-model="mode"
            :disabled="busy || !!sku.autoMargin"
          >
            <option value="RP">Rupiah</option>
            <option value="PERCENT">Persen</option>
          </select></label
        >
        <label
          >Markup<UInput
            v-model="value"
            required
            :disabled="busy || !!sku.autoMargin"
            type="text"
            inputmode="decimal"
            :pattern="
              mode === 'RP' ? '[0-9]{1,12}' : '[0-9]{1,10}([.][0-9]{1,2})?'
            "
        /></label>
      </div>
      <p v-if="error" role="alert">{{ error }}</p>
      <p v-if="sku.autoMargin">
        Matikan harga dinamis untuk mengubah markup manual.
      </p>
      <p v-if="message" role="status">{{ message }}</p>
      <UButton
        type="submit"
        :loading="busy"
        :disabled="!!sku.autoMargin || (!!preview && preview.shortfall !== '0')"
        >{{ preview ? 'Simpan harga' : 'Simulasikan harga' }}</UButton
      >
    </form>
    <dl v-if="preview" aria-live="polite">
      <div>
        <dt>Harga jual</dt>
        <dd>{{ rp(preview.total) }}</dd>
      </div>
      <div>
        <dt>Estimasi biaya kanal</dt>
        <dd>{{ rp(preview.fee) }}</dd>
      </div>
      <div>
        <dt>Kontribusi</dt>
        <dd>{{ rp(preview.contribution) }}</dd>
      </div>
      <div>
        <dt>Minimum</dt>
        <dd>{{ rp(preview.minimum) }}</dd>
      </div>
      <div>
        <dt>Batas modal</dt>
        <dd>{{ rp(preview.maxCost) }}</dd>
      </div>
      <p v-if="preview.shortfall !== '0'" role="alert">
        ⚠ Margin kurang {{ rp(preview.shortfall) }}. Naikkan markup.
      </p>
    </dl>
    <SkuAutomation
      v-if="automation"
      :sku="sku"
      @saved="emit('saved', $event)"
    />
  </section>
</template>
