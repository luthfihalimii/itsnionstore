<script setup lang="ts">
import type { Ticket } from '@topup/shared'
definePageMeta({ key: (r) => r.path })
interface Receipt {
  id: string
  reference: string
  amount: string
  refundable: string
  primary: boolean
  currency: string
  channel: string
  paidAt: string
  refund: null | {
    automatic: boolean
    id: string
    status: string
    channel: string
    reason: string
    requested: string
    started: string | null
    confirmed: string | null
    returned: string | null
    proof: string | null
  }
  settlements: { fee: string; proof: string; settledAt: string; at: string }[]
}
interface Detail {
  lines: (NonNullable<Ticket['lines']>[number] & {
    fee: string
    actualCost: string | null
    refundId: string | null
  })[]
  claimed: boolean
  invoice: string
  product: string
  destinationMasked: string
  createdAt: string
  total: string
  cost: string
  fee: string
  actualCost: string | null
  gateway?: string
  estimatedFee?: string | null
  policyVersion?: number
  paymentAttempts: { createdAt: string | null; reference: string }[]
  request: string | null
  supplier: string | null
  supplierName: string
  offerCode: string
  paymentStatus: string
  fulfillmentStatus: string
  blocked: boolean
  next: string | null
  cases: {
    id: string
    reason: string
    blocks: boolean
    resolved: string | null
  }[]
  receipts: Receipt[]
  history: HistoryRow[]
  events: {
    provider: string
    received: string
    duplicates: number
    processed: string | null
  }[]
}
const route = useRoute()
const { api } = useAdmin()
const path = 'orders/' + encodeURIComponent(String(route.params.invoice))
const { data, error, load, busy } = useList<Detail>(() => path)
const titles = {
  issue: 'Terbitkan kode',
  request: 'Catat pengajuan',
  start: 'Mulai penanganan',
  confirm: 'Konfirmasi dana kembali',
  fee: 'Catat settlement',
}
const action = ref<keyof typeof titles>('issue'),
  selected = ref<Receipt>(),
  dialog = ref<HTMLDialogElement>()
const secret = ref<{ code: string; expires: string }>(),
  note = ref(''),
  message = ref(''),
  problem = ref(''),
  saving = ref(false)
