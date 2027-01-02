<script setup lang="ts">
const route = useRoute()
const { data, error, busy } = useList<HistoryRow[]>(
  () => 'audit' + queryString(route.query),
)
</script>
<template>
  <h1>Jejak tindakan</h1>
  <p v-if="error" role="alert">{{ error }}</p>
  <div class="panel">
    <p v-if="route.query.importId">Impor #{{ route.query.importId }}</p>
    <p v-else>
      Hingga 200 tindakan terbaru · {{ route.query.target || 'Semua objek' }}
    </p>
    <NuxtLink
      v-if="route.query.target || route.query.importId"
      to="/admin/audit"
      >Semua tindakan</NuxtLink
    ><AuditList v-if="data && !busy && !error" :items="data" />
  </div>
</template>
