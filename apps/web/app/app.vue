<script setup lang="ts">
const { currentRoute: route } = useRouter()
const admin = computed(() => route.value.path.startsWith('/admin'))
useHead(() => ({
  title: admin.value ? 'Panel toko' : 'Toko top-up',
  meta: [{ name: 'referrer', content: 'no-referrer' }],
}))
const login = computed(() => route.value.path === '/admin/login')
const { email, api } = useAdmin()
const error = ref('')
let timer: ReturnType<typeof setInterval>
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
  window.removeEventListener('pagehide', clear)
  window.removeEventListener('pageshow', check)
  document.removeEventListener('visibilitychange', check)
})
</script>
<template>
  <UApp>
    <header v-if="!admin">
      <nav class="store-nav">
        <NuxtLink class="brand" to="/">Toko top-up</NuxtLink
        ><NuxtLink to="/">Beranda</NuxtLink
        ><NuxtLink to="/bantuan">Bantuan</NuxtLink>
      </nav>
    </header>
    <header v-else-if="!login && email">
      <nav>
        <strong>Panel toko</strong>
        <NuxtLink to="/admin">Saldo</NuxtLink>
        <NuxtLink to="/admin/pesanan">Pesanan</NuxtLink
        ><NuxtLink to="/admin/kasus">Kasus</NuxtLink
        ><NuxtLink to="/admin/laporan">Laporan</NuxtLink
        ><NuxtLink to="/admin/produk">Produk</NuxtLink>
        <UButton variant="ghost" color="neutral" @click="logout"
          >Keluar</UButton
        >
      </nav>
    </header>
    <main>
      <SalesNotice v-if="!admin" />
      <p v-if="error && admin" role="alert">{{ error }}</p>
      <NuxtPage v-if="!admin || login || email" />
      <p v-else-if="!error" role="status">Memeriksa sesi…</p>
      <UButton v-else @click="check">Coba lagi</UButton>
    </main>
  </UApp>
</template>
