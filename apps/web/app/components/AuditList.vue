<script setup lang="ts">
const props = defineProps<{ items: HistoryRow[] }>()
const { api, email } = useAdmin()
const current = ref<{
  id: number
  field: string
  text: string
  failed: boolean
}>()
const buttons: Record<string, string> = {
  reasonProtected: 'Buka catatan',
  noteProtected: 'Buka catatan',
  previousProtected: 'Buka revisi sebelumnya',
  revisionProtected: 'Buka revisi ini',
}
let request: AbortController | undefined
function close() {
  request?.abort()
  current.value = undefined
}
watch([() => props.items, email], close)
onMounted(() => window.addEventListener('pagehide', close))
onUnmounted(() => {
  close()
  window.removeEventListener('pagehide', close)
})
async function show(id: number, field: string) {
  const snapshot =
    field === 'previousProtected'
      ? 'previous'
      : field === 'revisionProtected'
        ? 'revision'
        : undefined
  close()
  request = new AbortController()
  const panel = reactive({ id, field, text: 'Memuat…', failed: false })
  current.value = panel
  try {
    const result = await api<{
      note: string | null
      summary?: string | null
      assignee?: string | null
    }>(
      `audit/${id}/note` + (snapshot ? '?snapshot=' + snapshot : ''),
      {},
      'POST',
      undefined,
      AbortSignal.any([request.signal, AbortSignal.timeout(8000)]),
    )
    panel.text = snapshot
      ? `Keputusan: ${result.summary || 'Belum ada'} · Petugas: ${result.assignee || '—'} · Catatan: ${result.note || '—'}`
      : result.note || '—'
  } catch {
    panel.failed = true
    panel.text = 'Catatan tidak dapat dibuka.'
  }
}
</script>
<template>
  <article v-for="a in items" :key="a.id" class="record">
    <strong>{{ labels[a.action] || a.action }}</strong>
    <p>{{ wib(a.at) }} · {{ a.actor }}</p>
    <p v-for="(value, key) in a.changes" :key="key">
      <template v-if="Object.hasOwn(buttons, key)">
        <UButton
          v-if="current?.id !== a.id || current.field !== key"
          variant="outline"
          @click="show(a.id, key)"
        >
          {{ buttons[key] }}
        </UButton>
        <template v-else>
          <span :role="current.failed ? 'alert' : 'status'">{{
            current.text
          }}</span>
          <UButton variant="link" @click="close">Tutup catatan</UButton>
        </template>
      </template>
      <template v-else-if="String(key).endsWith('Protected')">
        Catatan terenkripsi
      </template>
      <template v-else>{{ key }} · {{ value }}</template>
    </p>
    <NuxtLink :to="{ path: '/admin/audit', query: { target: a.target } }"
      >Riwayat {{ a.target.slice(-8) }}</NuxtLink
    >
  </article>
</template>
