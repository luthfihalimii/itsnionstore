<script setup lang="ts">
const props = defineProps<{
  slide: StoreContent['slides'][number]
  active: number
  preview?: boolean
}>()
const destination = computed(() => {
  const { to, campaign } = props.slide
  if (!campaign) return to
  const query = '?utm_campaign=' + encodeURIComponent(campaign)
  return to.startsWith('#') ? '/' + query + to : to + query
})
</script>
<template>
  <div class="hero">
    <StoreImage
      :key="active"
      :file="slide.file"
      :alt="slide.alt?.trim() || slide.title"
      fallback="hero.webp"
      fetchpriority="high"
      :class="{ alternate: active }"
    />
    <div class="pitch" aria-live="polite">
      <h1>
        {{ slide.title }}<br /><span>{{ slide.accent }}</span>
      </h1>
      <p>{{ slide.text }}</p>
      <a v-if="preview" class="hero-action" aria-disabled="true"
        >{{ slide.action }} <span aria-hidden="true">→</span></a
      >
      <NuxtLink v-else class="hero-action" :to="destination"
        >{{ slide.action }} <span aria-hidden="true">→</span></NuxtLink
      >
    </div>

    <slot />
  </div>
</template>
