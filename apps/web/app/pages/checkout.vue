<script setup lang="ts">
import type { Detail, Ticket, Purchase } from '@topup/shared'
const { get, checkout } = useStore()
const draft = useDraft()
const paused = useState('paused', () => false)
const attempt = ref(''),
  busy = ref(false),
  error = ref(''),
  unavailable = ref(false),
  offer = ref<Detail>()
const changed = computed(() =>
  offer.value?.choices.find((c) => c.skuId === draft.value?.choice.skuId),
)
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
onMounted(() => {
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
})
async function submit() {
  if (busy.value || !draft.value || unavailable.value) return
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
    skuId: d.choice.skuId,
    expectedTotal: d.choice.total,
    priceVersion: d.choice.priceVersion,
    destination: {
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
      error.value = reason.data?.message || 'Periksa pesanan dan coba lagi.'
  } finally {
    busy.value = false
  }
}
function accept() {
  if (!changed.value || !offer.value || !draft.value) return
  draft.value = { ...draft.value, choice: changed.value, product: offer.value }
  offer.value = undefined
  submit()
}
</script>
<template>
  <section class="panel narrow stack">
    <h1>Periksa pesanan</h1>
    <template v-if="draft">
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
        <div>
          <dt>Total pembayaran</dt>
          <dd>{{ rp(draft.choice.total) }}</dd>
        </div>
      </dl>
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
    <template v-if="changed">
      <h2 id="change" tabindex="-1">
        Harga berubah. Periksa total baru sebelum lanjut.
      </h2>
      <p v-if="draft">
        {{ rp(draft.choice.total) }} menjadi
        <strong>{{ rp(changed.total) }}</strong>
      </p>
      <UButton block :disabled="paused" @click="accept"
        >Setujui {{ rp(changed.total) }}</UButton
      >
    </template>
    <UButton
      v-else-if="draft && !unavailable"
      :disabled="paused && !attempt"
      block
      :loading="busy"
      @click="submit"
      >{{
        busy
          ? 'Menyiapkan pesanan…'
          : attempt
            ? 'Periksa pesanan'
            : 'Buat invoice · ' + rp(draft.choice.total)
      }}</UButton
    >
    <UButton v-else-if="attempt" :loading="busy" block @click="recover"
      >Periksa pesanan</UButton
    >
    <NuxtLink v-if="!busy" to="/">Kembali ke beranda</NuxtLink>
  </section>
</template>

