<script setup lang="ts">
const { recover } = useStore()
const code = ref(''),
  error = ref(''),
  busy = ref(false)
async function submit() {
  busy.value = true
  error.value = ''
  try {
    const result = await recover(code.value)
    code.value = ''
    await navigateTo('/invoice/' + result.invoice, { replace: true })
  } catch {
    error.value =
      'Akses belum pulih. Periksa kode dan koneksi, lalu coba lagi atau hubungi bantuan.'
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <section class="panel narrow stack">
    <h1>Pulihkan akses invoice</h1>
    <p>
      Gunakan kode dari bantuan resmi dalam 10 menit. Hanya invoice ini yang
      berpindah ke browser Anda.
    </p>
    <form @submit.prevent="submit">
      <label
        >Kode sekali pakai<UInput
          v-model.trim="code"
          required
          type="password"
          autocomplete="off"
          maxlength="32"
      /></label>
      <p v-if="error" role="alert">{{ error }}</p>
      <UButton type="submit" :loading="busy">Buka invoice saya</UButton>
    </form>
    <NuxtLink to="/bantuan">Hubungi bantuan</NuxtLink>
  </section>
</template>
