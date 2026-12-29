<script setup lang="ts">
import type { Listing, Ticket } from '@topup/shared'
const props = defineProps<{ category?: string }>()
const { get } = useStore()
const {
  favorites,
  toggle,
  error: favoriteError,
  customer,
  busy: saving,
} = useFavorites()
const suggestions = useState<Listing['products']>('suggestions', () => [])
const search = useState('search', () => '')
const saved = useState('listing', () => ({ category: '', page: 1, scroll: 0 }))
const returning = saved.value.category === (props.category || '')
const { data: initial } = await useAsyncData(
  'catalog:' + (props.category || ''),
  () =>
    get<Listing>(
      'products?' +
        new URLSearchParams({
          category: props.category || '',
          page: '1',
          q: '',
        }),
    ),
)
const page = ref(returning ? saved.value.page : 1),
  loading = ref(!initial.value),
  failed = ref(false),
  result = ref<Listing | undefined>(initial.value || undefined),
  recent = ref<Ticket>()
let sequence = 0,
  timer: ReturnType<typeof setTimeout>
async function load() {
  const id = ++sequence
  failed.value = false
  loading.value = true
  const params = new URLSearchParams({
    q: search.value.trim(),
    category: props.category || '',
    page: String(page.value),
  })
  try {
    const data = await get<Listing>('products?' + params)
    if (id === sequence) {
      result.value = data
      suggestions.value = search.value.trim() ? data.products.slice(0, 5) : []
    }
  } catch {
    if (id === sequence) failed.value = true
  } finally {
    if (id === sequence) loading.value = false
  }
}
watch(search, () => {
  suggestions.value = []
  sequence++
  page.value = 1
  loading.value = true
  clearTimeout(timer)
  timer = setTimeout(load, 200)
})
onMounted(async () => {
  window.addEventListener('online', load)
  if (!initial.value || search.value || page.value !== 1) await load()
  if (returning && saved.value.scroll) {
    await nextTick()
    window.scrollTo(0, saved.value.scroll)
  }
  try {
    recent.value = await get<Ticket>('orders/latest')
  } catch (e) {
    if ((e as { status?: number }).status !== 404) recentFailed.value = true
  }
})
const recentFailed = ref(false)
onBeforeRouteLeave((to) => {
  saved.value = {
    category: props.category || '',
    page: page.value,
    scroll: to.path.startsWith('/produk/') ? window.scrollY : 0,
  }
})
onUnmounted(() => {
  window.removeEventListener('online', load)
  clearTimeout(timer)
})
function turn(step: number) {
  page.value += step
  load()
}
</script>
<template>
  <div id="produk" class="browse">
    <h2>{{ search ? 'Hasil pencarian' : category || 'Produk Unggulan' }}</h2>
    <button v-if="search" @click="search = ''">Hapus pencarian</button>
    <div v-if="result?.categories.length" class="categories">
      <NuxtLink to="/">Semua</NuxtLink>
      <NuxtLink
        v-for="c in result?.categories"
        :key="c"
        :to="'/kategori/' + encodeURIComponent(c)"
        >{{ c }}</NuxtLink
      >
    </div>
  </div>
  <section v-if="recent" class="panel recent">
    <div>
      <h2>Pesanan terakhir</h2>
      <strong>{{ recent.product }}</strong>
      <p>{{ recent.invoice }} · {{ recent.destinationMasked }}</p>
      <p>
        {{ wib(recent.createdAt) }} · {{ rp(recent.total) }} ·
        {{ paymentLabel(recent) }}
      </p>
    </div>
    <UButton :to="'/invoice/' + recent.invoice" variant="outline"
      >Buka invoice</UButton
    >
  </section>
  <p v-else-if="recentFailed" role="alert">
    Pesanan terakhir belum bisa dimuat. Muat ulang halaman sebelum memesan lagi.
  </p>
  <div v-if="failed" role="alert">
    Katalog belum bisa dimuat.
    <UButton variant="link" @click="load">Coba lagi</UButton>
  </div>
  <div
    v-else-if="loading"
    class="tiles"
    aria-label="Memuat produk"
    aria-busy="true"
  >
    <USkeleton v-for="n in 4" :key="n" class="h-40" />
  </div>
  <template v-else-if="result">
    <p class="empty" v-if="!result.products.length" role="status">
      {{
        search
          ? 'Produk tidak ditemukan. Coba nama game atau operator lain.'
          : 'Belum ada produk yang dijual.'
      }}
    </p>
    <p v-else-if="result.products.every((p) => !p.minimum)" class="notice">
      Semua produk di halaman ini sedang gangguan.
    </p>
    <p v-if="favoriteError" role="status">{{ favoriteError }}</p>
    <div class="tiles">
      <div class="tile-wrap" v-for="p in result.products" :key="p.slug">
        <NuxtLink class="tile" :to="'/produk/' + p.slug">
          <StoreImage
            :file="productImage(p.icon, p.category, p.slug)"
            :fallback="cover(p.category, p.slug)"
          />
          <strong>{{ p.name }}</strong>
          <span v-if="p.minimum">Mulai {{ rp(p.minimum) }}</span
          ><span v-else class="hold">⊘ Sedang gangguan</span>
        </NuxtLink>
        <button
          class="heart"
          :disabled="saving || !customer"
          :aria-label="'Favorit ' + p.name"
          :aria-pressed="favorites.includes(p.slug)"
          @click="toggle(p.slug)"
        >
          {{ favorites.includes(p.slug) ? '♥' : '♡' }}
        </button>
      </div>
    </div>
    <div v-if="page > 1 || result.hasMore" class="heading">
      <UButton :disabled="page === 1" @click="turn(-1)">Sebelumnya</UButton
      >{{ page
      }}<UButton :disabled="!result.hasMore" @click="turn(1)"
        >Berikutnya</UButton
      >
    </div>
  </template>
</template>
