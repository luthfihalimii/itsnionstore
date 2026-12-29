<script setup lang="ts">
import type { BillQuote, Detail } from '@topup/shared'
const props = defineProps<{ product: Detail; disabled: boolean }>()
const { post } = useCustomer()
const draft = useDraft()
const group = ref(''),
  selected = ref(''),
  number = ref(''),
  error = ref('')
const bill = ref<BillQuote>()
const busy = ref(false)
const water = props.product.category === 'PDAM'
const installment = props.product.category === 'Angsuran'
const groups = computed(() => [
  ...new Set(props.product.choices.map((c) => c.group).filter(Boolean)),
])
const choices = computed(() =>
  props.product.choices.filter((c) => c.group === group.value),
)
const choice = computed(() =>
  choices.value.find((c) => c.available && c.skuId === selected.value),
)
let revision = 0
watch(group, () => {
  selected.value = ''
})
watch(selected, () => {
  number.value = ''
})
watch([group, selected, number, choice], () => {
  revision++
  bill.value = undefined
  error.value = ''
  draft.value = null
})
async function inquire() {
  if (
    props.disabled ||
    busy.value ||
    !choice.value ||
    !/^\d{10}$/.test(number.value)
  )
    return
  const request = ++revision
  busy.value = true
  error.value = ''
  bill.value = undefined
  try {
    const result = await post<BillQuote>('bills/inquiry', {
      skuId: selected.value,
      customerId: number.value,
    })
    if (request === revision) bill.value = result
  } catch (e) {
    if (request === revision) error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
function confirmBill() {
  if (props.disabled || !bill.value || !choice.value) return
  const { total, priceVersion } = bill.value
  draft.value = {
    product: props.product,
    choice: { ...choice.value, total, priceVersion },
    playerId: number.value,
    zoneId: '',
    bill: bill.value,
  }
  navigateTo('/checkout')
}
</script>
<template>
  <div class="purchase">
    <form class="panel stack" @submit.prevent="inquire">
      <h2>1. Cek tagihan</h2>
      <p>Hanya simulasi. Gunakan nomor uji 10 digit.</p>
      <p>{{ product.guide }}</p>
      <fieldset :disabled="disabled" class="stack">
        <label
          >{{ water ? 'Daerah' : 'Jenis layanan' }}
          <select v-model="group" required>
            <option value="">Pilih {{ water ? 'daerah' : 'layanan' }}</option>
            <option v-for="g in groups" :key="g">{{ g }}</option>
          </select>
        </label>
        <label
          >Penyedia
          <select v-model="selected" :disabled="!group" required>
            <option value="">Pilih penyedia</option>
            <option
              v-for="c in choices"
              :value="c.skuId"
              :key="c.skuId"
              :disabled="!c.available"
            >
              {{ c.provider }}{{ c.available ? '' : ' · Tidak tersedia' }}
            </option>
          </select>
        </label>
        <p v-for="c in choices" :key="c.skuId">
          {{ c.provider }} · {{ c.interruption }}
        </p>
        <UButton
          v-if="bill"
          variant="outline"
          type="button"
          @click="number = ''"
          >Ubah nomor ••••{{ number.slice(-4) }}</UButton
        >
        <label v-else
          >{{ installment ? 'Nomor kontrak' : 'Nomor pelanggan' }}
          <UInput
            v-model="number"
            :disabled="!choice"
            inputmode="numeric"
            pattern="[0-9]{10}"
            maxlength="10"
            autocomplete="off"
            required
          />
        </label>
        <UButton
          type="submit"
          block
          :loading="busy"
          :disabled="!choice || !/^\d{10}$/.test(number)"
          >Cek tagihan</UButton
        >
      </fieldset>
      <p v-if="error" role="alert">{{ error }}</p>
      <p v-if="installment">
        Saldo berbeda? Tunda pembayaran dan
        <NuxtLink to="/bantuan">hubungi bantuan</NuxtLink> dengan nomor invoice
        jika tersedia.
      </p>
    </form>
    <aside class="panel summary stack" aria-live="polite">
      <h2>2. Rincian tagihan</h2>
      <template v-if="bill && choice">
        <strong>{{ choice.label }} · ••••{{ number.slice(-4) }}</strong>
        <dl>
          <BillDetails :bill="bill" :category="product.category" />
          <div class="total">
            <dt>Total</dt>
            <dd>{{ rp(bill.total) }}</dd>
          </div>
        </dl>
        <UButton block :disabled="disabled" @click="confirmBill"
          >Periksa pesanan</UButton
        >
      </template>
      <p v-else>
        {{
          busy
            ? 'Memeriksa tagihan…'
            : 'Periksa periode dan biaya sebelum melanjutkan.'
        }}
      </p>
    </aside>
  </div>
</template>
