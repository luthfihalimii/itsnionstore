<script setup lang="ts">
import type { Card } from '@topup/shared'
const suggestions = useState<Card[]>('suggestions', () => [])
const show = ref(false)
const theme = useState('theme', () => 'dark')
const { refreshCustomer } = useCustomer()
const profileError = ref(false)
async function checkCustomer() {
  if (document.hidden) return
  try {
    await refreshCustomer()
    profileError.value = false
  } catch {
    profileError.value = true
  }
}
onMounted(() => {
  checkCustomer()
  document.addEventListener('visibilitychange', checkCustomer)
  window.addEventListener('pageshow', checkCustomer)
  window.addEventListener('online', checkCustomer)
})
onUnmounted(() => {
  document.removeEventListener('visibilitychange', checkCustomer)
  window.removeEventListener('pageshow', checkCustomer)
  window.removeEventListener('online', checkCustomer)
})
function switchTheme() {
  theme.value =
    document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
}
function moveFocus(event: KeyboardEvent) {
  if (!['ArrowUp', 'ArrowDown', 'Escape'].includes(event.key)) return
  const root = event.currentTarget as HTMLElement
  const fields = Array.from(root.querySelectorAll<HTMLElement>('input,a'))
  if (event.key === 'Escape') {
    fields[0]?.focus()
    show.value = false
    return
  }
  event.preventDefault()
  const index = fields.indexOf(event.target as HTMLElement)
  fields[
    (index + (event.key === 'ArrowDown' ? 1 : -1) + fields.length) %
      fields.length
  ]?.focus()
}
function leave(event: FocusEvent) {
  if (
    !(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node)
  )
    show.value = false
}
const content = useContent()

const route = useRoute()
const search = useState('search', () => '')
const { get } = useStore()
const busy = ref(false)
const error = ref(false)
async function latest() {
  busy.value = true
  error.value = false
  try {
    const order = await get<{ invoice: string }>('orders/latest')
    await navigateTo('/invoice/' + order.invoice)
  } catch (e) {
    if ((e as { status?: number }).status === 404)
      await navigateTo('/bantuan/pulihkan')
    else error.value = true
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <header>
    <nav class="store-nav">
      <NuxtLink class="brand" to="/" @click="search = ''"
        ><StoreImage :file="content.logo" width="36" height="36" /><template
          v-if="content.name === 'ItsNionStore'"
          >ItsNion<span>Store</span></template
        ><b v-else>{{ content.name }}</b></NuxtLink
      >
      <div class="nav-links">
        <NuxtLink
          to="/"
          :class="{ selected: route.path === '/' && route.hash !== '#blog' }"
          @click="search = ''"
          >Beranda</NuxtLink
        >
        <NuxtLink
          to="/#blog"
          :class="{
            selected: route.hash === '#blog' || route.path.startsWith('/blog/'),
          }"
          >Blog</NuxtLink
        >
        <NuxtLink
          to="/bantuan"
          :class="{ selected: route.path.startsWith('/bantuan') }"
          >Bantuan</NuxtLink
        >
        <NuxtLink to="/akun">Akun</NuxtLink>
        <NuxtLink to="/riwayat">Riwayat</NuxtLink
        ><NuxtLink to="/favorit" aria-label="Favorit">♡</NuxtLink
        ><button
          class="theme-switch"
          :aria-label="
            theme === 'system'
              ? 'Mengikuti sistem, ganti tema'
              : theme === 'dark'
                ? 'Mode terang'
                : 'Mode gelap'
          "
          @click="switchTheme"
        >
          {{ theme === 'system' ? '◐' : theme === 'dark' ? '☀' : '☾' }}
        </button>
      </div>
      <div
        v-if="route.path === '/' || route.path.startsWith('/kategori/')"
        class="finder"
        @keydown="moveFocus"
        @focusout="leave"
      >
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          aria-hidden="true"
        >
          <circle cx="10" cy="10" r="7" />
          <path d="m15 15 6 6" />
        </svg>
        <input
          v-model="search"
          @focus="show = true"
          @input="show = true"
          type="search"
          placeholder="Cari game atau operator"
          aria-label="Cari game atau operator"
          maxlength="80"
        />
        <div
          v-if="show && search.trim() && suggestions.length"
          class="suggest"
          aria-label="Saran produk"
        >
          <NuxtLink
            v-for="p in suggestions"
            :key="p.slug"
            :to="'/produk/' + p.slug"
            @click="show = false"
            >{{ p.name }}</NuxtLink
          >
        </div>
      </div>
      <button class="orders-link" :disabled="busy" @click="latest">
        <svg
          width="19"
          height="19"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.9"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="M5 2h14v20l-3.5-2-3.5 2-3.5-2L5 22zM8 8h8m-8 5h5" />
        </svg>
        Cek Pesanan
      </button>
      <p v-if="error" role="alert">Pesanan belum bisa dibuka. Coba lagi.</p>
      <p v-if="profileError" role="alert">
        Profil belum bisa dimuat.
        <button @click="checkCustomer">Muat ulang profil</button>
      </p>
    </nav>
  </header>
</template>
