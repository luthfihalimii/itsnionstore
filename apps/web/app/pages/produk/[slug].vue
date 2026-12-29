<script setup lang="ts">
import { siteOrigin } from '../../../shared/site'
import type { Detail } from '@topup/shared'
import type { Nickname } from '~/composables/store'
definePageMeta({ key: (route) => route.path })
const slug = String(useRoute().params.slug)
const { get } = useStore()
const { customer, post } = useCustomer()
const visit = useVisit()
const draft = useDraft()
const {
  data: product,
  error,
  refresh,
} = await useLazyAsyncData('product:' + slug, () =>
  get<Detail>('products/' + encodeURIComponent(slug)),
)
const site = siteOrigin(useRuntimeConfig().public.siteUrl)
const content = useContent()
const event = useRequestEvent()
if (event && error.value)
  setResponseStatus(event, error.value.statusCode === 404 ? 404 : 503)
useHead(() => {
  const p = product.value
  if (!p || error.value)
    return {
      title: 'Produk tidak tersedia · ' + content.value.name,
      meta: [{ name: 'robots', content: 'noindex' }],
    }
  const title =
    (p.category === 'Game' ? 'Top up ' : 'Beli ') +
    p.name +
    ' · ' +
    content.value.name
  const description = [
    p.name,
    p.guide,
    p.choices
      .slice(0, 3)
      .map((c) => c.label)
      .join(', '),
  ]
    .filter(Boolean)
    .join(' · ')
    .slice(0, 160)
  return {
    title,
    meta: [
      { name: 'description', content: description },
      { name: 'robots', content: site ? 'index,follow' : 'noindex' },
      { property: 'og:title', content: title },
      { property: 'og:description', content: description },
    ],
    link: site ? [{ rel: 'canonical', href: site + '/produk/' + p.slug }] : [],
  }
})
const old =
  !draft.value?.repeatInvoice && draft.value?.product.slug === slug
    ? draft.value
    : null
const player = ref(old?.playerId || ''),
  zone = ref(old?.zoneId || ''),
  selected = ref(old?.choice.skuId || '')
