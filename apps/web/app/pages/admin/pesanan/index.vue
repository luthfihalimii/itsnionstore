<script setup lang="ts">
const route = useRoute()
const form = reactive({
  invoice: '',
  category: '',
  payment: '',
  delivery: '',
  filter: '',
  from: '',
  to: '',
})
watch(
  () => route.query,
  (q) => {
    for (const key of Object.keys(form) as (keyof typeof form)[])
      form[key] = String(q[key] || '')
  },
  { immediate: true },
)
interface Row {
  invoice: string
  product: string
  total: string
  destinationMasked: string
  paymentStatus: string
  fulfillmentStatus: string
  createdAt: string
  cases: { reason: string }[]
}
const { data, error, busy, load } = useList<{
  items: Row[]
  more: boolean
  page: number
}>(() => 'orders' + queryString(route.query))
function page(n: number) {
  return '/admin/pesanan' + queryString({ ...route.query, page: String(n) })
}
</script>
<template>
  <div class="heading">
    <h1>Pesanan</h1>
    <NuxtLink to="/admin/refund">Refund terbuka</NuxtLink>
  </div>
  <form
    class="panel"
    @submit.prevent="navigateTo('/admin/pesanan' + queryString(form))"
  >
    <div class="pair">
      <label>Nomor invoice<UInput v-model.trim="form.invoice" /></label
      ><label>Kategori<UInput v-model.trim="form.category" /></label>
      <label>Dibuat sejak (WIB)<UInput v-model="form.from" type="date" /></label
      ><label>Sampai (WIB)<UInput v-model="form.to" type="date" /></label>
    </div>
    <div class="pair">
      <label
        >Pembayaran<select v-model="form.payment">
          <option value="">Semua</option>
          <option
            v-for="s in ['PENDING', 'PAID', 'EXPIRED']"
            :key="s"
            :value="s"
          >
            {{ labels[s] }}
          </option>
        </select></label
      >
      <label
        >Pengiriman<select v-model="form.delivery">
          <option value="">Semua</option>
          <option
            v-for="s in [
              'WAITING_PAYMENT',
              'QUEUED',
              'PROCESSING',
              'SUCCESS',
              'FAILED',
              'PARTIAL',
              'CANCELLED',
            ]"
            :key="s"
            :value="s"
          >
            {{ labels[s] }}
          </option>
        </select></label
      >
      <label
        >Antrean<select v-model="form.filter">
          <option value="">Semua</option>
          <option value="pending">Dibayar, belum ada hasil</option>
          <option value="reserved">Saldo dicadangkan</option>
          <option value="cases">Kasus terbuka</option>
        </select></label
      >
    </div>
    <div class="pair">
      <UButton type="submit">Cari pesanan</UButton
      ><NuxtLink to="/admin/pesanan">Hapus filter</NuxtLink>
    </div>
  </form>
  <p v-if="error" role="alert">
    {{ error }} <UButton @click="load">Muat ulang</UButton>
  </p>
  <p v-else-if="busy">Mencari…</p>
  <section v-else-if="data" class="panel inventory">
    <p v-if="!data.items.length">Tidak ada pesanan yang cocok.</p>
    <article v-for="o in data.items" :key="o.invoice" class="line">
      <div>
        <NuxtLink
          :to="{ path: '/admin/pesanan/' + o.invoice, query: route.query }"
          >{{ o.invoice }}</NuxtLink
        >
        <p>{{ wib(o.createdAt) }}</p>
      </div>
      <div>
        {{ o.product }}
        <p>{{ o.destinationMasked }}</p>
      </div>
      <strong>{{ rp(o.total) }}</strong>
      <div>
        {{ labels[o.paymentStatus] }} · {{ labels[o.fulfillmentStatus] }}
        <p v-for="c in o.cases" :key="c.reason" class="hold">
          {{ labels[c.reason] || c.reason }}
        </p>
      </div>
    </article>
    <div class="pair">
      <NuxtLink v-if="data.page > 1" :to="page(data.page - 1)"
        >Sebelumnya</NuxtLink
      ><span>Halaman {{ data.page }}</span
      ><NuxtLink v-if="data.more" :to="page(data.page + 1)"
        >Berikutnya</NuxtLink
      >
    </div>
  </section>
</template>
