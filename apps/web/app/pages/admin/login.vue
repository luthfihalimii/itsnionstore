<script setup lang="ts">
const { api, email } = useAdmin()
const route = useRoute()
const user = ref(''),
  password = ref(''),
  code = ref(''),
  mfa = ref(false),
  busy = ref(false),
  error = ref('')
function reset() {
  mfa.value = false
  error.value = ''
  code.value = ''
}
async function submit() {
  busy.value = true
  error.value = ''
  try {
    if (!mfa.value) {
      await api('auth/login', { email: user.value, password: password.value })
      password.value = ''
      mfa.value = true
      await nextTick()
      document.getElementById('otp')?.focus()
    } else {
      await api('auth/mfa', { code: code.value })
      email.value = (await api<{ email: string }>('me')).email
      const next = String(route.query.next || '')
      await navigateTo(
        /^\/admin(?:\/(?:produk|pesanan|kasus|laporan|refund|audit)(?:\/[A-Za-z0-9-]+)?)?$/.test(
          next,
        )
          ? next
          : '/admin',
        { replace: true },
      )
    }
  } catch (e) {
    error.value = (e as Error).message
    code.value = ''
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <section class="login panel">
    <p class="accent">Panel toko</p>
    <h1>{{ mfa ? 'Verifikasi masuk' : 'Masuk sebagai admin' }}</h1>
    <form @submit.prevent="submit">
      <template v-if="!mfa">
        <label
          >Email<UInput
            v-model="user"
            required
            type="email"
            autocomplete="username"
        /></label>
        <label
          >Kata sandi<UInput
            v-model="password"
            required
            type="password"
            autocomplete="current-password"
        /></label>
      </template>
      <label v-else
        >Kode 6 digit dari aplikasi autentikator<UInput
          id="otp"
          v-model="code"
          required
          autocomplete="one-time-code"
          inputmode="numeric"
          pattern="[0-9]{6}"
      /></label>
      <p v-if="error" role="alert">{{ error }}</p>
      <UButton type="submit" :loading="busy" block>{{
        mfa ? 'Verifikasi kode' : 'Lanjut'
      }}</UButton>
      <UButton v-if="mfa" variant="link" @click="reset">Masuk ulang</UButton>
    </form>
  </section>
</template>
