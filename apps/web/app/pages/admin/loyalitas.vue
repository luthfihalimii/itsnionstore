<script setup lang="ts">
import type { LoyaltyPolicy, Tier } from '../../composables/loyalty'
const { api } = useAdmin()
const fields = {
  period: 'Periode evaluasi (hari)',
  silver: 'Silver (transaksi)',
  gold: 'Gold (transaksi)',
  platinum: 'Platinum (transaksi)',
  pointsBps: 'Poin (bps)',
  cashbackBps: 'Cashback (bps)',
  redeemCap: 'Batas tukar per invoice (Rp)',
  rewardDays: 'Masa berlaku kredit (hari)',
  referralMinimum: 'Minimum invoice pertama (Rp)',
  referralReward: 'Voucher pengundang (Rp)',
  verificationDays: 'Verifikasi voucher dan komisi (hari)',
  partnerBps: 'Komisi mitra (bps)',
  attributionDays: 'Masa atribusi mitra (hari)',
}
type Prices = Record<Tier, number>
interface Settings {
  policy: LoyaltyPolicy
  skus: {
    skuId: string
    code: string
    total: string
    memberPrice: Prices | null
  }[]
  partners: { code: string; approved: boolean; partnerCode: string }[]
  commissions: {
    id: string
    invoice: string
    campaign: string
    commission: string
    commissionState: string
    verifyAt: string
    paidCommissionAt: string | null
    cancelledCommissionAt: string | null
  }[]
}
const data = ref<Settings>(),
  skuId = ref(''),
  partnerCode = ref(''),
  busy = ref(false),
  notice = ref(''),
  error = ref('')
const sku = computed(() =>
  data.value?.skus.find((s) => s.skuId === skuId.value),
)
const discounts = ref<Prices>({ member: 0, silver: 0, gold: 0, platinum: 0 })
watch(sku, (s) => {
  discounts.value = {
    member: 0,
    silver: 0,
    gold: 0,
    platinum: 0,
    ...s?.memberPrice,
  }
})
async function load() {
  data.value = await api<Settings>('loyalty')
  if (!skuId.value) skuId.value = data.value.skus[0]?.skuId ?? ''
}
async function save(path: string, body: object) {
  if (busy.value) return
  busy.value = true
  notice.value = error.value = ''
  try {
    await api('loyalty/' + path, body)
    await load()
    notice.value = 'Perubahan tersimpan.'
    partnerCode.value = ''
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
function paid(orderId: string, value: string) {
  if (
    confirm(
      'Konfirmasi pembayaran komisi ' +
        rp(value) +
        ' di luar aplikasi sudah selesai?',
    )
  )
    save('paid', { orderId })
}
onMounted(() => load().catch((e) => (error.value = e.message)))
</script>
<template>
  <h1>Loyalitas</h1>
  <p v-if="error" role="alert">{{ error }}</p>
  <p v-if="notice" role="status">{{ notice }}</p>
  <template v-if="data">
    <form class="panel stack" @submit.prevent="save('policy', data.policy)">
      <h2>Program member</h2>
      <label class="check"
        ><input type="checkbox" v-model="data.policy.enabled" />Aktifkan
        program</label
      >
      <p>
        100 bps = 1%. Isi 0 untuk menonaktifkan perolehan. Ambang tingkat
        menghitung pengiriman sukses bersih dalam periode berjalan, mengikuti
        hari WIB.
      </p>
      <div class="split">
        <label v-for="(label, k) in fields" :key="k"
          >{{ label
          }}<UInput
            type="number"
            required
            min="0"
            step="1"
            v-model.number="data.policy[k]"
        /></label>
      </div>
      <p>
        Poin dan cashback hanya terbit pada harga normal jika margin mencukupi.
        Penukaran dan perolehan baru berhenti saat program dimatikan. Masa
        berlaku saldo tetap berjalan.
      </p>
      <UButton type="submit" :loading="busy">Simpan program</UButton>
    </form>
    <form
      v-if="sku"
      class="panel stack"
      @submit.prevent="
        save('price', { ...discounts, skuId, version: data.policy.version })
      "
    >
      <h2>Potongan member per SKU</h2>
      <label
        >Produk<select v-model="skuId">
          <option v-for="s in data.skus" :value="s.skuId" :key="s.skuId">
            {{ s.code }} · {{ rp(s.total) }}
          </option>
        </select></label
      >
      <p>
        Masukkan potongan dalam rupiah, dari terendah ke tertinggi. Isi semua
        dengan 0 untuk menghapus potongan.
      </p>
      <div class="split">
        <label v-for="(name, k) in tierNames" :key="k"
          >{{ name
          }}<UInput
            v-model.number="discounts[k]"
            type="number"
            required
            min="0"
            step="1"
        /></label>
      </div>
      <UButton type="submit" :loading="busy">Simpan potongan</UButton>
    </form>
    <section class="panel stack">
      <h2>Mitra afiliasi</h2>
      <form
        class="pair"
        @submit.prevent="save('partner', { partnerCode, approved: true })"
      >
        <label
          >Kode undangan akun mitra<UInput
            v-model.trim="partnerCode"
            required
            maxlength="36"
        /></label>
        <UButton type="submit" :loading="busy">Setujui mitra</UButton>
      </form>
      <div class="record stack" v-for="p in data.partners" :key="p.code">
        <strong>{{ p.code }} · {{ p.approved ? 'Aktif' : 'Nonaktif' }}</strong>
        <span class="break-all">{{ p.partnerCode }}</span>
        <UButton
          variant="outline"
          :disabled="busy"
          @click="
            save('partner', {
              partnerCode: p.partnerCode,
              approved: !p.approved,
            })
          "
          >{{ p.approved ? 'Nonaktifkan' : 'Aktifkan' }}</UButton
        >
      </div>
    </section>
    <section class="panel stack">
      <h2>Komisi dan koreksi</h2>
      <p>
        Pembayaran dilakukan secara manual. Catat hanya setelah bukti pembayaran
        diperiksa. Kurangi koreksi dari pembayaran berikutnya.
      </p>
      <p v-if="!data.commissions.length">Belum ada komisi sah atau koreksi.</p>
      <div v-for="c in data.commissions" :key="c.id" class="record stack">
        <strong>{{ c.campaign }} · {{ c.invoice }}</strong>
        <p v-if="c.commissionState === 'CORRECTED'">
          Koreksi −{{ rp(c.commission) }} pada
          {{ wib(c.cancelledCommissionAt) }} untuk pembayaran
          {{ wib(c.paidCommissionAt) }}
        </p>
        <template v-else
          ><p>{{ rp(c.commission) }} · sah sejak {{ wib(c.verifyAt) }}</p>
          <UButton
            variant="outline"
            :disabled="busy"
            @click="paid(c.id, c.commission)"
            >Catat sudah dibayar</UButton
          ></template
        >
      </div>
    </section>
  </template>
</template>
