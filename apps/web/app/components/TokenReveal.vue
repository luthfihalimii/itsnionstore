<script setup lang="ts">
const props = defineProps<{ invoice: string }>()
const { reveal } = useStore()
const token = ref(''),
  message = ref(''),
  busy = ref(false)
let generation = 0
function hide() {
  generation++
  token.value = ''
  message.value = ''
  busy.value = false
}
async function show() {
  const request = ++generation
  busy.value = true
  try {
    const result = await reveal(props.invoice)
    if (request === generation && !document.hidden) {
      token.value = result.token
      message.value = ''
    }
  } catch {
    if (request === generation)
      message.value = 'Token belum bisa dibuka. Periksa kembali akses invoice.'
  } finally {
    if (request === generation) busy.value = false
  }
}
async function copy() {
  const request = generation
  try {
    await navigator.clipboard.writeText(token.value)
    if (request === generation) message.value = 'Token disalin.'
  } catch {
    if (request === generation)
      message.value = 'Pilih angka token untuk menyalin.'
  }
}
onMounted(() => {
  document.addEventListener('visibilitychange', hide)
  window.addEventListener('pagehide', hide)
  window.addEventListener('blur', hide)
  window.addEventListener('offline', hide)
})
onBeforeUnmount(() => {
  hide()
  document.removeEventListener('visibilitychange', hide)
  window.removeEventListener('pagehide', hide)
  window.removeEventListener('blur', hide)
  window.removeEventListener('offline', hide)
})
</script>
<template>
  <section class="notice stack">
    <h2>Token listrik</h2>
    <template v-if="token"
      ><strong class="digits">{{ token.match(/.{4}/g)?.join(' ') }}</strong>
      <div class="pair">
        <UButton @click="copy">Salin token</UButton
        ><UButton variant="outline" @click="hide">Sembunyikan</UButton>
      </div></template
    >
    <UButton v-else :loading="busy" @click="show">Lihat token</UButton>
    <p v-if="message" role="status">{{ message }}</p>
  </section>
</template>
<style scoped>
.digits {
  font: 700 clamp(16px, 4vw, 24px)/1.6 monospace;
  user-select: all;
}
</style>
