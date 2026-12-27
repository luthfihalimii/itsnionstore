<script setup lang="ts">
const paused = useState('paused', () => false)
const { get } = useStore()
let timer: ReturnType<typeof setInterval>
const flashes = useFlashes()
let clock: ReturnType<typeof setInterval>,
  start = 0
let offers: (Flash & { duration: number })[] = []
function tick() {
  const elapsed = performance.now() - start
  flashes.value = offers
    .filter((f) => f.duration > elapsed)
    .map((f) => ({ ...f, seconds: Math.ceil((f.duration - elapsed) / 1000) }))
}
let generation = 0
async function load() {
  if (document.hidden) return
  const request = ++generation
  const sent = performance.now()
  get<{ now: string; items: Flash[] }>('flash-sales')
    .then((result) => {
      if (request !== generation) return
      start = sent
      offers = result.items.map((f) => ({
        ...f,
        duration: Date.parse(f.ends) - Date.parse(result.now),
      }))
      tick()
    })
    .catch(() => {
      if (request === generation) {
        offers = []
        tick()
      }
    })
  try {
    const result = await get<{ paused: boolean }>('store-status')
    if (request === generation) paused.value = result.paused
  } catch {
    /* Keep the last known state while offline. */
  }
}
onMounted(() => {
  load()
  clock = setInterval(tick, 1000)
  timer = setInterval(load, 15000)
  document.addEventListener('visibilitychange', load)
  window.addEventListener('online', load)
})
onUnmounted(() => {
  generation++
  clearInterval(clock)
  clearInterval(timer)
  document.removeEventListener('visibilitychange', load)
  window.removeEventListener('online', load)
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