watch([selected, visit], ([skuId, v]) => {
  if (skuId && v && v.until > Date.now()) trackSelection(v, skuId, post)
})
const nickname = ref<Nickname | undefined>(old?.nickname)
const flashes = useFlashes()
const requested = useRoute().query.flash
const sales = computed(() => {
  const bySku = new Map<string, (typeof flashes.value)[number]>()
  for (const f of flashes.value) {
    const c = product.value?.choices.find((c) => c.skuId === f.skuId)
    if (!f.remaining || !c?.available || c.total !== f.total) continue
    const previous = bySku.get(f.skuId)
    if (
      !previous ||
      f.code === requested ||
      (previous.code !== requested && previous.discount < f.discount)
    )
      bySku.set(f.skuId, f)
  }
  return bySku
})
function sale(id: string) {
  return sales.value.get(id)
}
const paused = useState('paused', () => false)
const operator = ref(old?.choice.operator || '')
const wallet = computed(() => product.value?.category === 'E-wallet')
const voucher = computed(() => isVoucher(product.value?.category))
const phone = computed(() =>
  ['Pulsa', 'Paket data', 'E-wallet'].includes(product.value?.category || ''),
)
const pln = computed(() => product.value?.category === 'Token PLN')
const operators = computed(() => [
  ...new Set(product.value?.choices.map((c) => c.operator).filter(Boolean)),
])
const options = computed(
  () =>
    product.value?.choices.filter(
      (c) => !phone.value || c.operator === operator.value,
    ) || [],
)
const targetLabel = computed(() =>
  phone.value
    ? 'Nomor HP'
    : pln.value
      ? choice.value?.destination || 'Nomor meter atau ID pelanggan'
      : 'ID pemain',
)
const number = computed(() =>
  phone.value
    ? player.value.replace(/[ ()-]/g, '').replace(/^\+62/, '0')
    : player.value,
)
const suggested = computed(() => {
  if (!phone.value || wallet.value) return ''
  const names = new Set(
    product.value?.choices
      .filter(
        (c) =>
          c.available &&
          c.prefixes?.some((prefix) => number.value.startsWith(prefix)),
      )
      .map((c) => c.operator),
  )
  return names.size === 1 ? [...names][0] || '' : ''
})
const phonePattern = /^08\d{8,11}$/
watch([suggested, number], ([name], [oldName, oldNumber]) => {
  if (wallet.value) return
  const changedUnknown = !name && phonePattern.test(oldNumber)
  if (name !== operator.value && (name !== oldName || changedUnknown)) {
    operator.value = name
    changeOperator()
  }
})
const validPlayer = computed(() => {
  if (voucher.value) return true
  if (phone.value)
    return (
      phonePattern.test(number.value) &&
      (!choice.value ||
        choice.value.prefixes?.some((p) => number.value.startsWith(p)))
    )
  if (pln.value && choice.value)
    return (
      /^\d+$/.test(number.value) && player.value.length === choice.value.digits
    )
  return /^\d{1,32}$/.test(number.value)
})
function changeOperator() {
  selected.value = ''
  draft.value = null
  notice.value = ''
}
function useTarget(value: {
  playerId: string
  zoneId?: string
  operator?: string
}) {
  changeOperator()
  operator.value = value.operator || ''
  player.value = value.playerId
  zone.value = value.zoneId || ''
}
const zoned = computed(() => product.value?.zone != null)
const validZone = computed(() => !zoned.value || /^\d{1,16}$/.test(zone.value))
const choice = computed(() =>
  options.value.find((c) => c.available && c.skuId === selected.value),
)
const notice = ref('')
function reconcile() {
  if (!product.value) return
  if (selected.value && !choice.value) {
    selected.value = ''
    notice.value = 'Pilihan ini sedang tidak tersedia.'
  }
  if (!zoned.value) zone.value = ''
}
watch(product, reconcile, { immediate: true })
let picked = false
watch(
  [flashes, product],
  () => {
    if (!requested || picked || !product.value || old) return
    const flash = flashes.value.find(
      (f) => f.code === requested && f.remaining > 0,
    )
    const c = product.value.choices.find(
      (c) => c.skuId === flash?.skuId && c.available,
    )
    if (c && !selected.value) {
      operator.value = c.operator || ''
      selected.value = c.skuId
      picked = true
    }
  },
  { immediate: true },
)
function review() {
  if (
    paused.value ||
    !product.value ||
    needsNickname(product.value, nickname.value) ||
    !choice.value ||
    !validPlayer.value ||
    !validZone.value
  )
    return
  draft.value = {
    nickname: nickname.value,
    product: product.value,
    flashCode: sale(choice.value.skuId)?.code,
    choice: choice.value,
    playerId: number.value,
    zoneId: zoned.value ? zone.value : '',
  }
  navigateTo('/checkout')
}
function focus() {
  if (!document.hidden) refresh()
}
const ready = ref(false)
onMounted(() => {
  ready.value = true
  if (!old) draft.value = null
  document.addEventListener('visibilitychange', focus)
  window.addEventListener('online', focus)
})
onUnmounted(() => {
  document.removeEventListener('visibilitychange', focus)
  window.removeEventListener('online', focus)
})
</script>
<template>
  <NuxtLink to="/">Kembali ke katalog</NuxtLink>
  <div v-if="error" role="alert">
    Produk tidak tersedia atau belum bisa dimuat.
    <UButton variant="link" @click="refresh()">Coba lagi</UButton>
  </div>
  <template v-else-if="product">
    <PurchaseHeader :product="product" :step="1"
      ><h1>{{ product.name }}</h1></PurchaseHeader
    >
    <NuxtLink :to="'/kategori/' + encodeURIComponent(product.category)"
      >Lihat semua produk {{ product.category }}</NuxtLink
    >
    <BillInquiry
      v-if="billCategories.includes(product.category)"
      :product="product"
      :disabled="!ready || paused"
    />
    <form v-else class="purchase" @submit.prevent="review">
      <fieldset
        class="stack"
        :disabled="!ready"
        aria-label="Tujuan dan nominal"
      >
        <div class="panel stack">
          <h2>
            {{
              voucher ? '1. Periksa ketentuan voucher' : '1. Masukkan tujuan'
            }}
          </h2>
          <p v-if="voucher">
            Kode simulasi tersedia di invoice setelah pembayaran dan pengiriman
            berhasil. Jangan masukkan kata sandi akun layanan.
          </p>
          <p>{{ product.guide }}</p>
          <label v-if="phone"
            >{{ wallet ? 'Penyedia e-wallet' : 'Operator'
            }}<select v-model="operator" required @change="changeOperator">
              <option value="">
                {{ wallet ? 'Pilih penyedia' : 'Pilih operator' }}
              </option>
              <option v-for="name in operators" :key="name" :value="name">
                {{ name }}
              </option>
            </select></label
          >
          <div v-if="!voucher" class="pair">
            <label
              >{{ targetLabel
              }}<UInput
                :aria-label="targetLabel"
                v-model="player"
                :inputmode="phone ? 'tel' : 'numeric'"
                autocomplete="off"
                maxlength="32"
                :placeholder="'Contoh ' + product.example"
                required
                aria-describedby="player-help"
                :aria-invalid="!!player && !validPlayer"
              />
              <span id="player-help" class="hold">{{
                player && !validPlayer
                  ? phone
                    ? wallet
                      ? 'Periksa nomor e-wallet uji.'
                      : 'Periksa nomor 08 dan pilihan operator.'
                    : pln && choice
                      ? 'Gunakan ' + choice.digits + ' digit.'
                      : 'Gunakan angka saja.'
                  : ''
              }}</span></label
            >
            <label v-if="zoned"
              >Zona<UInput
                aria-label="Zona"
                v-model="zone"
                inputmode="numeric"
                autocomplete="off"
                maxlength="16"
                :placeholder="'Contoh ' + product.zone"
                required
                aria-describedby="zone-help"
                :aria-invalid="!!zone && !validZone"
              />
              <span id="zone-help" class="hold">{{
                zone && !validZone ? 'Gunakan angka saja.' : ''
              }}</span></label
            >
          </div>
          <NicknameCheck
            v-if="product.nickname"
            :product="product"
            :player-id="number"
            :zone-id="zone"
            :valid="!!validPlayer && validZone"
            :result="nickname"
            @change="nickname = $event"
          />
          <SavedTargets
            v-if="customer?.id && !pln && !wallet && !voucher"
            :slug="slug"
            :operator="operator"
            :player-id="number"
            :zone-id="zone"
            :valid="!!validPlayer && validZone && (!phone || !!operator)"
            @use="useTarget"
          />
        </div>
        <fieldset class="panel">
          <legend class="sr-only">Nominal</legend>
          <h2>
            2. Pilih
            {{ product.category === 'Paket data' ? 'paket' : 'nominal' }}
          </h2>
          <p v-if="wallet" role="status">Simulasi saja. Gunakan nomor uji.</p>
          <p v-else-if="phone && player" role="status">
            {{
              suggested
                ? 'Saran operator · ' + suggested
                : 'Pilih operator secara manual.'
            }}
          </p>
          <p v-if="phone && !operator">
            Pilih {{ wallet ? 'penyedia' : 'operator' }} untuk melihat pilihan.
          </p>
          <p v-if="notice" role="alert">{{ notice }}</p>
          <p class="empty" v-if="!product.minimum" role="status">
            ⊘ Sedang gangguan. Belum ada nominal yang bisa dibeli.
          </p>
          <div class="options">
            <label v-for="c in options" :key="c.skuId" class="nominal">
              <input
                v-model="selected"
                type="radio"
                name="nominal"
                :value="c.skuId"
                :disabled="!c.available"
                @change="notice = ''"
              />
              <strong>{{ c.label }}</strong><span
                v-if="sale(c.skuId)"
                class="hold"
                >Flash sale · {{ saleTime(sale(c.skuId)!.seconds) }} ·
                {{
                  rp(String(BigInt(c.total) - BigInt(sale(c.skuId)!.discount)))
                }}</span
              ><span
                v-else-if="
                  flashes.some((f) => f.skuId === c.skuId && !f.remaining)
                "
                class="hold"
                >Kuota flash sale habis</span
              ><span v-if="c.walletFee"
                >Biaya layanan {{ rp(c.walletFee) }}</span
              ><span v-if="c.terms">{{ c.terms }}</span
              ><span v-if="c.destination"
                >{{ c.destination }} · {{ c.digits }} digit</span
              ><span
                >{{ phone || pln ? 'Harga jual ' : '' }}{{ rp(c.total) }}</span
              ><span v-if="!c.available" class="hold">⊘ Gangguan</span></label
            >
          </div>
        </fieldset>
      </fieldset>
      <aside class="panel summary">
        <h2>3. Periksa pesanan</h2>
        <p>{{ choice?.label || 'Pilih satu nominal terlebih dahulu.' }}</p>
        <p v-if="!validPlayer || !validZone">
          Lengkapi {{ zoned ? 'ID pemain dan zona' : targetLabel }} dengan
          angka.
        </p>
        <div class="pay-method">
          <span>Pembayaran</span><strong>QRIS · DOKU</strong>
        </div>
        <div class="bar">
          <strong
            >Total
            {{
              choice
                ? rp(
                    String(
                      BigInt(choice.total) -
                        BigInt(sale(choice.skuId)?.discount || 0),
                    ),
                  )
                : '—'
            }}</strong
          >
          <UButton
            type="submit"
            block
            :disabled="
              paused ||
              !choice ||
              !validPlayer ||
              !validZone ||
              needsNickname(product, nickname)
            "
            >Periksa pesanan</UButton
          >
        </div>
      </aside>
    </form>
  </template>
  <USkeleton v-else class="h-80" aria-label="Memuat produk" />
</template>
