<script setup lang="ts">
import type { Card } from '@topup/shared'
const { favorites, toggle, error, customer, busy: saving } = useFavorites()
const { get } = useStore()
const items = reactive(new Map<string, Card>())
const failed = ref(new Set<string>())
const retry = ref(0)
const page = ref(1),
  busy = ref(false)
const rows = computed(() =>
  favorites.value.slice((page.value - 1) * 12, page.value * 12),
)
watch(
  [rows, retry],
  async ([slugs], _, onCleanup) => {
    if (!slugs.length && page.value > 1) {
      page.value--
      return
    }
    const controller = new AbortController()
    const { signal } = controller
    onCleanup(() => controller.abort())
    busy.value = true
    failed.value.clear()
    const pending = [...new Set(slugs.filter((slug) => !items.has(slug)))]
    async function load() {
      while (!signal.aborted && pending.length) {
        const slug = pending.shift()!
        for (let attempt = 0; attempt < 2; attempt++) {
          if (signal.aborted) return
          try {
            const card = await get<Card>(
              'products/' + slug,
              undefined,
              AbortSignal.any([signal, AbortSignal.timeout(8000)]),
            )
            if (!signal.aborted) items.set(slug, card)
            break
          } catch (error) {
            if (signal.aborted) return
            const status = (error as { status?: number }).status
            if (status === 429 && attempt === 0) {
              await new Promise((resolve) => setTimeout(resolve, 500))
              continue
            }
            if (status !== 404) failed.value.add(slug)
            break
          }
        }
      }
    }
    // Leave one of the three per-IP slots for other storefront reads.
    await Promise.all([load(), load()])
    if (!signal.aborted) busy.value = false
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
    <USkeleton v-else-if="busy" class="h-44" />
    <div v-else class="tiles">
      <div v-for="slug in rows" :key="slug" class="stack">
        <NuxtLink
          v-if="items.get(slug)?.minimum"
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
    <UButton v-if="!busy && failed.size" @click="retry++">Coba lagi</UButton>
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
