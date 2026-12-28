<script setup lang="ts">
const props = defineProps<{ file: string; fallback?: string; alt?: string }>()
const base = useRuntimeConfig().public.r2Url.replace(/\/+$/, '')
const local = ref(false)
const src = computed(() => {
  if (!props.file) return '/nion.svg'
  if (!local.value && base) return base + '/media/' + props.file
  if (/^(hero|blog-[0-2]|cover-[0-5])[.]webp$/.test(props.file))
    return '/media/' + props.file
  return props.fallback ? '/media/' + props.fallback : '/nion.svg'
})
const element = ref<HTMLImageElement>()
onMounted(() => {
  if (element.value?.complete && !element.value.naturalWidth) local.value = true
})
watch(
  () => props.file,
  () => {
    local.value = false
  },
)
</script>
<template>
  <img ref="element" :src="src" :alt="alt || ''" @error="local = true" />
</template>
