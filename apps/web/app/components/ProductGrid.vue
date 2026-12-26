<script setup lang="ts">
import type { Listing, Ticket } from '@topup/shared'
const props = defineProps<{ category?: string }>()
const { get } = useStore()
const search = useState('search', () => '')
const saved = useState('listing', () => ({ category: '', page: 1, scroll: 0 }))
const returning = saved.value.category === (props.category || '')
const page = ref(returning ? saved.value.page : 1),
  loading = ref(true),
  failed = ref(false),
  result = ref<Listing>(),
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
    if (id === sequence) result.value = data
  } catch {
    if (id === sequence) failed.value = true
  } finally {
    if (id === sequence) loading.value = false
  }
}
watch(search, () => {
  sequence++
  page.value = 1
  loading.value = true
  clearTimeout(timer)
  timer = setTimeout(load, 200)
})
onMounted(async () => {
  await load()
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
onUnmounted(() => clearTimeout(timer))
function turn(step: number) {
  page.value += step
  load()
}
</script>
<template>
  <div class="browse">
    <h1>{{ category || 'Pilih produk' }}</h1>
    <div class="finder">
      <UInput
        v-model="search"
        type="search"
        placeholder="Cari game atau operator"
        aria-label="Cari game atau operator"
        maxlength="80"
        size="xl"
      />
      <UButton v-if="search" variant="link" @click="search = ''"
        >Hapus pencarian</UButton
      >
    </div>
    <div class="categories">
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
    <p v-if="!result.products.length" role="status">
      {{
        search
          ? 'Produk tidak ditemukan. Coba nama game atau operator lain.'
          : 'Belum ada produk yang dijual.'
      }}
    </p>
    <p v-else-if="result.products.every((p) => !p.minimum)" class="notice">
      Semua produk di halaman ini sedang gangguan.
    </p>
    <div class="tiles">
      <NuxtLink
        v-for="p in result.products"
        :key="p.slug"
        class="tile"
        :to="'/produk/' + p.slug"
      >
        <span class="monogram" aria-hidden="true">{{ p.icon }}</span>
        <strong>{{ p.name }}</strong>
        <span v-if="p.minimum">Mulai {{ rp(p.minimum) }}</span
        ><span v-else class="hold">⊘ Sedang gangguan</span>
      </NuxtLink>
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
