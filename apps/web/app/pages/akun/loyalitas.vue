<script setup lang="ts">
import type { LoyaltyPolicy, Tier } from '../../composables/loyalty'
const { customer, post } = useCustomer()
const { get } = useStore()
const states = {
  WAITING: 'Menunggu pesanan pertama',
  PENDING: 'Dalam pemeriksaan',
  VALID: 'Sah',
  PAID: 'Dibayar',
  CANCELLED: 'Dibatalkan',
  CORRECTED: 'Koreksi setelah pembayaran',
}
const actions = {
  EARN: 'Diterima',
  USE: 'Ditukar',
  RETURN: 'Dikembalikan',
  REVERSE: 'Koreksi refund',
  EXPIRE: 'Kedaluwarsa',
}
type Currency = 'points' | 'cashback' | 'referral'
interface Dashboard {
  policy: LoyaltyPolicy
  tier: Tier
  count: number
  nextEvaluation: string
  prices: (Record<Tier, number> & { skuId: string; name: string })[]
  history: { id: number; tier: Tier; count: number; at: string }[]
  balances: Record<Currency, string>
  expiring: { kind: Currency; balance: string; expiresAt: string }[]
  entries: {
    id: number
    kind: Currency
    action: keyof typeof actions
    amount: string
    at: string
  }[]
  inviteCode: string
  canInvite: boolean
  invitation: {
    state: keyof typeof states
    minimum: number
    verifyAt: string | null
  } | null
  invites: { state: keyof typeof states; _count: number }[]
  campaign: string | null
  commissions: {
    commissionState: keyof typeof states
    _count: number
    _sum: { commission: string }
  }[]
}
const data = ref<Dashboard>(),
  busy = ref(false),
  error = ref(''),
  code = ref('')
