<script setup lang="ts">
import type { Catalog, Sku } from '@topup/shared'
const props = defineProps<{
  sku: Sku
  balance: Catalog['balance']
  offers: Catalog['offers']
  disabled: boolean
}>()
const emit = defineEmits<{ refresh: [] }>()
const { api } = useAdmin()
const selected = ref(props.sku.supplier)
const enableOther = ref(props.offers.every((o) => o.enabled))
const enabled = (provider: string) =>
  provider === 'digiflazz'
    ? props.balance.enabled
    : props.balance.secondary?.enabled
const saving = ref(false)
const error = ref('')
async function save() {
  saving.value = true
  error.value = ''
  try {
    await api('catalog/supplier', {
      provider: selected.value,
      enableOther: enableOther.value,
      version: props.sku.version,
    })
    emit('refresh')
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <form class="panel grid gap-3" @submit.prevent="save">
    <div>
      <h2>Supplier GAME170 · Simulasi</h2>
      <p>
        Arena Demo · Pilihan supplier untuk pesanan baru. Harga jual mengikuti
        modal dan markup SKU. Pengiriman yang sudah dimulai tetap diperiksa
        dengan referensi asal.
      </p>
    </div>
    <fieldset :disabled="saving || disabled" class="grid gap-3 sm:grid-cols-2">
      <legend class="sr-only">Pilih supplier untuk pesanan baru</legend>
      <label
        v-for="o in offers"
        :key="o.provider"
        class="flex cursor-pointer items-start gap-3 rounded-xl border p-3"
      >
        <input
          v-model="selected"
          class="mt-1"
          type="radio"
          name="supplier"
          :value="o.provider"
          :disabled="!enabled(o.provider)"
        />
        <span>
          <strong
            >{{ o.provider === 'nusademo' ? 'Nusa Demo' : 'DigiFlazz' }} ·
            {{ rp(o.cost) }}</strong
          >
          <span class="block"
            >{{ o.code }} · {{ o.nominal }} koin · {{ o.region }} ·
            {{ o.mapping === 'ID_ZONE' ? 'ID pemain + zona' : o.mapping }}</span
          >
          <span class="block">{{
            !enabled(o.provider)
              ? 'Supplier nonaktif'
              : !o.enabled
                ? 'Nonaktif'
                : sku.supplier === o.provider
                  ? 'Sedang digunakan'
                  : 'Aktif'
          }}</span>
        </span>
      </label>
    </fieldset>
    <label
      ><input
        v-model="enableOther"
        type="checkbox"
        :disabled="saving || disabled"
      />
      Biarkan penawaran lain aktif</label
    >
    <p>
      Menyimpan pilihan mengembalikan GAME170 ke mode manual. Nusa Demo hanya
      melayani pesanan satu item.
    </p>
    <p v-if="sku.routePriority !== 'manual'" class="font-medium">
      Pesanan otomatis yang belum dikirim akan tertahan jika Anda menyimpan
      pilihan ini. Untuk melanjutkan, aktifkan kembali otomatisasi di Pantau
      supplier, lalu tutup kasus pemilihan supplier dengan bukti.
    </p>
    <p v-if="error" role="alert">{{ error }}</p>
    <div>
      <UButton
        type="submit"
        :loading="saving"
        :disabled="
          disabled ||
          !enabled(selected) ||
          (sku.routePriority === 'manual' &&
            selected === sku.supplier &&
            enableOther === offers.every((o) => o.enabled))
        "
        >Simpan pilihan supplier</UButton
      >
    </div>
  </form>
</template>
