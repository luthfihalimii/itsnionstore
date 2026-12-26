<script setup lang="ts">
import type { Ticket } from '@topup/shared'
const invoice = String(useRoute().params.invoice)
const { get, pay } = useStore()
const ticket = ref<Ticket>(),
  busy = ref(false),
  error = ref(false)
const back = '/invoice/' + encodeURIComponent(invoice)
onMounted(async () => {
  try {
    ticket.value = await get<Ticket>('orders/' + encodeURIComponent(invoice))
  } catch {
    error.value = true
  }
})
async function confirm() {
  if (busy.value) return
  busy.value = true
  try {
    await pay(invoice, true)
    await navigateTo(back + '?return=1', { replace: true })
  } catch {
    error.value = true
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <section class="panel narrow stack">
    <h1>Simulasi pembayaran</h1>
    <p>Tidak ada uang yang ditransfer. Gunakan data uji saja.</p>
    <template v-if="ticket?.actions.includes('RESUME') && !error">
      <strong>{{ ticket.product }}</strong>
      <p>{{ ticket.invoice }}</p>
      <UButton block :loading="busy" @click="confirm"
        >Simulasikan bayar {{ rp(ticket.total) }}</UButton
      >
    </template>
    <p v-if="error" role="alert">Simulasi tidak tersedia. Periksa invoice.</p>
    <NuxtLink :to="back">Kembali ke invoice</NuxtLink>
  </section>
</template>
