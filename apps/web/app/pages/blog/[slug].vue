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
  <ArticleBody v-if="article" :article="article" />
  <p v-else class="empty">Artikel ini sudah tidak tersedia.</p>
</template>
