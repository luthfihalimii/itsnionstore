<script setup lang="ts">
const token = defineModel<string>({ required: true })
const sitekey = useRuntimeConfig().public.turnstileSiteKey
const container = ref<HTMLDivElement>()
const failed = ref(false)
type Turnstile = {
  render: (element: HTMLElement, options: Record<string, unknown>) => string
  remove: (id: string) => void
}
const widget = () => (window as Window & { turnstile?: Turnstile }).turnstile
let id: string | undefined
function fail() {
  token.value = ''
  failed.value = true
}
function render() {
  if (!container.value || id !== undefined) return
  try {
    id = widget()?.render(container.value, {
      sitekey,
      action: 'admin_login',
      theme: 'dark',
      size: container.value.clientWidth < 300 ? 'compact' : 'flexible',
      callback: (value: string) => {
        token.value = value
        failed.value = false
      },
      'expired-callback': () => {
        token.value = ''
      },
      'error-callback': fail,
    })
    if (id === undefined) fail()
  } catch {
    fail()
  }
}
let script: HTMLScriptElement | undefined
onMounted(() => {
  if (!sitekey) return
  if (widget()) return render()
  script = document.createElement('script')
  script.src =
    'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
  script.onload = render
  script.onerror = fail
  document.head.append(script)
})
onBeforeUnmount(() => {
  if (id !== undefined) widget()?.remove(id)
  script?.remove()
  token.value = ''
})
</script>
<template>
  <p v-if="!sitekey" role="alert">
    Turnstile belum dikonfigurasi. Hubungi pengelola toko.
  </p>
  <div v-else ref="container" />
  <p v-if="failed" role="alert">
    Verifikasi gagal. Muat ulang halaman untuk mencoba lagi.
  </p>
</template>
