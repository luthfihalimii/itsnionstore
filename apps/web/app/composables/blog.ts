const articles = [
  {
    slug: 'cara-top-up',
    title: 'Cara top up game tanpa akun toko',
    tag: 'Panduan',
    paragraphs: [
      'Pilih game dari katalog, lalu buka profil di dalam game untuk melihat ID pemain. Jika game menggunakan zona atau server, masukkan keduanya sesuai petunjuk produk.',
      'Pilih nominal dan tekan Periksa pesanan. Cocokkan angka tujuan satu per satu. Jumlah koin atau diamond yang dipilih berbeda dari total rupiah yang harus dibayar.',
      'Buat invoice setelah semua rincian benar. Selesaikan pembayaran dari invoice itu, lalu kembali ke toko untuk melihat status pengiriman. Simpan nomor invoice dan gunakan browser yang sama untuk membukanya kembali.',
    ],
  },
  {
    slug: 'cek-id-pemain',
    title: 'Cek ID pemain dan zona sebelum membeli',
    tag: 'Tips game',
    paragraphs: [
      'Buka profil karakter yang akan menerima top up. Cari ID berupa angka di dekat nama pemain. Jangan menyalin nama panggilan atau ID teman yang sedang kamu lihat.',
      'Jika profil menampilkan 00123456 (789), dan produk meminta dua kolom, masukkan 00123456 sebagai ID dan 789 sebagai zona. Pertahankan nol di depan angka. Gunakan format yang tertera di halaman produk.',
      'Pemeriksaan format belum memastikan siapa pemilik akun. Kalau ada angka yang meragukan, kembali ke profil dan periksa lagi sebelum membuat invoice.',
    ],
  },
  {
    slug: 'pembayaran-diperiksa',
    title: 'Sudah bayar, tapi pesanan masih diproses?',
    tag: 'Keamanan',
    paragraphs: [
      'Buka Cek Pesanan di browser yang kamu pakai saat membeli. Jika pembayaran masih diperiksa, jangan bayar lagi atau membuat pesanan baru untuk tujuan yang sama.',
      'Status pembayaran dan pengiriman bisa berbeda. Saat dana sudah diterima dan pengiriman sedang diproses, tekan Perbarui status di invoice untuk melihat hasil terbaru.',
      'Jika perlu bantuan, siapkan nomor invoice dan jelaskan kendalanya. Gunakan kontak di halaman Bantuan. Jangan berikan PIN, OTP, token listrik, atau tautan pembayaran kepada orang lain.',
    ],
  },
]
const slides = [
  {
    file: 'hero.webp',
    title: 'Top up game',
    accent: 'favoritmu.',
    text: 'Pilih nominal dan bayar dengan QRIS tanpa perlu daftar.',
    action: 'Pilih Produk',
    to: '#produk',
  },
  {
    file: 'blog-1.webp',
    title: 'Pastikan ID',
    accent: 'sudah benar.',
    text: 'Cek ID pemain dan zona sebelum mengisi akun game.',
    action: 'Baca Panduan',
    to: '/blog/cek-id-pemain',
  },
  {
    file: 'blog-2.webp',
    title: 'Sudah bayar,',
    accent: 'belum masuk?',
    text: 'Cek status pembayaran dan pengiriman dari invoice yang sama.',
    action: 'Lihat Caranya',
    to: '/blog/pembayaran-diperiksa',
  },
]

export function defaultContent() {
  const { supportHours, supportUrl } = useRuntimeConfig().public
  return {
    name: 'ItsNionStore',
    tagline: 'Top up game dan produk digital tanpa perlu daftar.',
    logo: '',
    favicon: '',
    instagram: '',
    tiktok: '',
    facebook: '',
    supportHours,
    supportUrl,
    slides: slides.map((s) => ({
      alt: '',
      campaign: '',
      ...s,
      starts: '',
      ends: '',
      published: true,
    })),
    articles: articles.map(({ paragraphs, ...a }, i) => ({
      ...a,
      archived: false,
      productSlug: '',
      body: paragraphs.join('\n\n'),
      file: 'blog-' + i + '.webp',
      starts: '',
      ends: '',
      published: true,
    })),
  }
}
export type StoreContent = ReturnType<typeof defaultContent>
export function useContent() {
  return useState('store-content', defaultContent)
}
export function mediaUrl(file: string) {
  return useRuntimeConfig().public.r2Url.replace(/\/+$/, '') + '/media/' + file
}
