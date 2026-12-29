<script setup lang="ts">
defineProps<{ article: StoreContent['articles'][number]; preview?: boolean }>()
</script>
<template>
  <article class="narrow stack reading">
    <NuxtLink v-if="!preview" to="/#blog">← Kembali ke blog</NuxtLink>
    <StoreImage
      v-if="article.file"
      :file="article.file"
      fallback="blog-0.webp"
    />
    <small>{{ article.tag }}</small>
    <component :is="preview ? 'h3' : 'h1'">{{ article.title }}</component>
    <p v-for="(text, i) in article.body.split(/\n+/)" :key="i">{{ text }}</p>
    <p v-if="preview">Tautan ke {{ article.productSlug || 'katalog' }}</p>
    <div v-else class="pair">
      <NuxtLink
        v-if="article.productSlug"
        :to="'/produk/' + article.productSlug"
        >Lihat produk terkait</NuxtLink
      >
      <NuxtLink v-else to="/#produk">Lihat produk</NuxtLink>
      <NuxtLink to="/bantuan">Bantuan toko</NuxtLink>
    </div>
  </article>
</template>
