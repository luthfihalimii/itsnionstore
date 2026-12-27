<script setup lang="ts">
import type { Ticket } from '@topup/shared'
const { get } = useStore()
type Row = Pick<
  Ticket,
  | 'invoice'
  | 'product'
  | 'createdAt'
  | 'destinationMasked'
  | 'total'
  | 'paymentStatus'
  | 'fulfillmentStatus'
> & { refundStartedAt: string | null }
const page = ref(1)
const { data, status, refresh } = await useLazyAsyncData(
  'history',
  () =>
    get<{ items: Row[]; more: boolean }>('orders/history?page=' + page.value),
  { watch: [page] },
)
onUnmounted(() => clearNuxtData('history'))
function label(o: Row) {
  if (o.refundStartedAt) return 'Cek pengembalian dana'
  if (o.paymentStatus === 'EXPIRED') return 'Kedaluwarsa'
  if (o.paymentStatus === 'PENDING') return 'Menunggu pembayaran'
  return o.fulfillmentStatus === 'SUCCESS'
    ? 'Berhasil'
    : o.fulfillmentStatus === 'FAILED'
      ? 'Gagal'
      : 'Diproses'
}
</script>
<template>
  <section class="narrow stack">
    <h1>Riwayat transaksi</h1>
    <p>Hanya pesanan yang bisa dibuka dari sesi browser ini.</p>
    <USkeleton v-if="status === 'pending'" class="h-44" />
    <UButton v-else-if="status === 'error'" @click="refresh()"
      >Muat ulang riwayat</UButton
    >
    <template v-else-if="data">
      <p v-if="!data.items.length" class="empty">
        Belum ada pesanan di sesi ini.
      </p>
      <article v-for="o in data.items" :key="o.invoice" class="panel">
        <div class="pair">
          <strong>{{ o.product }}</strong
          ><strong>{{ rp(o.total) }}</strong>
        </div>
        <p>{{ o.destinationMasked }} · {{ wib(o.createdAt) }}</p>
        <div class="pair">
          <NuxtLink :to="'/invoice/' + o.invoice">{{ o.invoice }}</NuxtLink
          ><span>{{ label(o) }}</span>
        </div>
      </article>
      <div class="pair" v-if="page > 1 || data.more">
        <UButton :disabled="page === 1" @click="page--">Sebelumnya</UButton
        >{{ page
        }}<UButton :disabled="!data.more" @click="page++">Berikutnya</UButton>
      </div>
    </template>
    <NuxtLink to="/bantuan/pulihkan">Pulihkan akses invoice</NuxtLink>
  </section>
</template>
