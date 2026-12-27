<script setup lang="ts">
definePageMeta({ key: (route) => route.path })
const slug = useRoute().params.slug
const content = useContent()
const article = computed(() =>
  content.value.articles.find((a) => a.slug === slug),
)
if (!article.value)
  throw createError({
    statusCode: 404,
    statusMessage: 'Artikel tidak ditemukan',
  })
useHead(() => ({
  title: (article.value?.title || 'Blog') + ' · ' + content.value.name,
}))
</script>
<template>
  <article v-if="article" class="narrow stack reading">
    <NuxtLink to="/#blog">← Kembali ke blog</NuxtLink>
    <StoreImage :file="article.file" fallback="blog-0.webp" />
    <h1>{{ article.title }}</h1>
    <p v-for="(text, i) in article.body.split(/\n+/)" :key="i">{{ text }}</p>
    <div class="pair">
      <NuxtLink to="/#produk">Lihat produk</NuxtLink
      ><NuxtLink to="/bantuan">Bantuan toko</NuxtLink>
    </div>
  </article>
  <p v-else class="empty">Artikel ini sudah tidak tersedia.</p>
</template>
