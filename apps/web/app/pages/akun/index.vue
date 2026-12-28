<script setup lang="ts">
const { customer, post, refreshCustomer } = useCustomer()
const route = useRoute()
const actions = {
  login: ['Masuk ke akun', 'Masuk'],
  register: ['Daftar akun', 'Kirim kode verifikasi'],
  verify: ['Verifikasi email', 'Aktifkan akun'],
  forgot: ['Lupa kata sandi', 'Kirim kode pemulihan'],
  reset: ['Atur ulang kata sandi', 'Simpan kata sandi'],
}
type Mode = keyof typeof actions
const mode = ref<Mode>(route.query.daftar ? 'register' : 'login')
const email = ref(''),
  password = ref(''),
  code = ref(''),
  busy = ref(false)
const message = ref(
  route.query.batal
    ? 'Masuk dengan Google dibatalkan atau gagal. Coba lagi atau gunakan email.'
    : '',
)
const confirming = computed(
  () => mode.value === 'verify' || mode.value === 'reset',
)
function switchMode(next: Mode) {
  mode.value = next
  code.value = password.value = message.value = ''
}
async function submit(action: string) {
  if (busy.value) return
  busy.value = true
  message.value = ''
  try {
    if (action === 'email-updates') {
      await post('customer/email-updates', {
        accountId: customer.value?.id,
        enabled: !customer.value?.emailUpdates,
      })
      await refreshCustomer()
      message.value = 'Pilihan notifikasi disimpan.'
      return
    }
    if (action === 'google/start') {
      const { url } = await post<{ url: string }>(
        'customer/google/start',
        customer.value?.id
          ? { accountId: customer.value.id, password: password.value }
          : {},
      )
      location.assign(url)
      return
    }
    const body =
      action === 'logout'
        ? {}
        : action === 'google/unlink'
          ? { accountId: customer.value?.id, password: password.value }
          : confirming.value
            ? { code: code.value, password: password.value }
            : action === 'login'
              ? { email: email.value, password: password.value }
              : { email: email.value }
    await post('customer/' + action, body)
    if (action === 'register' || action === 'forgot') {
      switchMode(action === 'register' ? 'verify' : 'reset')
      message.value = 'Periksa email dan folder spam. Gunakan kode terbaru.'
    } else if (confirming.value) {
      switchMode('login')
      message.value =
        action === 'verify'
          ? 'Email terverifikasi. Silakan masuk.'
          : 'Kata sandi diubah. Silakan masuk kembali.'
    } else location.replace('/akun')
  } catch (e) {
    message.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <section class="narrow stack">
    <article v-if="customer?.id" class="panel stack">
      <h1>Akun saya</h1>
      <strong>{{ customer.email }}</strong>
      <NuxtLink to="/riwayat">Riwayat dan klaim pesanan tamu</NuxtLink>
      <NuxtLink to="/akun/loyalitas">Manfaat member dan undangan</NuxtLink>
      <NuxtLink to="/favorit">Produk favorit</NuxtLink>
      <NuxtLink to="/#produk">Kelola tujuan di halaman produk</NuxtLink>
      <div>
        <h2>Notifikasi transaksi</h2>
        <p>
          Kirim kabar pembayaran, pengiriman dan pengembalian dana ke
          {{ customer.email }} melalui Mailketing.
        </p>
        <p v-if="customer.emailFailed" role="alert">
          Pengiriman gagal berulang kali. Notifikasi dijeda. Periksa alamat
          email sebelum mengaktifkannya kembali.
        </p>
        <UButton
          variant="outline"
          :disabled="busy"
          @click="submit('email-updates')"
          >{{
            customer.emailUpdates
              ? 'Matikan notifikasi email'
              : 'Aktifkan notifikasi email'
          }}</UButton
        >
      </div>
      <template v-if="customer.googleEnabled || customer.linked">
        <h2>{{ customer.linked ? 'Google tertaut' : 'Tautkan Google' }}</h2>
        <form
          v-if="customer.hasPassword"
          @submit.prevent="
            submit(customer.linked ? 'google/unlink' : 'google/start')
          "
        >
          <label
            >Konfirmasi kata sandi<UInput
              v-model="password"
              type="password"
              autocomplete="current-password"
              required
              maxlength="128"
          /></label>
          <UButton type="submit" :loading="busy">{{
            customer.linked ? 'Lepas Google' : 'Tautkan Google'
          }}</UButton>
        </form>
        <p v-else>
          Google adalah satu-satunya cara masuk. Untuk menambah kata sandi,
          keluar lalu pilih Lupa kata sandi dengan email akun ini.
        </p>
      </template>
      <UButton variant="outline" :loading="busy" @click="submit('logout')"
        >Keluar dari akun</UButton
      >
    </article>
    <article v-else class="panel stack">
      <h1>{{ actions[mode][0] }}</h1>
      <p v-if="mode === 'register'">
        Lihat pesanan di perangkat lain. Pesanan tamu tetap terpisah sampai Anda
        memilih untuk mengklaimnya.
      </p>
      <form @submit.prevent="submit(mode)">
        <label v-if="!confirming"
          >Email pelanggan<UInput
            v-model.trim="email"
            type="email"
            maxlength="254"
            autocomplete="username"
            required
        /></label>
        <template v-else>
          <p>{{ email }}</p>
          <label
            >Kode email<UInput
              v-model.trim="code"
              autocomplete="one-time-code"
              required
              pattern="[a-f0-9]{32}"
              maxlength="32"
          /></label>
          <label
            >Kata sandi baru<UInput
              v-model="password"
              type="password"
              autocomplete="new-password"
              minlength="12"
              maxlength="128"
              required
          /></label>
          <p>Gunakan 12–128 karakter.</p>
        </template>
        <label v-if="mode === 'login'"
          >Kata sandi pelanggan<UInput
            v-model="password"
            type="password"
            autocomplete="current-password"
            maxlength="128"
            required
        /></label>
        <UButton block type="submit" :loading="busy">{{
          actions[mode][1]
        }}</UButton>
      </form>
      <template v-if="mode === 'login'">
        <UButton
          v-if="customer?.googleEnabled"
          block
          variant="outline"
          :disabled="busy"
          @click="submit('google/start')"
          >Masuk dengan Google</UButton
        >
        <div class="pair">
          <UButton
            variant="link"
            :disabled="busy"
            @click="switchMode('register')"
            >Daftar</UButton
          >
          <UButton variant="link" :disabled="busy" @click="switchMode('forgot')"
            >Lupa kata sandi</UButton
          >
        </div>
      </template>
      <template v-else>
        <UButton
          v-if="confirming"
          variant="link"
          :disabled="busy"
          @click="switchMode(mode === 'verify' ? 'register' : 'forgot')"
          >Minta kode baru</UButton
        >
        <UButton variant="link" :disabled="busy" @click="switchMode('login')"
          >Kembali ke halaman masuk</UButton
        >
      </template>
      <NuxtLink to="/#produk">Lanjut belanja sebagai tamu</NuxtLink>
    </article>
    <p role="status" v-if="message" class="notice">{{ message }}</p>
  </section>
</template>
