<script setup lang="ts">
import type { Catalog, Product, Sku } from '@topup/shared'
const route = useRoute(),
  { api } = useAdmin()
const id = String(route.params.id),
  existing = id !== 'baru'
const form = reactive<Omit<Product, 'version' | 'id'>>({
  name: '',
  slug: '',
  category: 'Game',
  aliases: [],
  icon: '',
  sort: 0,
  guide: '',
  mapping: 'ID',
  example: '',
  zone: '',
})
const aliases = ref(''),
  error = ref(''),
  busy = ref(false),
  loaded = ref(false)
let version: number | undefined
const items = ref<Sku[]>([]),
  choices = ref<Sku[]>([]),
  selected = ref('')
const available = computed(() =>
  items.value.filter((s) => !choices.value.some((item) => item.id === s.id)),
)
const active = computed(() => prices.value.some((s) => s.active))
const local = ref(false)
const prices = computed(() => items.value.filter((s) => s.productId === id))
const voucher = computed(() => isVoucher(form.category))
const destination = computed(
  () =>
    form.example +
    (form.mapping === 'ID'
      ? ''
      : (form.mapping === 'ID_PIPE_ZONE' ? '|' : '') + form.zone),
)
function add() {
  const sku = available.value.find((s) => s.id === selected.value)
  if (sku) {
    if (!choices.value.length && !existing) {
      const kind = sku.category.toLowerCase()
      form.category =
        isVoucher(sku.category) || billCategories.includes(sku.category)
          ? sku.category
          : kind === 'e-wallet'
            ? 'E-wallet'
            : kind === 'pulsa'
              ? 'Pulsa'
              : ['pln', 'token pln'].includes(kind)
                ? 'Token PLN'
                : ['data', 'paket data'].includes(kind)
                  ? 'Paket data'
                  : form.category
      if (form.category !== 'Game') form.mapping = 'ID'
    }
    choices.value.push({
      ...sku,
      label: billCategories.includes(sku.category)
        ? sku.brand
        : (sku.voucher?.nominal ?? sku.label),
    })
  }
  selected.value = ''
}
onMounted(async () => {
  try {
    const { skus, products, localPayments } = await api<Catalog>('skus')
    local.value = localPayments
    items.value = skus.filter((s) => !s.productId || s.productId === id)
    if (existing) {
      const current = products.find((p) => p.id === id)
      if (!current) throw Error('Produk tidak ditemukan.')
      const { id: _, version: v, ...rest } = current
      version = v
      Object.assign(form, rest)
      aliases.value = current.aliases.join(', ')
      choices.value = prices.value
        .map((s) => ({ ...s }))
        .sort((a, b) => a.sort - b.sort)
    } else {
      selected.value = String(route.query.sku || '')
      add()
    }
    loaded.value = true
  } catch (e) {
    error.value = (e as Error).message
  }
})
function updatePrice(sku: Sku, saved: Sku) {
  Object.assign(sku, saved)
  const item = choices.value.find((c) => c.id === sku.id)
  if (item) item.version = saved.version
}
const uploading = ref(false)
async function save() {
  if (uploading.value || busy.value) return
  busy.value = true
  error.value = ''
  try {
    const result = await api<Product>(
      existing ? 'products/' + id : 'products',
      {
        ...form,
        example: voucher.value ? '' : form.example,
        version,
        aliases: aliases.value
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        zone: form.mapping === 'ID' ? '' : form.zone,
        choices: choices.value.map(({ id, version, label }) => ({
          id,
          version,
          label,
        })),
      },
      existing ? 'PATCH' : 'POST',
    )
    if (existing) {
      version = result.version
      await navigateTo('/admin/produk')
    } else await navigateTo('/admin/produk/' + result.id, { replace: true })
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <NuxtLink to="/admin/produk">Kembali ke produk</NuxtLink>
  <h1>{{ existing ? 'Edit produk' : 'Susun produk' }}</h1>
  <p v-if="error" role="alert">{{ error }}</p>
  <template v-if="loaded">
    <p v-if="active" class="notice">
      Nonaktifkan semua SKU produk ini sebelum mengubah pemetaan.
    </p>
    <form class="panel" @submit.prevent="save">
      <fieldset :disabled="busy || active" class="split">
        <div class="stack">
          <h2>Detail produk</h2>
          <label
            >Nama produk<UInput v-model="form.name" required maxlength="80"
          /></label>
          <label
            >Slug halaman<UInput
              v-model="form.slug"
              required
              pattern="[a-z0-9]+(\x2d[a-z0-9]+)*"
              placeholder="arena-demo"
          /></label>
          <label
            >Alias pencarian, pisahkan dengan koma<UInput v-model="aliases"
          /></label>
          <div class="pair">
            <label
              >Kategori<select
                v-model="form.category"
                @change="form.mapping = 'ID'"
              >
                <option>Game</option>
                <option>Pulsa</option>
                <option>Paket data</option>
                <option>Token PLN</option>
                <option
                  v-for="kind in [
                    ...voucherCategories,
                    ...billCategories,
                  ].filter((c) => items.some((s) => s.category === c))"
                  :key="kind"
                >
                  {{ kind }}
                </option>
                <option v-if="items.some((s) => s.category === 'E-wallet')">
                  E-wallet
                </option>
              </select></label
            >
            <label
              >Urutan<UInput
                v-model.number="form.sort"
                type="number"
                min="0"
                max="99999"
                required
            /></label>
          </div>
          <label
            >Ikon, inisial atau nama gambar R2 (.webp)<UInput
              v-model="form.icon"
              required
              maxlength="40"
          /></label>
          <MediaUpload
            label="gambar produk"
            v-model="form.icon"
            @busy="uploading = $event"
          />
          <h2>Nominal sesuai urutan tampil</h2>
          <p v-if="billCategories.includes(form.category)">
            Tagihan simulasi. Gunakan contoh 10 digit dan verifikasi penyedia
            per SKU.
          </p>
          <p v-if="voucher">
            Pilih satu merek simulasi per produk. Nominal mengikuti SKU. Kode
            hanya tersedia di invoice.
          </p>
          <p v-if="form.category === 'E-wallet'">
            Simulasi Dompet Demo. Isi nominal 10000 dan gunakan nomor uji.
          </p>
          <p v-if="['Token PLN', 'Pulsa'].includes(form.category)">
            Isi nilai nominal dalam rupiah tanpa titik. Atur harga jual secara
            terpisah setelah menyimpan.
          </p>
          <p v-if="form.category !== 'Game'">
            Gunakan SKU kategori yang sesuai. Simpan lalu verifikasi spesifikasi
            sebelum aktivasi.
          </p>
          <div v-for="(s, i) in choices" :key="s.id">
            <label
              >{{ s.code }} · {{ s.name
              }}<UInput
                v-model="s.label"
                :readonly="voucher || billCategories.includes(s.category)"
                placeholder="Label nominal"
                required
            /></label>
            <UButton variant="link" @click="choices.splice(i, 1)"
              >Lepas SKU</UButton
            >
            <UButton
              v-if="i"
              variant="link"
              @click="choices.splice(i - 1, 0, ...choices.splice(i, 1))"
              >Naikkan</UButton
            >
          </div>
          <label v-if="available.length"
            >Tambah SKU<select v-model="selected" @change="add">
              <option value="">Pilih SKU</option>
              <option v-for="s in available" :key="s.id" :value="s.id">
                {{ s.code }} · {{ s.name }}
              </option>
            </select></label
          >
          <p v-else-if="!choices.length">
            Belum ada SKU bebas. Sinkronkan katalog dahulu.
          </p>
        </div>
        <div v-if="voucher" class="stack">
          <h2>Pengiriman voucher</h2>
          <label
            >Petunjuk penukaran<UInput v-model="form.guide" required
          /></label>
          <p>Tanpa ID pemain. Kode hanya bisa dibuka oleh pemilik invoice.</p>
        </div>
        <div v-else class="stack">
          <h2>Tujuan pengiriman</h2>
          <label
            >Format seller<select
              :disabled="form.category !== 'Game'"
              v-model="form.mapping"
            >
              <option value="ID">
                {{
                  form.category === 'Game' ? 'ID pemain' : 'Nomor tanpa pemisah'
                }}
              </option>
              <option value="ID_ZONE">ID dan zona tanpa pemisah</option>
              <option value="ID_PIPE_ZONE">ID dan zona dengan tanda |</option>
            </select></label
          >
          <label>Petunjuk tujuan<UInput v-model="form.guide" required /></label>
          <label
            >{{
              form.category === 'Game'
                ? 'Contoh ID pemain'
                : 'Contoh nomor tujuan'
            }}<UInput
              v-model="form.example"
              required
              inputmode="numeric"
              pattern="[0-9]{1,32}"
          /></label>
          <label v-if="form.mapping !== 'ID'"
            >Contoh zona<UInput
              v-model="form.zone"
              required
              inputmode="numeric"
              pattern="[0-9]{1,16}"
          /></label>
          <div class="notice stack">
            <h2>Pratinjau formulir</h2>
            <strong>{{ form.icon }} {{ form.name }}</strong>
            <p>{{ form.guide }}</p>
            <label
              >{{ form.category === 'Game' ? 'ID pemain' : 'Nomor tujuan'
              }}<UInput disabled :placeholder="form.example"
            /></label>
            <label v-if="form.mapping !== 'ID'"
              >Zona<UInput disabled :placeholder="form.zone"
            /></label>
            <p v-for="s in choices" :key="s.id">{{ s.label }}</p>
          </div>
          <p>Contoh tujuan ke seller {{ destination }}</p>
        </div>
      </fieldset>
      <UButton
        type="submit"
        :loading="busy"
        :disabled="!choices.length || active || uploading"
        >{{ existing ? 'Simpan perubahan' : 'Simpan dan atur harga' }}</UButton
      >
    </form>
    <h1 v-if="prices.length">Harga dan margin</h1>
    <SkuSpec
      v-for="sku in prices.filter(
        (s) => !['game', 'games'].includes(s.category.toLowerCase()),
      )"
      :key="'spec' + sku.id"
      :sku="sku"
      @saved="updatePrice(sku, $event)"
    />
    <MarginPreview
      v-for="sku in prices"
      :key="sku.id"
      :sku="sku"
      :automation="
        local &&
        ['Game', 'Pulsa', 'Paket data', 'Token PLN'].includes(form.category)
      "
      @saved="updatePrice(sku, $event)"
    />
  </template>
</template>
