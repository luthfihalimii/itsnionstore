<script setup lang="ts">
defineProps<{ items: HistoryRow[] }>()
</script>
<template>
  <article v-for="a in items" :key="a.id" class="record">
    <strong>{{ labels[a.action] || a.action }}</strong>
    <p>{{ wib(a.at) }} · {{ a.actor }}</p>
    <p v-for="(value, key) in a.changes" :key="key">{{ key }} · {{ value }}</p>
    <NuxtLink :to="{ path: '/admin/audit', query: { target: a.target } }"
      >Riwayat {{ a.target.slice(-8) }}</NuxtLink
    >
  </article>
</template>
