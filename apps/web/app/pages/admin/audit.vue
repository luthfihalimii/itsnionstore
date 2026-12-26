<script setup lang="ts">
const route = useRoute()
const { data, error } = useList<HistoryRow[]>(
  () => 'audit' + queryString(route.query),
)
</script>
<template>
  <h1>Jejak tindakan</h1>
  <p v-if="error" role="alert">{{ error }}</p>
  <div class="panel">
    <p>
      Hingga 200 tindakan terbaru · {{ route.query.target || 'Semua objek' }}
    </p>
    <NuxtLink v-if="route.query.target" to="/admin/audit"
      >Semua tindakan</NuxtLink
    ><AuditList v-if="data" :items="data" />
  </div>
</template>