const link = computed(() =>
  data.value?.campaign
    ? location.origin + '/?utm_campaign=' + data.value.campaign
    : '',
)
const next = computed(() => {
  const d = data.value
  return (
    d &&
    (['silver', 'gold', 'platinum'] as const).find((k) => d.count < d.policy[k])
  )
})
async function load() {
  try {
    data.value = await get<Dashboard>('customer/loyalty')
  } catch {
    error.value = 'Masuk kembali atau muat ulang untuk melihat manfaat Anda.'
  }
}
async function invite() {
  busy.value = true
  error.value = ''
  try {
    await post('customer/loyalty/invite', {
      accountId: customer.value?.id,
      code: code.value,
    })
    await load()
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
onMounted(load)
</script>
<template>
  <section class="narrow stack">
    <NuxtLink to="/akun">Kembali ke akun</NuxtLink>
    <h1>Manfaat member</h1>
    <p v-if="error" role="alert">{{ error }}</p>
    <template v-if="data">
      <article v-if="data.policy.enabled" class="panel stack">
        <h2>{{ tierNames[data.tier] }}</h2>
        <p>
          {{ data.count }} transaksi sukses bersih dalam
          {{ data.policy.period }} hari terakhir. Evaluasi berikutnya
          {{ wib(data.nextEvaluation) }}.
        </p>
        <template v-if="next">
          <progress
            class="w-full"
            :value="data.count"
            :max="data.policy[next]"
            :aria-label="'Progres ke ' + tierNames[next]"
          ></progress>
          <strong
            >{{ data.policy[next] - data.count }} transaksi lagi menuju
            {{ tierNames[next] }}</strong
          >
        </template>
        <strong v-else>Anda mencapai tingkat tertinggi.</strong>
        <details>
          <summary>Ambang dan manfaat tiap tingkat</summary>
          <p>
            Silver {{ data.policy.silver }} · Gold {{ data.policy.gold }} ·
            Platinum {{ data.policy.platinum }} transaksi
          </p>
          <p>
            Potongan sesuai produk dan ketersediaan saat checkout. Hanya satu
            potongan per pesanan.
          </p>
          <div v-for="p in data.prices" :key="p.skuId" class="record">
            <strong>{{ p.name }}</strong>
            <p v-for="(name, k) in tierNames" :key="k">
              {{ name }} · hemat {{ rp(String(p[k])) }}
            </p>
          </div>
        </details>
        <details>
          <summary>Riwayat tingkat</summary>
          <p v-for="row in data.history" :key="row.id">
            {{ wib(row.at) }} · {{ tierNames[row.tier] }} ·
            {{ row.count }} transaksi
          </p>
        </details>
      </article>
      <p v-else class="notice">Program member sedang tidak aktif.</p>
      <article class="panel stack">
        <h2>Saldo diskon</h2>
        <dl>
          <div v-for="(value, k) in data.balances" :key="k">
            <dt>{{ benefitNames[k] }}</dt>
            <dd>{{ k === 'points' ? value + ' poin' : rp(value) }}</dd>
          </div>
        </dl>
        <p>
          Satu poin senilai Rp1. Saldo tidak dapat dicairkan. Refund membatalkan
          manfaat, termasuk yang sudah ditukar. Saldo negatif mengurangi
          perolehan berikutnya.
        </p>
        <p v-if="data.policy.enabled">
          Maksimal {{ rp(String(data.policy.redeemCap)) }} per transaksi sesuai
          produk. Saldo dengan masa berlaku terpendek dipakai dahulu.
        </p>
        <p v-for="(lot, i) in data.expiring" :key="i">
          {{ benefitNames[lot.kind] }} · {{ rp(lot.balance) }} berlaku hingga
          {{ wib(lot.expiresAt) }}
        </p>
        <details>
          <summary>Riwayat saldo</summary>
          <p v-if="!data.entries.length">Belum ada perubahan saldo.</p>
          <div class="record" v-for="entry in data.entries" :key="entry.id">
            <strong
              >{{ benefitNames[entry.kind] }} · {{ actions[entry.action] }} ·
              {{ rp(entry.amount) }}</strong
            >
            <p>{{ wib(entry.at) }}</p>
          </div>
        </details>
      </article>
      <article class="panel stack">
        <h2>Undangan</h2>
        <p>Kode Anda</p>
        <strong class="break-all">{{ data.inviteCode }}</strong>
        <template v-if="data.policy.enabled && data.policy.referralReward">
          <p>
            Bagikan kode sebelum teman membuat pesanan pertama. Setelah invoice
            pertama minimal {{ rp(String(data.policy.referralMinimum)) }} sukses
            tanpa refund selama {{ data.policy.verificationDays }} hari, Anda
            menerima voucher diskon
            {{ rp(String(data.policy.referralReward)) }} untuk
            {{ data.policy.rewardDays }} hari. Invoice gagal atau kedaluwarsa
            membatalkan undangan.
          </p>
          <form v-if="data.canInvite" @submit.prevent="invite">
            <label
              >Kode dari teman<UInput
                v-model.trim="code"
                required
                maxlength="36"
            /></label>
            <p>Kode hanya dapat dipilih sekali.</p>
            <UButton type="submit" :loading="busy"
              >Gunakan kode undangan</UButton
            >
          </form>
        </template>
        <p v-if="data.invitation">
          Undangan yang Anda gunakan · {{ states[data.invitation.state] }} ·
          minimum {{ rp(String(data.invitation.minimum)) }}
          <span v-if="data.invitation.state === 'PENDING'"
            >sampai {{ wib(data.invitation.verifyAt) }}</span
          >
        </p>
        <p v-for="i in data.invites" :key="i.state">
          {{ i._count }} undangan terkirim · {{ states[i.state] }}
        </p>
      </article>
      <article class="panel stack" v-if="link || data.commissions.length">
        <h2>Afiliasi</h2>
        <template v-if="link && data.policy.enabled">
          <label>Tautan mitra<UInput readonly :model-value="link" /></label>
          <p class="break-all">{{ link }}</p>
          <p>
            Tautan kampanye terakhir di tab yang sama berlaku
            {{ data.policy.attributionDays }} hari. Komisi
            {{ data.policy.partnerBps }} bps dari total jika margin mencukupi,
            diverifikasi {{ data.policy.verificationDays }} hari setelah sukses.
            100 bps = 1%. Pembelian sendiri dan refund tidak memenuhi syarat.
          </p>
        </template>
        <p v-if="!data.commissions.length">Belum ada konversi.</p>
        <p v-for="row in data.commissions" :key="row.commissionState">
          {{ states[row.commissionState] }} · {{ row._count }} konversi ·
          {{ row.commissionState === 'CORRECTED' ? '−' : ''
          }}{{ rp(row._sum.commission) }}
        </p>
      </article>
    </template>
  </section>
</template>
