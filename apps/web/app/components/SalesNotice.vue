<script setup lang="ts">
const paused = useState('paused', () => false)
const { get } = useStore()
let timer: ReturnType<typeof setInterval>
let generation = 0
async function load() {
  if (document.hidden) return
  const request = ++generation
  try {
    const result = await get<{ paused: boolean }>('store-status')
    if (request === generation) paused.value = result.paused
  } catch {
    /* Keep the last known state while offline. */
  }
}
onMounted(() => {
  load()
  timer = setInterval(load, 15000)
  document.addEventListener('visibilitychange', load)
})
onUnmounted(() => {
  clearInterval(timer)
  document.removeEventListener('visibilitychange', load)
})
const route = useRoute()
watch(() => route.path, load)
</script>
<template>
  <aside v-if="paused" class="notice" role="status">
    <strong>Pembelian baru dihentikan sementara.</strong>
    <p>
      Pesanan yang sudah dibayar tetap diproses. Periksa invoice sebelum mencoba
      lagi.
    </p>
    <div class="pair">
      <NuxtLink to="/">Pesanan terakhir</NuxtLink
      ><NuxtLink to="/bantuan">Bantuan toko</NuxtLink>
    </div>
  </aside>
</template>
