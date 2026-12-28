<script setup lang="ts">
import type { Detail, Ticket } from '@topup/shared'
const props = defineProps<{
  ticket: Pick<Ticket, 'invoice' | 'slug' | 'destinationMasked'>
}>()
const { get } = useStore()
const message = ref('')
const latest = useState('repeat-request', () => 0)
let active = true
onBeforeUnmount(() => {
  active = false
})
const draft = useDraft(),
  repeating = ref(false),
  repeatUnavailable = ref(false)
async function repeat() {
  const ticket = props.ticket
  if (repeating.value) return
  const request = ++latest.value
  repeating.value = true
  repeatUnavailable.value = false
  message.value = ''
  try {
    const { skuId } = await get<{ skuId: string }>(
      'orders/' + ticket.invoice + '/repeat',
    )
    const product = await get<Detail>('products/' + ticket.slug)
    if (!active || request !== latest.value) return
    const choice = product.choices.find((c) => c.skuId === skuId && c.available)
    if (!choice) {
      repeatUnavailable.value = true
      return
    }
    draft.value = {
      product,
      choice,
      playerId: ticket.destinationMasked,
      zoneId: '',
      repeatInvoice: ticket.invoice,
    }
    await navigateTo('/checkout')
  } catch (e) {
    const status = (e as { status?: number }).status
    if (status === 404 || status === 409) repeatUnavailable.value = true
    else message.value = 'Harga terbaru belum bisa dimuat. Coba lagi.'
  } finally {
    repeating.value = false
  }
}
</script>
<template>
  <UButton block :loading="repeating" @click="repeat">Beli lagi</UButton>
  <p v-if="repeatUnavailable" role="status">
    Pilihan ini tidak tersedia untuk pembelian ulang.
    <NuxtLink to="/#produk">Pilih produk lain</NuxtLink>
  </p>
  <p v-if="message" role="status">{{ message }}</p>
</template>
