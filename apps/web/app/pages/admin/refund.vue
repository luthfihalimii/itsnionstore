<script setup lang="ts">
interface Item {
  amount: string | null
  id: string
  status: string
  requested: string
  channel: string
  receipt: { amount: string; payment: { order: { invoice: string } } }
}
const { data, error } = useList<Item[]>(() => 'refunds')
</script>
<template>
  <h1>Refund terbuka</h1>
  <AutoRefund />
  <p v-if="error" role="alert">{{ error }}</p>
  <section v-if="data" class="panel">
    <p v-if="!data.length">Tidak ada pengembalian yang menunggu.</p>
    <article v-for="r in data" :key="r.id" class="line">
      <NuxtLink :to="'/admin/pesanan/' + r.receipt.payment.order.invoice">{{
        r.receipt.payment.order.invoice
      }}</NuxtLink><strong>{{ rp(r.amount ?? r.receipt.amount) }}</strong
      ><span>{{ r.channel }} · {{ labels[r.status] }}</span>
      <p>{{ wib(r.requested) }}</p>
    </article>
  </section>
</template>
