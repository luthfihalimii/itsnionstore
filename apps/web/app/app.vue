<script setup lang="ts">
import { siteOrigin } from '../shared/site'
const site = siteOrigin(useRuntimeConfig().public.siteUrl)
const { currentRoute: route } = useRouter()
trackCampaign()
const admin = computed(() => route.value.path.startsWith('/admin'))
const offline = useState('offline', () => false)
const preference = useState('theme', () => 'dark')
const systemLight = ref(false)
let scheme: MediaQueryList
function updateTheme() {
  systemLight.value = scheme.matches
}
function connection() {
  offline.value = !navigator.onLine
}
watch(preference, (value) => {
  try {
    localStorage.setItem('theme', value)
  } catch {
    /* Session only. */
  }
})
const content = useContent()
const baseURL = useRuntimeConfig().public.api.replace(/admin\/?$/, '')
useHead(() => ({
  htmlAttrs: {
    'data-theme':
      preference.value === 'system'
        ? systemLight.value
          ? 'light'
          : 'dark'
        : preference.value,
  },
  title:
    content.value.name +
    (admin.value ? ' · Admin' : ' · Top up game, pulsa dan data'),
  link: [
    ...(site && route.value.path === '/'
      ? [{ rel: 'canonical' as const, href: site + '/' }]
      : []),
    { rel: 'manifest', href: '/manifest.webmanifest' },
    { rel: 'apple-touch-icon', href: '/nion-192.png' },
    {
      rel: 'icon',
      href: content.value.favicon
        ? mediaUrl(content.value.favicon)
        : '/nion.svg',
    },
  ],
  meta: [
    {
      name: 'robots',
      content: site && route.value.path === '/' ? 'index,follow' : 'noindex',
    },
    ...(route.value.path === '/'
      ? [{ name: 'description', content: content.value.tagline }]
      : []),
    { name: 'referrer', content: 'no-referrer' },
  ],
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
  scheme = window.matchMedia('(prefers-color-scheme: light)')
  updateTheme()
  scheme.addEventListener('change', updateTheme)
  try {
    const saved = localStorage.getItem('theme')
    if (saved === 'light' || saved === 'dark' || saved === 'system')
      preference.value = saved
  } catch {
    /* Use default. */
  }
  connection()
  window.addEventListener('online', connection)
  window.addEventListener('offline', connection)
  if (!import.meta.dev && 'serviceWorker' in navigator && !admin.value)
    navigator.serviceWorker.register('/sw.js').catch(() => {
      console.warn('Halaman offline tidak tersedia.')
    })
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
  scheme.removeEventListener('change', updateTheme)
  window.removeEventListener('online', connection)
  window.removeEventListener('offline', connection)
  clearInterval(timer)
  clearInterval(contentTimer)
  document.removeEventListener('visibilitychange', updateContent)
  window.removeEventListener('pagehide', clear)
  window.removeEventListener('pageshow', check)
  document.removeEventListener('visibilitychange', check)
})
const visitorHeaders = useRequestEvent()?.context.visitorHeaders
const { data: published } = await useAsyncData('published', async () =>
  $fetch<{ data: StoreContent | null }>('content', {
    baseURL,
    headers: await visitorHeaders?.('content'),
    redirect: 'error',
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
        <NuxtLink to="/admin/pembayaran">Pembayaran</NuxtLink>
        <NuxtLink to="/admin/refund">Refund</NuxtLink>
        <NuxtLink to="/admin/status">Status layanan</NuxtLink>
        <NuxtLink to="/admin/toko">Pengaturan toko</NuxtLink>
        <NuxtLink to="/admin/loyalitas">Loyalitas</NuxtLink>
        <NuxtLink to="/">Lihat toko ↗</NuxtLink>
        <UButton variant="ghost" color="neutral" @click="logout"
          >Keluar</UButton
        >
      </nav>
    </header>
    <main :class="{ workspace: admin && !login && email }">
      <p v-if="offline" class="notice" role="status">
        Anda sedang offline. Harga dan status pesanan belum diperbarui. Periksa
        invoice sebelum membayar lagi.
      </p>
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