const blank = () => ({
  reason: '',
  channel: '',
  password: '',
  proof: '',
  returned: '',
  verified: false,
  fee: '',
})
const form = ref(blank())
let key = ''
function clear() {
  form.value = blank()
  secret.value = undefined
  problem.value = ''
  selected.value = undefined
}
function open(which: keyof typeof titles, r?: Receipt) {
  clear()
  selected.value = r
  action.value = which
  key = crypto.randomUUID()
  form.value.channel = r?.channel || ''
  dialog.value?.showModal()
}
async function checkRefund(id: string) {
  saving.value = true
  try {
    const result = await api<{ status: string }>(
      'auto-refund/' + id + '/check',
      {},
    )
    message.value =
      result.status === 'REFUNDED'
        ? 'Dana kembali terkonfirmasi.'
        : 'Bukti belum cocok. Periksa kasus tanpa mengirim ulang.'
    await load()
  } catch (e) {
    message.value = (e as Error).message
  } finally {
    saving.value = false
  }
}
async function check() {
  saving.value = true
  try {
    await api(path + '/check', { note: note.value })
    message.value = 'Pemeriksaan dijadwalkan.'
    note.value = ''
    await load()
  } catch (e) {
    message.value = (e as Error).message
  } finally {
    saving.value = false
  }
}
async function submit() {
  if (saving.value) return
  saving.value = true
  problem.value = ''
  const { password, reason, verified, channel, proof, returned, fee } =
    form.value
  const r = selected.value
  try {
    if (action.value === 'issue') {
      secret.value = await api<{ code: string; expires: string }>(
        path + '/recover-access',
        { password, reason, verified },
      )
      form.value = blank()
    } else if (r) {
      const confirmation = { password, proof, returned: returned + ':00+07:00' }
      if (action.value === 'fee')
        await api('receipts/' + r.id + '/settlements', { ...confirmation, fee })
      else if (action.value === 'request')
        await api(
          path + '/refunds',
          { receiptId: r.id, channel, reason, verified, password },
          'POST',
          key,
        )
      else
        await api(
          'refunds/' + r.refund!.id + '/' + action.value,
          action.value === 'start' ? { password } : confirmation,
          'POST',
          key,
        )
      dialog.value?.close()
      message.value = 'Pencatatan berhasil.'
    }
    await load()
  } catch (e) {
    const status = (e as { status?: number }).status
    if (!status || status >= 500 || status === 409) {
      message.value =
        status === 409
          ? (e as Error).message
          : 'Status pencatatan belum pasti. Periksa riwayat sebelum melanjutkan. Jangan transfer ulang.'
      dialog.value?.close()
      await load()
    } else problem.value = (e as Error).message
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <div class="heading">
    <NuxtLink :to="{ path: '/admin/pesanan', query: route.query }"
      >Kembali ke pesanan</NuxtLink
    ><UButton variant="outline" :loading="busy" @click="load"
      >Muat ulang</UButton
    >
  </div>
  <p v-if="error" role="alert">{{ error }}</p>
  <p v-if="message" class="notice" role="status">{{ message }}</p>
  <template v-if="data && !error"
    ><h1>{{ data.invoice }}</h1>
    <BundleLines v-if="data.lines.length" :lines="data.lines" class="panel">
      <template #default="{ line }"
        ><p>
          Alokasi batas biaya {{ rp(data.lines[line.position - 1]!.fee) }} ·
          Modal aktual {{ rp(data.lines[line.position - 1]!.actualCost) }}
          {{
            data.lines[line.position - 1]!.refundId
              ? '· Tercatat dalam refund'
              : ''
          }}
        </p></template
      >
    </BundleLines>
    <section class="panel split">
      <div>
        <h2>{{ data.product }} · {{ data.destinationMasked }}</h2>
        <p>{{ wib(data.createdAt) }}</p>
        <strong
          >{{ labels[data.paymentStatus] }} ·
          {{ labels[data.fulfillmentStatus] }}</strong
        >
        <p>
          {{
            data.gateway === 'mayar'
              ? 'Mayar'
              : data.gateway === 'doku'
                ? 'DOKU'
                : 'Pembayaran'
          }}
          {{ data.request || '—' }} · {{ data.supplierName }} ({{
            data.offerCode
          }}) {{ data.supplier || '—' }}
        </p>
        <p v-if="data.estimatedFee">
          Estimasi biaya {{ rp(data.estimatedFee) }} · Tarif versi
          {{ data.policyVersion }}
        </p>
        <details v-if="data.paymentAttempts.length">
          <summary>Upaya pembayaran · 20 terakhir</summary>
          <p v-for="(attempt, i) in data.paymentAttempts" :key="i">
            {{ attempt.reference }} · {{ wib(attempt.createdAt) }}
          </p>
        </details>
        <div class="pair">
          <NuxtLink :to="'/admin/kasus?invoice=' + data.invoice"
            >Buka kasus</NuxtLink
          ><UButton
            v-if="!data.claimed"
            variant="outline"
            @click="open('issue')"
            >Pulihkan akses</UButton
          >
        </div>
      </div>
      <dl>
        <div>
          <dt>Total</dt>
          <dd>{{ rp(data.total) }}</dd>
        </div>
        <div>
          <dt>Modal penawaran</dt>
          <dd>{{ rp(data.cost) }}</dd>
        </div>
        <div>
          <dt>Modal aktual</dt>
          <dd>{{ rp(data.actualCost ?? null) }}</dd>
        </div>
        <div>
          <dt>Batas biaya kanal</dt>
          <dd>{{ rp(data.fee) }}</dd>
        </div>
      </dl>
    </section>
    <section class="panel stack">
      <h2>Pemeriksaan</h2>
      <NuxtLink
        v-for="c in data.cases"
        :key="c.id"
        :to="'/admin/kasus?id=' + c.id"
        >{{ labels[c.reason] || c.reason }} ·
        {{
          c.resolved ? 'Selesai' : c.blocks ? 'Ditahan' : 'Terbuka'
        }}</NuxtLink
      >
      <p v-if="data.blocked" role="alert">
        Sudah 24 jam. Hubungi dukungan supplier dengan referensi semula.
      </p>
      <form v-else-if="data.next" @submit.prevent="check">
        <p>Cek berikutnya paling cepat {{ wib(data.next) }}</p>
        <label
          >Alasan pemeriksaan<UInput
            v-model.trim="note"
            required
            minlength="3" /></label
        ><UButton type="submit" :loading="saving">Jadwalkan cek</UButton>
      </form>
      <p v-else>Tidak ada pemeriksaan yang dapat dijadwalkan.</p>
    </section>
    <section class="panel">
      <h2>Penerimaan dana</h2>
      <p v-if="!data.receipts.length">Belum ada penerimaan.</p>
      <article v-for="r in data.receipts" :key="r.id" class="record">
        <div class="pair">
          <strong
            >{{ r.primary ? 'Utama' : 'Tambahan atau tidak cocok' }} ·
            {{
              r.currency === 'IDR' ? rp(r.amount) : r.currency + ' ' + r.amount
            }}</strong
          ><span>{{ r.channel }} {{ r.reference }} · {{ wib(r.paidAt) }}</span>
        </div>
        <p v-for="(s, i) in r.settlements" :key="i">
          {{ i ? 'Biaya sebelumnya' : 'Biaya aktual' }} {{ rp(s.fee) }} ·
          {{ wib(s.settledAt) }} · Bukti {{ s.proof }}
        </p>
        <template v-if="r.refund"
          ><strong
            >Refund · {{ labels[r.refund.status] }} ·
            {{ rp(r.refundable) }}</strong
          >
          <p>
            {{ r.refund.reason }} · {{ r.refund.channel }} ·
            {{
              wib(r.refund.confirmed || r.refund.started || r.refund.requested)
            }}
            {{ r.refund.proof }}
          </p>
          <p v-if="r.refund.returned">
            Dikembalikan {{ wib(r.refund.returned) }}
          </p></template
        >
        <div v-if="r.currency === 'IDR'" class="pair">
          <UButton variant="outline" @click="open('fee', r)"
            >Catat settlement</UButton
          >
          <UButton
            v-if="
              !r.refund &&
              (!r.primary ||
                ['FAILED', 'PARTIAL'].includes(data.fulfillmentStatus))
            "
            @click="open('request', r)"
            >Tinjau refund</UButton
          >
          <UButton
            v-if="r.refund?.status === 'REQUESTED'"
            @click="open('start', r)"
            >Mulai penanganan</UButton
          >
          <UButton
            v-if="r.refund?.automatic && r.refund.status === 'IN_PROGRESS'"
            :loading="saving"
            @click="checkRefund(r.refund.id)"
            >Cek refund simulasi</UButton
          >
          <UButton
            v-else-if="r.refund?.status === 'IN_PROGRESS'"
            @click="open('confirm', r)"
            >Catat bukti refund</UButton
          >
        </div>
      </article>
    </section>
    <div class="split">
      <section class="panel">
        <h2>Kronologi tindakan</h2>
        <AuditList :items="data.history" />
      </section>
      <section class="panel">
        <h2>Notifikasi provider</h2>
        <p v-if="!data.events.length">Belum ada notifikasi.</p>
        <article v-for="(e, i) in data.events" :key="i" class="record">
          {{ e.provider }} · {{ wib(e.received) }}
          <p>
            {{ e.processed ? 'Diproses' : 'Menunggu' }} ·
            {{ e.duplicates }} duplikat
          </p>
        </article>
      </section>
    </div>
    <dialog
      ref="dialog"
      aria-labelledby="action"
      @close="clear"
      @cancel="saving && $event.preventDefault()"
    >
      <h2 id="action">{{ titles[action] }}</h2>
      <p>
        {{
          action === 'issue'
            ? 'INV-••••' + data.invoice.slice(-6)
            : data.invoice
        }}
      </p>
      <div v-if="secret" class="stack">
        <p>
          Kode tampil sekali. Kirim hanya ke pembeli terverifikasi sebelum
          {{ wib(secret.expires) }}.
        </p>
        <strong>{{ secret.code }}</strong><UButton @click="dialog?.close()"
          >Tutup</UButton
        >
      </div>
      <form v-else @submit.prevent="submit">
        <template v-if="selected"
          ><strong
            >{{
              rp(action === 'fee' ? selected.amount : selected.refundable)
            }}
            · {{ selected.reference }} ·
            {{ selected.refund?.channel || selected.channel }}</strong
          >
          <p v-if="action !== 'fee'">
            {{
              selected.amount === selected.refundable
                ? 'Refund penuh.'
                : 'Refund parsial hanya untuk komponen gagal.'
            }}
            Proses transfer satu kali melalui kanal resmi.
          </p>
          <p v-if="selected.refund">{{ selected.refund.reason }}</p></template
        >
        <label v-if="action === 'request'"
          >Kanal refund<UInput v-model.trim="form.channel" readonly required
        /></label>
        <template v-if="action === 'issue' || action === 'request'"
          ><label
            >Alasan<UInput v-model.trim="form.reason" required minlength="3"
          /></label>
          <label class="verify"
            ><input v-model="form.verified" required type="checkbox" />
            {{
              action === 'issue'
                ? 'Saya sudah memverifikasi bukti pembeli melalui kanal resmi.'
                : 'Saya sudah mencocokkan penerimaan ini dan memeriksa kelayakan refund.'
            }}</label
          ></template
        >
        <label v-if="action === 'fee'"
          >Biaya aktual (Rp)<UInput
            v-model="form.fee"
            required
            pattern="[0-9]+"
            inputmode="numeric"
        /></label>
        <template v-if="action === 'confirm' || action === 'fee'"
          ><label
            >Waktu
            {{ action === 'confirm' ? 'dana kembali' : 'settlement' }}
            (WIB)<UInput
              v-model="form.returned"
              type="datetime-local"
              required /></label
          ><label
            >Referensi bukti resmi<UInput
              v-model.trim="form.proof"
              minlength="3"
              autocomplete="off"
              required /></label
        ></template>
        <label
          >Kata sandi admin<UInput
            v-model="form.password"
            type="password"
            autocomplete="current-password"
            required
        /></label>
        <p v-if="problem" role="alert">{{ problem }}</p>
        <div class="pair">
          <UButton type="submit" :loading="saving">{{
            titles[action]
          }}</UButton><UButton
            variant="outline"
            :disabled="saving"
            @click="dialog?.close()"
            >Batal</UButton
          >
        </div>
      </form>
    </dialog>
  </template>
</template>
