<script setup lang="ts">
import type { Card } from '@topup/shared'
const { favorites, toggle, error, customer, busy: saving } = useFavorites()
const { get } = useStore()
const items = reactive(new Map<string, Card>())
const failed = ref(new Set<string>())
const retry = ref(0)
const page = ref(1)
const pending = ref(new Set<string>())
const rows = computed(() =>
  favorites.value.slice((page.value - 1) * 12, page.value * 12),
)
// Keep both slots across page changes. Aborting a fetch cannot stop its DB read.
const slots = [Promise.resolve(), Promise.resolve()]
const requests = new Set<AbortController>()
onScopeDispose(() => {
  for (const request of requests) request.abort()
})

async function readCard(slug: string) {
  const request = new AbortController()
  requests.add(request)
  const deadline = setTimeout(() => request.abort(), 8000)
  try {
    return await get<Card>('products/' + slug, undefined, request.signal)
  } finally {
    clearTimeout(deadline)
    requests.delete(request)
  }
}

watch(
  [rows, retry],
  ([slugs], _, onCleanup) => {
    if (!slugs.length && page.value > 1) {
      page.value--
      return
    }
    let stale = false
    onCleanup(() => {
      stale = true
    })
    failed.value.clear()
    pending.value = new Set(slugs.filter((slug) => !items.has(slug)))
    const queue = [...pending.value]
    async function load() {
      while (!stale && queue.length) {
        const slug = queue.shift()!
        for (let attempt = 0; attempt < 2; attempt++) {
          if (stale) return
          try {
            const card = await readCard(slug)
            if (stale) return
            items.set(slug, card)
            break
          } catch (error) {
            if (stale) return
            const status = (error as { status?: number }).status
            if (status === 429 && attempt === 0) {
              await new Promise((resolve) => setTimeout(resolve, 500))
              continue
            }
            if (status !== 404) failed.value.add(slug)
            break
          }
        }
        pending.value.delete(slug)
      }
    }
    slots.forEach((slot, index) => {
      slots[index] = slot.then(load)
    })
  },
  { immediate: true },
)
</script>
<template>
  <section class="stack">
    <h1>Produk favorit</h1>
    <p>
      {{
        error ||
        (customer?.id ? 'Tersimpan di akun Anda.' : 'Tersimpan di browser ini.')
      }}
    </p>
    <p class="empty" v-if="!favorites.length">
      Pilih ikon hati pada produk di katalog untuk menyimpannya di sini.
    </p>
    <div v-else class="tiles">
      <div v-for="slug in rows" :key="slug" class="stack">
        <USkeleton v-if="pending.has(slug)" class="h-44" />
        <NuxtLink
          v-else-if="items.get(slug)?.minimum"
          class="tile"
          :to="'/produk/' + slug"
        >
          <StoreImage
            :file="
              productImage(
                items.get(slug)!.icon,
                items.get(slug)!.category,
                slug,
              )
            "
            :fallback="cover(items.get(slug)!.category, slug)"
          />
          <strong>{{ items.get(slug)!.name }}</strong><span>{{
            rp(items.get(slug)!.minimum)
          }}</span></NuxtLink
        >
        <template v-else-if="failed.has(slug)">
          <NuxtLink :to="'/produk/' + slug">{{ slug }}</NuxtLink>
          <p role="status">Data produk gagal dimuat.</p>
        </template>
        <p v-else>{{ slug }} belum tersedia.</p>
        <UButton
          :disabled="saving || !customer"
          variant="outline"
          @click="toggle(slug)"
          >Hapus favorit</UButton
        >
      </div>
    </div>
    <UButton v-if="!pending.size && failed.size" @click="retry++"
      >Coba lagi</UButton
    >
    <div class="pair" v-if="favorites.length > 12">
      <UButton :disabled="page === 1" @click="page--">Sebelumnya</UButton
      >{{ page
      }}<UButton :disabled="page * 12 >= favorites.length" @click="page++"
        >Berikutnya</UButton
      >
    </div>
    <NuxtLink to="/#produk">Kembali ke katalog</NuxtLink>
  </section>
</template>
