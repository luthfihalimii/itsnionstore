<script setup lang="ts">
import type { Card } from '@topup/shared'
const { favorites, toggle, error, customer, busy: saving } = useFavorites()
const { get } = useStore()
const items = ref<Record<string, Card>>({})
const page = ref(1),
  busy = ref(false)
const rows = computed(() =>
  favorites.value.slice((page.value - 1) * 12, page.value * 12),
)
watch(
  rows,
  async (slugs) => {
    if (!slugs.length && page.value > 1) {
      page.value--
      return
    }
    busy.value = true
    const results = await Promise.allSettled(
      slugs
        .filter((s) => !items.value[s])
        .map((s) => get<Card>('products/' + s)),
    )
    for (const r of results)
      if (r.status === 'fulfilled') items.value[r.value.slug] = r.value
    busy.value = false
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
          v-if="items[slug]?.minimum"
          class="tile"
          :to="'/produk/' + slug"
        >
          <StoreImage
            :file="productImage(items[slug]!.icon, items[slug]!.category, slug)"
            :fallback="cover(items[slug]!.category, slug)"
          />
          <strong>{{ items[slug]!.name }}</strong><span>{{
            rp(items[slug]!.minimum)
          }}</span></NuxtLink
        >
        <p v-else>{{ slug }} belum tersedia.</p>
        <UButton
          :disabled="saving || !customer"
          variant="outline"
          @click="toggle(slug)"
          >Hapus favorit</UButton
        >
      </div>
    </div>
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
