<script setup lang="ts">
import type { Sku, Specification } from '@topup/shared'
const props = defineProps<{ sku: Sku }>()
const emit = defineEmits<{ saved: [sku: Sku] }>()
const { api } = useAdmin()
const pln = ['pln', 'token pln'].includes(props.sku.category.toLowerCase())
const plan = ['data', 'paket data'].includes(props.sku.category.toLowerCase())
const form = reactive<Specification>({
  ...(isVoucher(props.sku.category) ? {} : props.sku.spec),
  verified: false,
})
const error = ref(''),
  saved = ref(false),
  busy = ref(false)
async function save() {
  busy.value = true
  error.value = ''
  try {
    const spec = { ...form, prefixes: form.prefixes?.replaceAll(' ', '') }
    const updated = await api<Sku>(
      'skus/' + props.sku.id,
      { spec, version: props.sku.version },
      'PATCH',
    )
    emit('saved', updated)
    saved.value = true
    form.verified = false
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <form class="panel" @submit.prevent="save">
    <h2>{{ sku.brand }} · {{ sku.code }} · {{ sku.name }}</h2>
    <p v-if="sku.spec?.verifiedAt">
      Verifikasi terakhir {{ wib(sku.spec.verifiedAt) }}.
    </p>
    <p v-else>
      {{
        sku.active
          ? 'Nonaktifkan SKU untuk mengubah spesifikasi.'
          : sku.spec
            ? 'Spesifikasi sudah diverifikasi.'
            : 'Verifikasi sebelum aktivasi.'
      }}
    </p>
    <fieldset
      class="stack"
      :disabled="busy || sku.active"
      @input="saved = false"
    >
      <div v-if="pln" class="pair">
        <label
          >Jenis tujuan<select v-model="form.destination" required>
            <option disabled :value="undefined">Pilih jenis tujuan</option>
            <option>Nomor meter</option>
            <option>ID pelanggan</option>
          </select></label
        >
        <label
          >Jumlah digit tujuan<UInput
            type="number"
            min="5"
            max="32"
            required
            v-model.number="form.digits"
        /></label>
      </div>
      <p v-else-if="billCategories.includes(sku.category)">
        Periksa jenis layanan, penyedia dan izin simulasi tagihan. Gunakan nomor
        uji 10 digit.
      </p>
      <template v-else-if="isVoucher(sku.category)">
        <p>
          {{ sku.voucher?.terms || 'Ketentuan belum tersedia. Periksa SKU.' }}
        </p>
        <p v-if="sku.category === 'Voucher aplikasi'">
          Verifikasi ketersediaan dan izin distribusi simulasi berlaku 24 jam.
          Nonaktifkan SKU untuk memperbarui verifikasi.
        </p>
      </template>
      <label v-else
        >Awalan nomor operator, pisahkan dengan koma<UInput
          v-model="form.prefixes"
          placeholder="08…"
          required
      /></label>
      <template v-if="plan"
        ><div class="pair">
          <label
            >Kuota utama<UInput
              v-model.trim="form.quota"
              placeholder="5 GB"
              required /></label
          ><label
            >Masa aktif (hari)<UInput
              v-model.number="form.days"
              type="number"
              min="1"
              max="3660"
              required
          /></label>
        </div>
        <label
          >Bonus dan syarat bonus<UInput
            v-model.trim="form.bonus"
            required /></label
        ><label
          >Batas wilayah atau waktu<UInput
            v-model.trim="form.restrictions"
            required
        /></label>
        <p>
          Jika tidak ada batasan atau bonus, tulis “Tidak ada” setelah memeriksa
          ketentuan seller.
        </p></template
      >
      <label class="verify"
        ><input type="checkbox" v-model="form.verified" required />{{
          isVoucher(sku.category)
            ? 'Saya sudah memeriksa ketersediaan, izin distribusi simulasi dan syarat akun untuk wilayah ini.'
            : 'Saya sudah mencocokkan spesifikasi dan nominal dengan informasi seller.'
        }}</label
      >
      <UButton
        v-if="!sku.active"
        type="submit"
        :loading="busy"
        :disabled="!form.verified"
        >Simpan verifikasi</UButton
      >
    </fieldset>
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="saved" role="status">Verifikasi tersimpan.</p>
  </form>
</template>
