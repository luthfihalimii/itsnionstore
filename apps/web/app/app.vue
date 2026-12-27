<script setup lang="ts">
const { currentRoute: route } = useRouter()
const admin = computed(() => route.value.path.startsWith('/admin'))
const content = useContent()
const baseURL = useRuntimeConfig().public.api.replace(/admin\/?$/, '')
useHead(() => ({
  title:
    content.value.name +
    (admin.value ? ' · Admin' : ' · Top up game, pulsa dan data'),
  link: [
    {
      rel: 'icon',
      href: content.value.favicon
        ? mediaUrl(content.value.favicon)
        : '/nion.svg',
    },
  ],
  meta: [{ name: 'referrer', content: 'no-referrer' }],
}))
const login = computed(() => route.value.path === '/admin/login')
const { email, api } = useAdmin()
const error = ref('')
let timer: ReturnType<typeof setInterval>
let contentTimer: ReturnType<typeof setInterval>
async function updateContent() {
  if (admin.value || document.hidden) return
  try {
    const result = await $fetch<{ data: StoreContent | null }>('content', {
      baseURL,
      retry: 0,
      timeout: 4000,
    })
    if (result.data) content.value = result.data
  } catch {
    /* Retain the last loaded public content until the next refresh. */
  }
}
async function check() {
  if (!admin.value || login.value || document.hidden) return
  try {
    email.value = (await api<{ email: string }>('me')).email
    error.value = ''
  } catch (e) {
    email.value = ''
    if (!login.value) error.value = (e as Error).message
  }
}
async function logout() {
  try {
    await api('auth/logout', {})
    email.value = ''
    await navigateTo('/admin/login', { replace: true })
  } catch {
    error.value = 'Gagal keluar. Periksa koneksi dan coba lagi.'
  }
}
function clear() {
  email.value = ''
}
onMounted(() => {
  check()
  timer = setInterval(check, 15000)
  contentTimer = setInterval(updateContent, 30000)
  document.addEventListener('visibilitychange', updateContent)
  window.addEventListener('pagehide', clear)
  window.addEventListener('pageshow', check)
  document.addEventListener('visibilitychange', check)
})
watch(
  () => route.value.path,
  () => {
    error.value = ''
    check()
  },
)
onUnmounted(() => {
  clearInterval(timer)
  clearInterval(contentTimer)
  document.removeEventListener('visibilitychange', updateContent)
  window.removeEventListener('pagehide', clear)
  window.removeEventListener('pageshow', check)
  document.removeEventListener('visibilitychange', check)
})
const { data: published } = await useAsyncData('published', () =>
  $fetch<{ data: StoreContent | null }>('content', {
    baseURL,
    timeout: 4000,
    retry: 0,
  }),
)
if (published.value?.data) content.value = published.value.data
else if (!published.value) {
  content.value.slides = []
  content.value.articles = []
}
</script>
<template>
  <UApp>
    <StoreNav v-if="!admin" />
    <header v-else-if="!login && email" class="sidebar">
      <nav>
        <strong>{{ content.name }}</strong><small>Panel toko</small>
        <NuxtLink to="/admin">Saldo</NuxtLink>
        <NuxtLink to="/admin/pesanan">Pesanan</NuxtLink
        ><NuxtLink to="/admin/kasus">Kasus</NuxtLink
        ><NuxtLink to="/admin/laporan">Laporan</NuxtLink
        ><NuxtLink to="/admin/produk">Produk</NuxtLink>
        <NuxtLink to="/admin/konten">Konten toko</NuxtLink>
        <NuxtLink to="/admin/toko">Pengaturan toko</NuxtLink>
        <NuxtLink to="/">Lihat toko ↗</NuxtLink>
        <UButton variant="ghost" color="neutral" @click="logout"
          >Keluar</UButton
        >
      </nav>
    </header>
    <main :class="{ workspace: admin && !login && email }">
      <SalesNotice v-if="!admin" />
      <p v-if="error && admin" role="alert">{{ error }}</p>
      <div v-if="!admin || login || email" :key="route.path" class="page-enter">
        <NuxtPage />
      </div>
      <p v-else-if="!error" role="status">Memeriksa sesi…</p>
      <UButton v-else @click="check">Coba lagi</UButton>
    </main>
    <StoreFooter v-if="!admin" />
  </UApp>
</template>
