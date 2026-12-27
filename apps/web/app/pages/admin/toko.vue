<script setup lang="ts">
const { api } = useAdmin()
const blankGroup = () => ({
  name: '',
  slugs: [] as string[],
  published: true,
  sort: 0,
})
const group = ref(blankGroup())
const blankCampaign = () => ({
  code: '',
  skuId: '',
  discount: 0,
  minimum: 0,
  quota: 1,
  perGuest: 1,
  flash: false,
  starts: '',
  ends: '',
})
const campaign = ref(blankCampaign())
interface Settings {
  paused: boolean
  forced: boolean
  groups: ReturnType<typeof blankGroup>[]
  promos: (ReturnType<typeof blankCampaign> & {
    active: boolean
    used: number
  })[]
  products: {
    name: string
    slug: string
    skus: { id: string; label: string; code: string }[]
  }[]
}
const data = ref<Settings>()
const busy = ref(false),
  error = ref(''),
  notice = ref('')
const skus = computed(
  () =>
    data.value?.products.flatMap((p) =>
      p.skus.map((s) => ({
        id: s.id,
        name: [p.name, s.code, s.label].join(' · '),
      })),
    ) || [],
)
async function load() {
  data.value = await api<Settings>('store')
}
onMounted(() => load().catch((e) => (error.value = e.message)))
async function save(path: string, body: object, patch = false) {
  if (busy.value) return
  error.value = notice.value = ''
  busy.value = true
  try {
    await api('store/' + path, body, patch ? 'PATCH' : 'POST')
    if (path === 'promos') campaign.value = blankCampaign()
    if (path === 'groups' || path.endsWith('/remove'))
      group.value = blankGroup()
    notice.value = 'Perubahan tersimpan.'
    await load()
  } catch (e) {
    error.value = (e as Error).message
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <h1>Pengaturan toko</h1>
  <div class="feedback">
    <p v-if="error" role="alert">{{ error }}</p>
    <p v-if="notice" role="status" class="notice">{{ notice }}</p>
  </div>
  <USkeleton v-if="!data && !error" class="h-64" />
  <fieldset v-if="data" :disabled="busy" class="tools">
    <section class="panel stack">
      <h2>Mode pemeliharaan · {{ data.paused ? 'Aktif' : 'Nonaktif' }}</h2>
      <p>
        Hentikan pembelian dan sesi pembayaran baru. Invoice, pembayaran yang
        sudah dimulai dan pengiriman tetap berjalan.
      </p>
      <p v-if="data.forced" class="hold">
        Penjualan dihentikan dari konfigurasi server.
      </p>
      <UButton
        v-else
        class="justify-self-start"
        @click="save('maintenance', { active: !data.paused }, true)"
        >{{
          data.paused ? 'Buka kembali toko' : 'Aktifkan pemeliharaan'
        }}</UButton
      >
    </section>
    <section class="panel stack">
      <h2>Kategori etalase</h2>
      <p>
        Kelompokkan produk lintas jenis. Gunakan nama yang sama untuk
        memperbarui kategori.
      </p>
      <form @submit.prevent="save('groups', group)">
        <div class="split">
          <label
            >Nama kategori<UInput
              v-model.trim="group.name"
              required
              maxlength="49"
              placeholder="Game populer"
          /></label>
          <label
            >Urutan<UInput
              type="number"
              v-model.number="group.sort"
              required
              min="0"
              max="9999"
          /></label>
        </div>
        <div class="picks">
          <label v-for="p in data.products" :key="p.slug"
            ><input type="checkbox" :value="p.slug" v-model="group.slugs" />{{
              p.name
            }}</label
          >
        </div>
        <label class="check"
          ><input type="checkbox" v-model="group.published" />Tampilkan di
          katalog</label
        >
        <UButton type="submit" :disabled="!group.slugs.length"
          >Simpan kategori</UButton
        >
      </form>
      <div class="record pair" v-for="g in data.groups" :key="g.name">
        <strong
          >{{ g.name }} · {{ g.slugs.length }} produk ·
          {{ g.published ? 'Terbit' : 'Draf' }}</strong
        >
        <UButton
          variant="outline"
          @click="group = { ...g, slugs: [...g.slugs] }"
          >Edit</UButton
        >
        <UButton
          color="error"
          variant="soft"
          @click="save('groups/' + encodeURIComponent(g.name) + '/remove', {})"
          >Hapus kategori</UButton
        >
      </div>
    </section>
    <section class="panel stack">
      <h2>Flash sale dan kode promo</h2>
      <form @submit.prevent="save('promos', campaign)">
        <label class="check"
          ><input type="checkbox" v-model="campaign.flash" />Flash sale
          publik</label
        >
        <label
          >Kode promo<UInput
            v-model.trim="campaign.code"
            required
            maxlength="32"
            pattern="[A-Z0-9\x2d]{3,32}"
            placeholder="HEMAT10"
        /></label>
        <label
          >Produk dan nominal<select v-model="campaign.skuId" required>
            <option value="">Pilih SKU</option>
            <option v-for="s in skus" :key="s.id" :value="s.id">
              {{ s.name }}
            </option>
          </select></label
        >
        <div class="split">
          <label
            >Potongan (Rp)<UInput
              type="number"
              v-model.number="campaign.discount"
              min="1"
              required
          /></label>
          <label
            >Minimum belanja (Rp)<UInput
              type="number"
              v-model.number="campaign.minimum"
              min="0"
              required
          /></label>
          <label
            >Kuota total<UInput
              type="number"
              v-model.number="campaign.quota"
              min="1"
              max="1000000"
              required
          /></label>
          <label
            >Batas per sesi tamu<UInput
              type="number"
              v-model.number="campaign.perGuest"
              min="1"
              :max="campaign.quota"
              required
          /></label>
          <label
            >Mulai (WIB)<input
              type="datetime-local"
              v-model="campaign.starts"
              required
          /></label>
          <label
            >Berakhir (WIB)<input
              type="datetime-local"
              v-model="campaign.ends"
              required
          /></label>
        </div>
        <p>
          Pagu potongan
          {{
            rp(
              String(
                Number.isSafeInteger(campaign.quota * campaign.discount)
                  ? campaign.quota * campaign.discount
                  : 0,
              ),
            )
          }}. Satu promo per invoice.
        </p>
        <UButton type="submit">Buat promo</UButton>
      </form>
      <p class="empty" v-if="!data.promos.length">Belum ada promo.</p>
      <div v-for="p in data.promos" :key="p.code" class="record">
        <div class="pair">
          <strong
            >{{ p.code }} · {{ p.flash ? 'Flash sale' : 'Voucher' }} ·
            {{ rp(String(p.discount)) }}</strong
          >
          <UButton
            variant="outline"
            @click="save('promos/' + p.code, { active: !p.active }, true)"
            >{{ p.active ? 'Nonaktifkan' : 'Aktifkan' }}</UButton
          >
        </div>
        <p>
          {{ skus.find((s) => s.id === p.skuId)?.name }} · {{ p.used }}/{{
            p.quota
          }}
          terpakai
        </p>
        <p>{{ wib(p.starts) }} – {{ wib(p.ends) }}</p>
      </div>
    </section>
  </fieldset>
</template>
<style scoped>
.tools,
.tools select {
  min-width: 0;
  max-width: 100%;
}
.picks {
  max-height: 240px;
  overflow: auto;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 210px), 1fr));
}
.check,
.picks label {
  display: flex;
  align-items: center;
  gap: 8px;
}
input[type='checkbox'] {
  width: 20px;
  accent-color: #bf00ff;
}
.feedback {
  position: sticky;
  top: 8px;
  z-index: 3;
}
</style>
