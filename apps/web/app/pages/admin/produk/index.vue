<script setup lang="ts">
import type { Catalog, Sku } from '@topup/shared'
const { api } = useAdmin()
const data = ref<Catalog>(),
  error = ref(''),
  query = ref(''),
  busy = ref(false),
  page = ref(1)
const pilot = computed(() =>
  data.value?.skus.find((s) => s.id === data.value?.offers?.[0]?.skuId),
)
const productNames = computed(
  () => new Map(data.value?.products.map((p) => [p.id, p.name])),
)
const filtered = computed(
  () =>
    data.value?.skus.filter((s) =>
      [
        s.name,
        s.code,
        s.brand,
        s.label,
        productNames.value.get(s.productId || ''),
      ]
        .join(' ')
        .toLowerCase()
        .includes(query.value.trim().toLowerCase()),
    ) || [],
)
watch(query, () => (page.value = 1))
const running = computed(() =>
  ['QUEUED', 'RUNNING'].includes(data.value?.sync?.state || ''),
)
let timer: ReturnType<typeof setTimeout>
let stopped = false
function retry() {
  error.value = ''
  load()
}
async function load() {
  clearTimeout(timer)
  try {
    data.value = await api<Catalog>('skus')
    page.value = Math.min(
      page.value,
      Math.ceil(filtered.value.length / 20) || 1,
    )
  } catch (e) {
    error.value = (e as Error).message
  }
  if (!stopped) timer = setTimeout(load, running.value ? 2500 : 30000)
}
async function act(s?: Sku) {
  busy.value = true
  error.value = ''
  try {
    if (s)
      await api(
        'skus/' + s.id,
        { active: !s.active, version: s.version },
        'PATCH',
      )
    else await api('catalog/sync', {})
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    await load()
    busy.value = false
  }
}
onMounted(load)
onUnmounted(() => {
  stopped = true
  clearTimeout(timer)
})
</script>
<template>
  <div class="heading">
    <h1>Produk dan nominal</h1>
    <NuxtLink to="/admin/supplier">Pantau supplier</NuxtLink>
    <UButton to="/admin/produk/baru">Susun produk</UButton>
  </div>
  <p v-if="error" role="alert">
    {{ error }}
    <UButton variant="link" @click="retry">Muat ulang</UButton>
  </p>
  <template v-if="data">
    <section class="panel heading">
      <div>
        <h2>Katalog DigiFlazz {{ data.fixture ? '· Simulasi' : '' }}</h2>
        <p>Sinkron terakhir {{ wib(data.balance.catalogAt) }}</p>
        <p v-if="running" role="status">Menyinkronkan katalog…</p>
        <p v-else-if="data.sync?.state === 'FAILED'" role="alert">
          ⚠ Sinkronisasi gagal. Data terakhir tetap ditampilkan.
        </p>
        <p v-else-if="data.sync?.result" role="status">
          {{ data.sync.result.added }} baru ·
          {{ data.sync.result.changed }} berubah ·
          {{ data.sync.result.problems }} bermasalah
        </p>
        <p v-if="!data.balance.catalogValid" role="alert">
          ⚠ Katalog belum diperbarui. Penjualan ditahan.
        </p>
      </div>
      <UButton variant="outline" :disabled="busy || running" @click="act()"
        >Sinkronkan</UButton
      >
    </section>
    <SupplierDeposits
      v-if="data.localPayments && data.balance.secondary"
      :balance="data.balance"
      @refresh="load"
    />
    <SupplierOffers
      v-if="data.localPayments && pilot"
      :key="pilot.version"
      :sku="pilot"
      :offers="data.offers"
      :balance="data.balance"
      :disabled="busy || running"
      @refresh="load"
    />
    <div class="heading">
      <h2>SKU supplier ({{ filtered.length }})</h2>
      <UInput
        v-model="query"
        aria-label="Cari SKU"
        type="search"
        placeholder="Cari nama atau kode SKU"
      />
    </div>
    <div class="panel inventory">
      <div class="line titles">
        <strong>Nama supplier</strong><strong>Harga</strong
        ><strong>Aktif di toko</strong><strong>Bisa dibeli</strong>
      </div>
      <article
        v-for="s in filtered.slice((page - 1) * 20, page * 20)"
        :key="s.id"
        class="line"
      >
        <div>
          <strong>{{ s.name }}</strong>
          <p v-if="s.productId" class="accent">
            {{ productNames.get(s.productId) }} · {{ s.label }}
          </p>
          <p>{{ s.code }} · {{ s.brand }} · {{ s.category }}</p>
          <p>
            Buyer {{ s.buyer ? 'aktif' : 'mati' }} · Seller
            {{ s.seller ? 'aktif' : 'mati' }} · Stok
            {{ s.stock ?? 'tanpa batas' }}
          </p>
          <NuxtLink
            :to="'/admin/produk/' + (s.productId || 'baru?sku=' + s.id)"
            >{{
              s.productId ? 'Edit produk dan harga' : 'Petakan SKU'
            }}</NuxtLink
          >
        </div>
        <div>
          <strong>Jual {{ rp(s.price.total) }}</strong>
          <p>Modal {{ rp(s.cost) }}</p>
          <p v-if="s.autoMargin || s.failRate" class="accent">
            {{
              [s.autoMargin && 'Harga dinamis', s.failRate && 'Pantau gangguan']
                .filter(Boolean)
                .join(' · ')
            }}
          </p>
        </div>
        <div>
          <USwitch
            :model-value="s.active"
            :label="s.active ? 'Aktif' : 'Nonaktif'"
            :aria-label="'Aktif di toko ' + s.code"
            :disabled="busy || (!s.active && s.reasons.length > 1)"
            @update:model-value="act(s)"
          />
        </div>
        <div>
          <strong :class="s.available ? 'ok' : 'hold'">{{
            s.available ? '✓ Bisa dibeli' : '⊘ Tidak bisa dibeli'
          }}</strong>
          <p>{{ s.reasons.join(' · ') }}</p>
        </div>
      </article>
      <p v-if="!filtered.length">
        {{
          query
            ? 'SKU tidak ditemukan.'
            : 'Belum ada SKU. Sinkronkan katalog untuk mulai.'
        }}
      </p>
    </div>
    <div v-if="filtered.length > 20" class="heading">
      <UButton :disabled="page === 1" @click="page--">Sebelumnya</UButton
      >{{ page
      }}<UButton :disabled="page * 20 >= filtered.length" @click="page++"
        >Berikutnya</UButton
      >
    </div>
  </template>
</template>
