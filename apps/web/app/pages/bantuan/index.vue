<script setup lang="ts">
const content = useContent()

const contact = computed(() =>
  /^https:\/\/[^/\s]+/.test(content.value.supportUrl)
    ? content.value.supportUrl
    : '',
)
const route = useRoute()
const invoice = ref('')
onMounted(() => {
  const refNo = String(route.query.invoice || '')
  invoice.value = /^INV-[A-F0-9]{20}$/.test(refNo) ? refNo : ''
})
const issue = ref('Pembayaran belum tercatat')
const preview = computed(() =>
  [/^INV-[A-F0-9]{20}$/.test(invoice.value) ? invoice.value : '', issue.value]
    .filter(Boolean)
    .join(' · '),
)
const status = ref('')
async function copy() {
  try {
    await navigator.clipboard.writeText(preview.value)
    status.value = 'Pesan disalin.'
  } catch {
    status.value = 'Pilih teks pesan untuk menyalin.'
  }
}
</script>
<template>
  <h1>Bantuan toko</h1>
  <div class="split">
    <section class="panel stack">
      <h2>Hubungi bantuan resmi</h2>
      <p>Jam layanan {{ content.supportHours || 'belum diumumkan' }}</p>
      <label
        >Nomor invoice (jika ada)<UInput
          v-model.trim="invoice"
          maxlength="24"
          placeholder="INV-…"
      /></label>
      <p v-if="invoice && !preview.includes(invoice)" role="alert">
        Nomor belum lengkap. Hanya jenis kendala yang akan disalin.
      </p>
      <label
        >Jenis kendala<select v-model="issue">
          <option>Pembayaran belum tercatat</option>
          <option>Top-up belum masuk</option>
          <option>Salah tujuan</option>
          <option>Pengembalian dana</option>
          <option>Akses invoice hilang</option>
        </select></label
      >
      <div>
        <strong>Isi pesan</strong>
        <p class="notice">{{ preview }}</p>
        <p>Jangan kirim OTP, PIN, kode pemulihan atau tautan pembayaran.</p>
      </div>
      <div class="pair">
        <UButton @click="copy">Salin pesan</UButton
        ><a
          v-if="contact"
          :href="contact"
          rel="noreferrer noopener"
          target="_blank"
          >Buka kontak resmi</a
        >
      </div>
      <p v-if="status" role="status">{{ status }}</p>
      <p v-if="!contact" class="hold">
        Kontak resmi belum dikonfigurasi. Hindari nomor yang mengatasnamakan
        toko.
      </p>
    </section>
    <section class="stack">
      <h2>Menemukan invoice</h2>
      <p>
        Buka beranda di browser yang dipakai saat membeli, lalu pilih Buka
        invoice. Jika sesi sudah berakhir, minta bantuan resmi memeriksa bukti
        pembayaran. Kode yang diberikan hanya berlaku sekali selama 10 menit.
      </p>
      <NuxtLink to="/bantuan/pulihkan">Pulihkan akses invoice</NuxtLink>
      <h2>Salah tujuan atau dana belum kembali</h2>
      <p>
        Segera laporkan kesalahan. Top-up yang sudah terkirim tidak dapat
        dialihkan lewat toko. Jika hasil belum pasti, jangan bayar ulang.
      </p>
      <NuxtLink to="/ketentuan">Ketentuan pembelian dan refund</NuxtLink
      ><NuxtLink to="/privasi">Privasi pembeli</NuxtLink>
    </section>
  </div>
</template>
