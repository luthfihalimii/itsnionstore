<script setup lang="ts">
interface Policy {
  available: boolean
  version: number
  enabled: boolean
  daily: number
  perRefund: number
  spent: string
}
const { api } = useAdmin()
const { data, error, busy, load } = useList<Policy>(() => 'auto-refund')
const note = ref(''),
  saving = ref(false)
async function save() {
  if (!data.value || saving.value) return
  const { version, enabled, daily, perRefund } = data.value
  saving.value = true
  note.value = ''
  try {
    await api('auto-refund', { version, enabled, daily, perRefund })
    note.value = 'Pengaturan refund disimpan.'
    await load()
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <p v-if="error" role="alert">{{ error }}</p>
  <UButton v-if="error && !data" variant="outline" :loading="busy" @click="load"
    >Muat ulang batas</UButton
  >
  <form v-if="data?.available" class="panel stack" @submit.prevent="save">
    <h2>Refund otomatis · QRIS DOKU simulasi</h2>
    <p>
      Hanya untuk GAME170 tunggal dengan penolakan final sebelum pengiriman dan
      debit. Kasus lain ditinjau manual. Menonaktifkan fitur tetap mengizinkan
      pemeriksaan refund yang sudah diajukan.
    </p>
    <label
      ><input v-model="data.enabled" type="checkbox" /> Aktifkan refund
      otomatis</label
    >
    <div class="split">
      <label
        >Batas per refund (Rp)<input
          v-model.number="data.perRefund"
          type="number"
          required
          min="1"
          max="500000"
      /></label>
      <label
        >Batas harian (Rp)<input
          v-model.number="data.daily"
          type="number"
          required
          :min="data.perRefund"
          max="5000000"
      /></label>
    </div>
    <p>
      Diajukan hari ini · {{ rp(data.spent) }} · Dihitung sejak pukul 00.00 WIB
    </p>
    <div class="pair">
      <UButton type="submit" :disabled="busy || !!error" :loading="saving"
        >Simpan pengaturan refund</UButton
      ><UButton variant="outline" :disabled="saving" @click="load"
        >Muat ulang batas</UButton
      >
    </div>
    <p v-if="note" role="status">{{ note }}</p>
  </form>
</template>
