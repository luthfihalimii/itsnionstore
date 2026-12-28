<script setup lang="ts">
import type { Detail, Ticket, Purchase } from '@topup/shared'
const { get, checkout, quote } = useStore()
const { customer } = useCustomer()
const draft = useDraft()
const visit = useVisit()
const blocked = computed(
  () =>
    !!draft.value && needsNickname(draft.value.product, draft.value.nickname),
)
const paused = useState('paused', () => false)
const offline = useState('offline', () => false)
const attempt = ref(''),
  busy = ref(false),
  error = ref(''),
  unavailable = ref(false),
  offer = ref<Detail>()
const changed = computed(() =>
  offer.value?.choices.find((c) => c.skuId === draft.value?.choice.skuId),
)
const code = ref(''),
  promo = ref<{
    code: string
    total: string
    discount: string
    flash: boolean
    deadline: number
  }>()
const seconds = ref(0)
const reviewNormal = ref(false)
let timer: ReturnType<typeof setInterval>
function tick() {
  const p = promo.value
  if (!p || attempt.value) return
  seconds.value = Math.ceil((p.deadline - performance.now()) / 1000)
  if (seconds.value <= 0) {
    promo.value = undefined
    reviewNormal.value = true
    error.value =
      'Promo berakhir. Periksa kembali harga normal sebelum membuat invoice.'
  }
}
onUnmounted(() => clearInterval(timer))
const total = computed(
  () => promo.value?.total ?? draft.value?.choice.total ?? '0',
)
async function apply() {
  const d = draft.value
  if (!d || busy.value || attempt.value) return
  busy.value = true
  error.value = ''
  try {
    const value = code.value.trim().toUpperCase()
    const sent = performance.now()
    const result = await quote(d.choice.skuId, value)
    if (
      result.priceVersion !== d.choice.priceVersion ||
      BigInt(result.total) + BigInt(result.discount) !== BigInt(d.choice.total)
    )
      throw Error()
    reviewNormal.value = false
    promo.value = {
      ...result,
      code: value,
      deadline: sent + Date.parse(result.ends) - Date.parse(result.now),
    }
    tick()
  } catch (e) {
    error.value =
      (e as { data?: { message: string } }).data?.message ||
      'Promo belum bisa diterapkan. Periksa harga produk kembali.'
  } finally {
    busy.value = false
  }
}
function removePromo() {
  reviewNormal.value = false
  promo.value = undefined
  code.value = ''
  error.value = ''
}
const storage = 'pending-order'
function clear() {
  attempt.value = ''
  sessionStorage.removeItem(storage)
}
async function show(ticket: Ticket) {
  clear()
  draft.value = null
  await navigateTo('/invoice/' + ticket.invoice, { replace: true })
}
async function recover() {
  busy.value = true
  try {
    await show(await get<Ticket>('orders/latest', attempt.value))
  } catch (e) {
    if ((e as { status?: number }).status === 404) {
      clear()
      error.value =
        'Upaya ini belum menghasilkan invoice. Periksa Pesanan terakhir sebelum memilih produk lagi.'
    } else error.value = 'Status pesanan belum bisa dimuat. Periksa lagi.'
  } finally {
    busy.value = false
  }
}
async function reconnect() {
  const d = draft.value
  if (!d || busy.value || attempt.value || unavailable.value) return
  busy.value = true
  try {
    const current = await get<Detail>('products/' + d.product.slug)
    const item = current.choices.find(
      (c) => c.skuId === d.choice.skuId && c.available,
    )
    if (
      !item ||
      item.priceVersion !== d.choice.priceVersion ||
      item.total !== d.choice.total ||
      current.zone !== d.product.zone ||
      current.nickname !== d.product.nickname
    ) {
      unavailable.value = true
      error.value =
        'Pilihan atau harga berubah saat offline. Pilih kembali nominal.'
    } else if (promo.value) {
      promo.value = undefined
      reviewNormal.value = true
      error.value = 'Terapkan kembali promo untuk memeriksa potongan terbaru.'
    }
  } catch {
    unavailable.value = true
    error.value = 'Harga belum bisa diperbarui. Periksa kembali produk.'
  } finally {
    busy.value = false
  }
}
onUnmounted(() => window.removeEventListener('online', reconnect))
onMounted(() => {
  timer = setInterval(tick, 1000)
  window.addEventListener('online', reconnect)
  try {
    attempt.value = sessionStorage.getItem(storage) || ''
  } catch {
    error.value = 'Aktifkan penyimpanan sesi untuk memesan.'
    unavailable.value = true
    return
  }
  if (attempt.value) {
    draft.value = null
    recover()
  } else if (!draft.value) navigateTo('/', { replace: true })
  else if (draft.value.flashCode) {
    code.value = draft.value.flashCode
    reviewNormal.value = true
    apply()
  }
})
async function submit() {
  if (offline.value || busy.value || !draft.value || unavailable.value) return
  if (!attempt.value && (blocked.value || reviewNormal.value)) return
  if (promo.value && !attempt.value) {
    tick()
    if (!promo.value) return
  }
  const d = draft.value
  busy.value = true
  error.value = ''
  const retry = !!attempt.value
  if (!retry) {
    const id = crypto.randomUUID()
    try {
      sessionStorage.setItem(storage, id)
      attempt.value = id
    } catch {
      error.value = 'Aktifkan penyimpanan sesi untuk memesan.'
      busy.value = false
      return
    }
  }
  const input: Purchase = {
    visitId:
      visit.value && visit.value.until > Date.now()
        ? visit.value.id
        : undefined,
    nicknameProof: d.nickname?.proof,
    accountId: customer.value?.id,
    skuId: d.choice.skuId,
    expectedTotal: total.value,
    promoCode: promo.value?.code,
    repeatInvoice: d.repeatInvoice,
    priceVersion: d.choice.priceVersion,
    destination: d.repeatInvoice
      ? undefined
      : {
          ...(d.choice.operator
            ? { phone: d.playerId }
            : d.choice.destination === 'Nomor meter'
              ? { meter: d.playerId }
              : d.choice.destination === 'ID pelanggan'
                ? { customerId: d.playerId }
                : { playerId: d.playerId }),
          ...(d.zoneId ? { zoneId: d.zoneId } : {}),
        },
  }
  try {
    if (retry) {
      try {
        await show(await get<Ticket>('orders/latest', attempt.value))
        return
      } catch (e) {
        if ((e as { status?: number }).status !== 404) throw e
      }
    }
    await show(await checkout(input, attempt.value, retry))
  } catch (e) {
    const reason = e as {
      status?: number
      data?: { code?: string; message?: string }
    }
    if (
      !reason.status ||
      (reason.status >= 500 && reason.data?.code !== 'CHECKOUT_PAUSED')
    ) {
      error.value =
        'Pesanan mungkin sudah dibuat. Periksa dulu sebelum mencoba lagi.'
      return
    }
    clear()
    if (reason.data?.code === 'NICKNAME_REQUIRED') d.nickname = undefined
    if (
      reason.data?.code === 'PROMO_INVALID' ||
      reason.data?.code === 'PRICE_CHANGED'
    ) {
      if (promo.value) {
        reviewNormal.value = true
        error.value =
          'Promo dilepas. Periksa kembali harga normal sebelum melanjutkan.'
      }
      promo.value = undefined
    }
    if (reason.data?.code === 'PRICE_CHANGED') {
      try {
        const current = await get<Detail>('products/' + d.product.slug)
        const item = current.choices.find(
          (c) => c.skuId === d.choice.skuId && c.available,
        )
        if (
          item &&
          item.label === d.choice.label &&
          item.operator === d.choice.operator &&
          item.destination === d.choice.destination &&
          item.terms === d.choice.terms &&
          item.digits === d.choice.digits &&
          item.prefixes?.join() === d.choice.prefixes?.join() &&
          current.name === d.product.name &&
          current.zone === d.product.zone
        ) {
          offer.value = current
          await nextTick()
          document.getElementById('change')?.focus()
          return
        }
      } catch {
        error.value =
          'Harga terbaru belum bisa dimuat. Kembali ke produk untuk memeriksa.'
      }
    }
    if (
      ['PRICE_CHANGED', 'SKU_UNAVAILABLE'].includes(reason.data?.code || '')
    ) {
      error.value = 'Pilihan ini sedang tidak tersedia.'
      d.choice = { ...d.choice, skuId: '' }
      unavailable.value = true
    } else
      error.value =
        [reason.data?.message, error.value].filter(Boolean).join(' ') ||
        'Periksa pesanan dan coba lagi.'
  } finally {
    busy.value = false
  }
}
function accept() {
  if (!changed.value || !offer.value || !draft.value) return
  reviewNormal.value = false
  draft.value = { ...draft.value, choice: changed.value, product: offer.value }
  offer.value = undefined
  submit()
}
</script>
<template>
  <section class="panel narrow stack receipt">
    <PurchaseHeader :product="draft?.product" :step="2"
      ><h1>Periksa pesanan</h1></PurchaseHeader
    ><USkeleton
      v-if="!draft && !error"
      class="h-48"
      aria-label="Memeriksa pesanan"
    />
    <template v-if="draft">
      <p v-if="customer?.id">
        Pesanan akan disimpan di akun {{ customer.email }}.
      </p>
      <p v-if="draft.repeatInvoice" class="notice">
        Beli lagi untuk tujuan yang sama dengan {{ draft.repeatInvoice }}. Jika
        ragu, masukkan ulang tujuan melalui halaman produk.
      </p>
      <dl>
        <div>
          <dt>Produk</dt>
          <dd>{{ draft.product.name }}</dd>
        </div>
        <div>
          <dt>{{ draft.choice.terms ? 'Paket' : 'Nominal' }}</dt>
          <dd>{{ draft.choice.label }}</dd>
        </div>
        <div v-if="draft.choice.operator">
          <dt>Operator</dt>
          <dd>{{ draft.choice.operator }}</dd>
        </div>
        <div v-if="draft.choice.terms">
          <dt>Ketentuan paket</dt>
          <dd>{{ draft.choice.terms }}</dd>
        </div>
        <div>
          <dt>
            {{
              draft.choice.operator
                ? 'Nomor HP'
                : draft.choice.destination || 'ID pemain'
            }}
          </dt>
          <dd>{{ draft.playerId }}</dd>
        </div>
        <div v-if="draft.zoneId">
          <dt>Zona</dt>
          <dd>{{ draft.zoneId }}</dd>
        </div>
        <template v-if="promo"
          ><div>
            <dt>Harga normal</dt>
            <dd>{{ rp(draft.choice.total) }}</dd>
          </div>
          <div>
            <dt>Promo {{ promo.code }}</dt>
            <dd>− {{ rp(promo.discount) }}</dd>
          </div></template
        >
        <div class="total">
          <dt>Total pembayaran</dt>
          <dd>{{ rp(total) }}</dd>
        </div>
      </dl>
      <p v-if="promo && !attempt" class="hold">
        {{ promo.flash ? 'Flash sale' : 'Promo' }} berakhir dalam
        {{ saleTime(seconds) }}. Kuota dikunci saat invoice dibuat.
      </p>
      <NicknameCheck
        v-if="draft.product.nickname && !attempt"
        :product="draft.product"
        :player-id="draft.playerId"
        :zone-id="draft.zoneId"
        :repeat-invoice="draft.repeatInvoice"
        :valid="!busy && !offline"
        :result="draft.nickname"
        @change="draft.nickname = $event"
      />
      <form
        v-if="!attempt && !changed && !unavailable"
        class="pair"
        @submit.prevent="apply"
      >
        <label
          >Kode promo<UInput
            v-model="code"
            maxlength="32"
            placeholder="Masukkan kode"
            :disabled="busy || !!promo"
        /></label>
        <UButton
          v-if="promo"
          type="button"
          variant="outline"
          :disabled="busy"
          @click="removePromo"
          >Hapus promo</UButton
        >
        <UButton
          v-else
          type="submit"
          variant="outline"
          :disabled="busy || !code.trim()"
          >Terapkan</UButton
        >
      </form>
      <p>
        Pastikan tujuan {{ draft.zoneId ? 'dan zona ' : '' }}sudah benar. Produk
        yang sudah dikirim mungkin tidak dapat dialihkan.
      </p>
      <p class="notice">
        Setelah invoice dibuat, lanjutkan pembayaran melalui DOKU Checkout.
        Kembali ke Pesanan terakhir dari browser ini setelah membayar.
      </p>
      <NuxtLink
        v-if="!busy && !attempt"
        :to="'/produk/' + draft.product.slug"
        >{{
          unavailable ? 'Pilih nominal lain' : 'Ubah tujuan atau nominal'
        }}</NuxtLink
      >
    </template>
    <p v-if="error" role="alert">{{ error }}</p>
    <template v-if="changed && !unavailable">
      <h2 id="change" tabindex="-1">
        Harga berubah. Periksa total baru sebelum lanjut.
      </h2>
      <p v-if="draft">
        {{ rp(draft.choice.total) }} menjadi
        <strong>{{ rp(changed.total) }}</strong>
      </p>
      <UButton
        block
        :disabled="offline || busy || paused || blocked"
        @click="accept"
        >Setujui {{ rp(changed.total) }}</UButton
      >
    </template>
    <UButton
      v-else-if="reviewNormal && draft && !unavailable"
      block
      :disabled="busy || offline"
      @click="removePromo"
    >
      Gunakan harga normal · {{ rp(total) }}
    </UButton>
    <UButton
      v-else-if="draft && !unavailable"
      :disabled="offline || ((paused || blocked) && !attempt)"
      block
      :loading="busy"
      @click="submit"
      >{{
        busy
          ? 'Menyiapkan pesanan…'
          : attempt
            ? 'Periksa pesanan'
            : 'Buat invoice · ' + rp(total)
      }}</UButton
    >
    <UButton v-else-if="attempt" :loading="busy" block @click="recover"
      >Periksa pesanan</UButton
    >
    <NuxtLink v-if="!busy" to="/">Kembali ke beranda</NuxtLink>
  </section>
</template>
