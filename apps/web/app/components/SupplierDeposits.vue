<script setup lang="ts">
import type { Balance } from '@topup/shared'
const props = defineProps<{ balance: Balance }>()
const emit = defineEmits<{ refresh: [] }>()
const { api } = useAdmin()
const busy = ref(false)
const message = ref('')
const error = ref('')
const accounts = computed(() =>
  props.balance.secondary
    ? [props.balance, props.balance.secondary]
    : [props.balance],
)
function name(account: Balance) {
  return account.supplier === 'nusademo' ? 'Nusa Demo' : 'DigiFlazz'
}
async function update(account: Balance, credit = false) {
  if (busy.value) return
  busy.value = true
  error.value = message.value = ''
  try {
    if (credit) {
      await api('catalog/demo-credit', { version: account.version })
      message.value = 'Saldo simulasi Nusa Demo bertambah Rp40.000.'
    } else {
      await api(
        'catalog/availability',
        {
          provider: account.supplier,
          enabled: !account.enabled,
          version: account.version,
        },
        'PATCH',
      )
      message.value =
        name(account) +
        (account.enabled
          ? ' dinonaktifkan untuk pesanan baru.'
          : ' aktif kembali.')
    }
    emit('refresh')
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <section class="panel stack">
    <div>
      <h2>Deposit supplier · Simulasi</h2>
      <p>
        Menonaktifkan supplier menghentikan pesanan baru untuk semua SKU yang
        menggunakannya. Pesanan lama tetap diproses.
      </p>
    </div>
    <div class="grid gap-4 md:grid-cols-2">
      <article
        v-for="account in accounts"
        :key="account.supplier"
        class="rounded-xl border p-4 stack"
      >
        <div class="heading">
          <h3>{{ name(account) }}</h3>
          <UBadge
            :color="account.enabled ? 'success' : 'neutral'"
            variant="subtle"
            >{{ account.enabled ? 'Aktif' : 'Nonaktif' }}</UBadge
          >
        </div>
        <div>
          <p>Saldo efektif</p>
          <strong class="text-xl tabular-nums">{{
            rp(account.effective)
          }}</strong>
        </div>
        <dl>
          <div>
            <dt>Deposit</dt>
            <dd>{{ rp(account.balance) }}</dd>
          </div>
          <div>
            <dt>Reservasi</dt>
            <dd>{{ rp(account.reserved) }}</dd>
          </div>
          <div>
            <dt>Debit tertunda</dt>
            <dd>{{ rp(account.debit) }}</dd>
          </div>
          <div>
            <dt>Cadangan toko</dt>
            <dd>{{ rp(account.buffer) }}</dd>
          </div>
        </dl>
        <p>Terakhir diperiksa {{ wib(account.observed) }}</p>
        <p v-if="!account.valid" role="alert">
          Saldo belum terverifikasi atau sudah usang. Pesanan baru ditahan.
        </p>
        <p v-else-if="account.low">Saldo mencapai ambang peringatan.</p>
        <div class="flex flex-wrap gap-2">
          <UButton
            :disabled="busy"
            variant="outline"
            :color="account.enabled ? 'neutral' : 'primary'"
            @click="update(account)"
            >{{ account.enabled ? 'Nonaktifkan' : 'Aktifkan' }}
            {{ name(account) }}</UButton
          >
          <UButton
            v-if="account.supplier === 'nusademo'"
            :disabled="busy || !account.valid"
            variant="soft"
            @click="update(account, true)"
            >Tambah Rp40.000 simulasi</UButton
          >
        </div>
      </article>
    </div>
    <p v-if="message" role="status">{{ message }}</p>
    <p v-if="error" role="alert">{{ error }}</p>
  </section>
</template>
