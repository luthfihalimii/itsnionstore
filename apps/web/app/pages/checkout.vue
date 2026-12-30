<script setup lang="ts">
import type {
  Detail,
  Ticket,
  Purchase,
  Benefit,
  MemberQuote,
  BillQuote,
  DiscountInput,
  Choice,
} from '@topup/shared'
const { get, checkout, quote } = useStore()
const { customer, post, refreshCustomer } = useCustomer()
const draft = useDraft()
const voucher = computed(() => isVoucher(draft.value?.product.category))
const visit = useVisit()
const extras = ref<(Choice & { name: string })[]>([])
const extraId = ref(''),
  phone = ref(''),
  extraError = ref(''),
  adding = ref(false)
const extra = computed(() =>
  extras.value.find((c) => c.skuId === extraId.value),
)
const validExtra = computed(
  () =>
    !adding.value ||
    !!(
      extra.value &&
      /^08\d{8,11}$/.test(phone.value) &&
      extra.value.prefixes?.some((p) => phone.value.startsWith(p))
    ),
)
async function addExtra() {
  adding.value = true
  extraError.value = ''
  phone.value = draft.value?.choice.operator ? draft.value.playerId : ''
  try {
    const rows = await get<(Choice & { name: string })[]>(
      'products/bundle/options',
    )
    extras.value = rows.filter((c) => c.skuId !== draft.value?.choice.skuId)
    if (!extras.value.length)
      extraError.value = 'Belum ada produk tambahan yang tersedia.'
  } catch {
    extraError.value =
      'Produk tambahan belum dapat dimuat. Tutup lalu coba lagi.'
  }
}
function removeExtra() {
  extraId.value = phone.value = extraError.value = ''
  adding.value = false
}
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
const member = ref<MemberQuote>()
const selected = ref<Benefit>()
const checking = ref(false)
const quoteError = ref('')
const saving = computed(() =>
  selected.value ? member.value?.discounts[selected.value] : undefined,
)
const options = computed(() =>
  (Object.keys(benefitNames) as Benefit[]).filter(
    (k) => member.value?.discounts[k] !== '0',
  ),
)
function discountInput(d: NonNullable<typeof draft.value>): DiscountInput {
  return {
    skuId: d.choice.skuId,
    ...(d.bill && { billNumber: d.playerId, billProof: d.bill.proof }),
  }
}
async function checkMember() {
  const d = draft.value,
    accountId = customer.value?.id
  selected.value = undefined
  member.value = undefined
  quoteError.value = ''
  if (!d || !accountId || attempt.value) return
  checking.value = true
  try {
    const q = await post<
      ({ enabled: true } & MemberQuote) | { enabled: false }
    >('customer/loyalty/quote', { accountId, ...discountInput(d) })
    if (
      q.enabled &&
      q.priceVersion === d.choice.priceVersion &&
      accountId === customer.value?.id
    )
      member.value = q
  } catch (e) {
    if (accountId !== customer.value?.id) return
    const cause = (e as Error).cause as
      { status?: number; data?: { code?: string } } | undefined
    if (d.bill && cause?.data?.code === 'BILL_CHANGED') {
      unavailable.value = true
      error.value = (e as Error).message
      return
    }
    const status = cause?.status
    quoteError.value =
      d.bill && (status === 409 || status === 422)
        ? (e as Error).message
        : 'Manfaat akun belum bisa dimuat.'
    if (status === 401 || status === 409) {
      try {
        await refreshCustomer()
      } catch {
        // Keep the retry button available if the session check also fails.
      }
    }
  } finally {
    checking.value = false
  }
}
watch(
  () => customer.value?.id,
  (id, old) => {
    if (attempt.value || !draft.value) return
    if (old && !id) {
      if (draft.value.repeatInvoice) {
        draft.value = null
        navigateTo('/akun')
        return
      }
      removeExtra()
      removePromo()
      reviewNormal.value = true
      error.value =
        'Sesi akun berakhir. Periksa harga tamu sebelum melanjutkan.'
    }
    checkMember()
  },
)
function selectBenefit(kind?: Benefit) {
  removePromo()
  selected.value = kind
}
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
const total = computed(() =>
  String(BigInt(primary.value) + BigInt(extra.value?.total ?? 0)),
)
const primary = computed(
  () =>
    promo.value?.total ??
    String(
      BigInt(draft.value?.choice.total ?? '0') - BigInt(saving.value ?? '0'),
    ),
)
async function apply() {
  const d = draft.value
  if (!d || busy.value || attempt.value) return
  busy.value = true
  error.value = ''
  try {
    const value = code.value.trim().toUpperCase()
    const sent = performance.now()
    const result = await quote(discountInput(d), value)
    if (
      result.priceVersion !== d.choice.priceVersion ||
      BigInt(result.total) + BigInt(result.discount) !== BigInt(d.choice.total)
    )
      throw Error()
    reviewNormal.value = false
    selected.value = undefined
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
    const currentTotal = d.bill
      ? (
          await post<BillQuote>('bills/inquiry', {
            skuId: d.choice.skuId,
            customerId: d.playerId,
            billProof: d.bill.proof,
          })
        ).total
      : item?.total
    if (
      !item ||
      item.priceVersion !== d.choice.priceVersion ||
      currentTotal !== d.choice.total ||
      current.zone !== d.product.zone ||
      current.nickname !== d.product.nickname
    ) {
      unavailable.value = true
      error.value =
        'Pilihan atau harga berubah saat offline. Pilih kembali nominal.'
    } else if (promo.value || member.value) {
      await checkMember()
      if (unavailable.value) return
      promo.value = undefined
      reviewNormal.value = true
      error.value = 'Terapkan kembali promo untuk memeriksa potongan terbaru.'
    }
  } catch {
    unavailable.value = true
    error.value = d.bill
      ? 'Tagihan belum bisa dikonfirmasi. Cek ulang tagihan sebelum melanjutkan.'
      : 'Harga belum bisa diperbarui. Periksa kembali produk.'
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
  else {
    checkMember()
    if (draft.value.flashCode) {
      code.value = draft.value.flashCode
      reviewNormal.value = true
      apply()
    }
  }
})
async function submit() {
  if (offline.value || busy.value || !draft.value || unavailable.value) return
  if (
    !attempt.value &&
    (blocked.value ||
      !validExtra.value ||
      reviewNormal.value ||
      checking.value ||
      quoteError.value)
  )
    return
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
    billProof: d.bill?.proof,
    nicknameProof: d.nickname?.proof,
    accountId: customer.value?.id,
    loyaltyVersion: member.value?.version,
    benefit: selected.value,
    skuId: d.choice.skuId,
    expectedTotal: total.value,
    extra: extra.value
      ? {
          skuId: extra.value.skuId,
          priceVersion: extra.value.priceVersion,
          expectedTotal: extra.value.total,
          phone: phone.value,
        }
      : undefined,
    promoCode: promo.value?.code,
    repeatInvoice: d.repeatInvoice,
    priceVersion: d.choice.priceVersion,
    destination: d.repeatInvoice
      ? undefined
      : voucher.value
        ? {}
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
    if (
      reason.data?.code === 'ACCOUNT_CHANGED' ||
      (reason.status === 401 && customer.value?.id)
    ) {
      try {
        await refreshCustomer()
      } catch {
        unavailable.value = true
        error.value = 'Akun berubah. Buka kembali halaman produk.'
      }
      return
    }
    if (
      d.bill &&
      ['PRICE_CHANGED', 'SKU_UNAVAILABLE', 'BILL_CHANGED'].includes(
        reason.data?.code ?? '',
      )
    ) {
      unavailable.value = true
      error.value =
        'Hasil cek berubah atau kedaluwarsa. Cek dan konfirmasi kembali tagihan.'
      return
    }
    const bundle = !!extra.value
    if (
      reason.data?.code === 'LOYALTY_CHANGED' ||
      (!bundle && member.value && reason.data?.code === 'PRICE_CHANGED')
    ) {
      removePromo()
      reviewNormal.value = true
      await checkMember()
      error.value =
        'Manfaat berubah. Pilih kembali potongan atau periksa harga normal.'
      if (reason.data?.code === 'LOYALTY_CHANGED') return
    }
    if (
      bundle &&
      ['PRICE_CHANGED', 'SKU_UNAVAILABLE'].includes(reason.data?.code ?? '')
    ) {
      removeExtra()
      removePromo()
      selected.value = undefined
      reviewNormal.value = true
      error.value =
        'Isi atau harga bundel berubah. Periksa harga produk utama dan pilih ulang produk tambahan.'
      if (reason.data?.code === 'SKU_UNAVAILABLE') return
    }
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
          if (bundle) {
            draft.value = { ...d, product: current, choice: item }
            if (customer.value?.id) await checkMember()
            return
          }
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
  if (customer.value?.id) checkMember()
  else submit()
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
          <dt>
            {{
              draft.bill
                ? 'Penyedia'
                : voucher
                  ? 'Voucher'
                  : draft.choice.terms
                    ? 'Paket'
                    : 'Nominal'
            }}
          </dt>
          <dd>{{ draft.choice.label }}</dd>
        </div>
        <div v-if="draft.choice.operator">
          <dt>
            {{
              draft.product.category === 'E-wallet'
                ? 'Penyedia e-wallet'
                : 'Operator'
            }}
          </dt>
          <dd>{{ draft.choice.operator }}</dd>
        </div>
        <div v-if="draft.choice.walletFee">
          <dt>Biaya layanan sebelum diskon</dt>
          <dd>{{ rp(draft.choice.walletFee) }}</dd>
        </div>
        <div v-if="draft.choice.terms">
          <dt>{{ voucher ? 'Ketentuan penukaran' : 'Ketentuan paket' }}</dt>
          <dd>{{ draft.choice.terms }}</dd>
        </div>
        <BillDetails
          v-if="draft.bill"
          :bill="draft.bill"
          :category="draft.product.category"
        />
        <div v-if="!voucher">
          <dt>
            {{
              draft.product.category === 'Angsuran'
                ? 'Nomor kontrak'
                : draft.choice.operator
                  ? 'Nomor HP'
                  : draft.choice.destination || 'ID pemain'
            }}
          </dt>
          <dd>
            {{
              draft.bill ? '••••' + draft.playerId.slice(-4) : draft.playerId
            }}
          </dd>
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
        <template v-if="selected && saving">
          <div>
            <dt>Harga normal</dt>
            <dd>{{ rp(draft.choice.total) }}</dd>
          </div>
          <div>
            <dt>{{ benefitNames[selected] }}</dt>
            <dd>− {{ rp(saving) }}</dd>
          </div>
        </template>
        <template v-if="extra">
          <div>
            <dt>Subtotal utama</dt>
            <dd>{{ rp(primary) }}</dd>
          </div>
          <div>
            <dt>{{ extra.operator }} · {{ extra.label }}</dt>
            <dd>{{ rp(extra.total) }}</dd>
          </div>
          <div>
            <dt>Tujuan tambahan</dt>
            <dd>{{ phone || 'Belum diisi' }}</dd>
          </div>
        </template>
        <div class="total">
          <dt>Total pembayaran</dt>
          <dd>{{ rp(total) }}</dd>
        </div>
      </dl>
      <section
        v-if="
          !attempt &&
          !changed &&
          !unavailable &&
          !draft.repeatInvoice &&
          !draft.choice.singleOnly &&
          ['Game', 'Pulsa', 'Paket data'].includes(draft.product.category)
        "
        class="stack"
      >
        <UButton
          v-if="!adding"
          :disabled="busy || offline"
          variant="outline"
          @click="addExtra"
          >Tambah pulsa atau paket data</UButton
        >
        <template v-else>
          <h2>Bundel dua produk</h2>
          <p v-if="extraError" role="alert">{{ extraError }}</p>
          <label v-else
            >Produk tambahan<select v-model="extraId" :disabled="busy">
              <option value="">Pilih produk tambahan</option>
              <option v-for="c in extras" :key="c.skuId" :value="c.skuId">
                {{ c.operator }} · {{ c.label }} · {{ rp(c.total) }}
              </option>
            </select></label
          >
          <p v-if="extra?.terms">{{ extra.terms }}</p>
          <label v-if="extra"
            >Nomor HP tambahan<UInput
              v-model.trim="phone"
              inputmode="numeric"
              placeholder="08…"
              maxlength="13"
              :disabled="busy"
          /></label>
          <p v-if="extra && !validExtra" role="status">
            Periksa nomor 08 dan operator {{ extra.operator }}.
          </p>
          <p>
            Potongan berlaku pada produk utama. Keduanya dikirim terpisah
            setelah satu pembayaran. Jika hanya satu gagal, refund mengikuti
            subtotal produk yang gagal. Manfaat baru dari produk utama berlaku
            jika keduanya sukses.
          </p>
          <UButton variant="outline" :disabled="busy" @click="removeExtra"
            >Batalkan tambahan</UButton
          >
        </template>
      </section>
      <p v-if="promo && !attempt" class="hold">
        {{ promo.flash ? 'Flash sale' : 'Promo' }} berakhir dalam
        {{ saleTime(seconds) }}. Kuota dikunci saat invoice dibuat.
      </p>
      <p v-if="checking" role="status">Memeriksa manfaat akun…</p>
      <template v-else-if="quoteError">
        <p role="alert">{{ quoteError }}</p>
        <UButton variant="outline" @click="checkMember"
          >Coba lagi memuat manfaat akun</UButton
        >
      </template>
      <section v-if="member && !attempt && !changed" class="stack">
        <h2>Manfaat {{ member.tier }}</h2>
        <p>
          Pilih satu potongan. Harga member, poin, cashback, voucher dan flash
          sale tidak bisa digabung.
        </p>
        <UButton
          v-for="kind in options"
          :key="kind"
          :disabled="busy"
          :aria-pressed="selected === kind"
          :variant="selected === kind ? 'solid' : 'outline'"
          @click="selectBenefit(selected === kind ? undefined : kind)"
        >
          {{
            selected === kind
              ? 'Hapus'
              : promo || selected
                ? 'Ganti dengan'
                : 'Pakai'
          }}
          {{ benefitNames[kind] }} · hemat {{ rp(member.discounts[kind]) }}
        </UButton>
        <p
          v-if="
            !selected &&
            !promo &&
            (member.points !== '0' || member.cashback !== '0')
          "
          class="notice"
        >
          Setelah pengiriman sukses, Anda mendapat {{ member.points }} poin dan
          cashback {{ rp(member.cashback) }} sebagai kredit diskon untuk pesanan
          berikutnya. Berlaku {{ member.rewardDays }} hari, maksimal
          {{ rp(String(member.redeemCap)) }} per pesanan sesuai produk. Tidak
          dapat dicairkan. Refund membatalkan manfaat dan mengurangi saldo
          berikutnya jika sudah dipakai.
        </p>
        <p v-else-if="selected || promo">
          Pesanan dengan potongan tidak menghasilkan poin atau cashback baru.
        </p>
      </section>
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
          >{{ selected ? 'Ganti potongan' : 'Terapkan' }}</UButton
        >
      </form>
      <p v-if="draft.bill">
        Simulasi. Periksa penyedia, nomor dan periode sebelum membayar. Tunggu
        bukti pelunasan pada invoice.
      </p>
      <p v-else-if="voucher">
        Kode hanya dapat dibuka dari invoice. Simpan akses invoice dan jangan
        bagikan kode.
      </p>
      <p v-else>
        Pastikan tujuan {{ draft.zoneId ? 'dan zona ' : '' }}sudah benar. Produk
        yang sudah dikirim mungkin tidak dapat dialihkan.
      </p>
      <p class="notice">
        Setelah invoice dibuat, lanjutkan pembayaran melalui kanal QRIS yang
        tersedia. Kembali ke Pesanan terakhir dari browser ini setelah membayar.
      </p>
      <NuxtLink
        v-if="!busy && !attempt"
        :to="'/produk/' + draft.product.slug"
        >{{
          draft.bill
            ? 'Cek ulang tagihan'
            : unavailable
              ? 'Pilih nominal lain'
              : voucher
                ? 'Ubah nominal'
                : 'Ubah tujuan atau nominal'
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
      :disabled="
        offline ||
        ((paused || blocked || !validExtra || checking || !!quoteError) &&
          !attempt)
      "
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
