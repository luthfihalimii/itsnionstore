<script setup lang="ts">
import type { Balance } from '@topup/shared'
const { api } = useAdmin()
interface Overview {
  at: string
  day: string
  balance: Balance
  pending: number
  aged: number
  refunds: number
  contribution: string | null
  estimated: boolean
  queue: {
    id: string
    reason: string
    assignee: string | null
    opened: string
    order: { invoice: string;product:string;total:string;paymentStatus:string;fulfillmentStatus:string } | null
  }[]
}
const overview = ref<Overview>()
const info = computed(() => overview.value?.balance)
const error = ref('')
async function load() {
  try {
    overview.value = await api<Overview>('overview')
    error.value = ''
  } catch (e) {
    error.value = (e as Error).message
  }
}
let timer: ReturnType<typeof setInterval>
onMounted(() => {
  load()
  timer = setInterval(load, 30000)
})
onUnmounted(() => clearInterval(timer))
</script>
<template>
  <div class="heading">
    <h1>Operasional toko {{ info?.fixture ? '· Simulasi' : '' }}</h1>
    <UButton to="/admin/produk">Kelola produk</UButton>
  </div>
  <p v-if="error" role="alert">{{ error }} Data belum diperbarui.</p>
  <template v-if="overview">
    <p>Diperbarui {{ wib(overview.at) }}</p>
    <dl class="panel">
      <div>
        <dt>
          <NuxtLink to="/admin/pesanan?filter=pending"
            >Dibayar, belum ada hasil</NuxtLink
          >
        </dt>
        <dd>{{ overview.pending }}</dd>
      </div>
      <div>
        <dt>
          <NuxtLink to="/admin/kasus?state=aged"
            >Kasus lebih dari 15 menit</NuxtLink
          >
        </dt>
        <dd>{{ overview.aged }}</dd>
      </div>
      <div>
        <dt><NuxtLink to="/admin/refund">Refund terbuka</NuxtLink></dt>
        <dd>{{ overview.refunds }}</dd>
      </div>
      <div>
        <dt>
          <NuxtLink
            :to="
              '/admin/laporan?metric=contribution&from=' +
              overview.day +
              '&to=' +
              overview.day
            "
            >Kontribusi hari ini
            {{ overview.estimated ? '· Estimasi' : '' }}</NuxtLink
          >
        </dt>
        <dd>{{ rp(overview.contribution) }}</dd>
      </div>
    </dl>
    <section class="panel">
      <h2>Kasus terlama</h2>
      <p v-if="!overview.queue.length">Tidak ada kasus terbuka.</p>
      <article v-for="c in overview.queue" :key="c.id" class="record">
        <NuxtLink :to="'/admin/kasus?id=' + c.id"
          >{{ labels[c.reason] || c.reason }} ·
          {{ c.order?.invoice || 'Tanpa invoice' }}</NuxtLink
        >
        <div v-if="c.order" class="pair"><strong>{{c.order.product}} · {{rp(c.order.total)}}</strong><span>{{labels[c.order.paymentStatus]}} · {{labels[c.order.fulfillmentStatus]}}</span></div>
 <p>{{Math.max(0,Math.floor((Date.parse(overview.at)-Date.parse(c.opened))/60000))}} menit · {{ c.assignee || 'Belum ditugaskan' }} · {{ wib(c.opened) }}</p>
      </article>
    </section>
  </template>
  <section v-if="info" class="panel split">
    <div>
      <h2>Saldo efektif</h2>
      <NuxtLink class="amount" to="/admin/pesanan?filter=reserved">{{
        rp(info.effective)
      }}</NuxtLink>
      <p>Terakhir diperiksa {{ wib(info.observed) }}</p>
      <p v-if="!info.valid" role="alert">
        ⚠ Saldo belum terverifikasi atau sudah usang. Penjualan ditahan.
      </p>
      <p v-else-if="info.low" role="alert">
        ⚠ Saldo mencapai ambang peringatan.
      </p>
      <UButton variant="link" @click="load">Perbarui tampilan</UButton>
    </div>
    <dl>
      <div>
        <dt>Saldo supplier</dt>
        <dd>{{ rp(info.balance) }}</dd>
      </div>
      <div>
        <dt>Cadangan pesanan</dt>
        <dd>{{ rp(info.reserved) }}</dd>
      </div>
      <div>
        <dt>Debit belum tercatat</dt>
        <dd>{{ rp(info.debit) }}</dd>
      </div>
      <div>
        <dt>Cadangan toko</dt>
        <dd>{{ rp(info.buffer) }}</dd>
      </div>
      <div>
        <dt>Ambang peringatan</dt>
        <dd>{{ rp(info.warning) }}</dd>
      </div>
    </dl>
  </section>
</template>

