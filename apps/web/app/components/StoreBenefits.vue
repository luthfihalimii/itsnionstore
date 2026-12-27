<script setup lang="ts">
const content = useContent()

const benefits = [
  {
    title: 'Beli tanpa daftar',
    description:
      'Langsung pilih produk dan masukkan tujuan. Kamu bisa berbelanja tanpa membuat akun toko.',
    path: 'M13 2 4 14h7l-1 8 10-13h-8z',
  },
  {
    title: 'Periksa tujuan sebelum bayar',
    description:
      'Cocokkan ID pemain, zona, nomor HP, atau nomor meter. Kamu masih bisa mengubahnya sebelum membuat invoice.',
    path: 'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0ZM9 10l2 2 4-4',
  },
  {
    title: 'Total harga di awal',
    description:
      'Lihat nominal produk dan total pembayaran dalam rupiah. Kalau harga berubah, kamu bisa meninjaunya lagi.',
    path: 'M3 3h9l10 10-9 9L3 12ZM9 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0Z',
  },
  {
    title: 'Bayar dengan QRIS',
    description:
      'Buka pembayaran dari invoice dan pindai kode QR dengan aplikasi bank atau dompet digital yang mendukung QRIS.',
    path: 'M3 3h6v6H3zM15 3h6v6h-6zM3 15h6v6H3zM15 15h2v2h4m-6 4h2m4 0h.01M21 13h.01',
  },
  {
    title: 'Pantau pesanan',
    description:
      'Pilih Cek Pesanan di browser yang kamu gunakan saat belanja untuk melihat status pembayaran dan pengiriman terakhir.',
    path: 'M5 3h14v18l-3.5-2-3.5 2-3.5-2L5 21zM9 8h6m-6 5 2 2 4-4',
  },
  {
    title: 'Bantuan transaksi',
    description:
      'Pesanan belum masuk atau akses invoice hilang? Siapkan nomor invoice agar tim bantuan bisa menelusuri pesananmu.',
    path: 'M3 14v-2a9 9 0 0 1 18 0v5a4 4 0 0 1-4 4h-5M3 12h4v6H5a2 2 0 0 1-2-2zM21 12h-4v6h4',
  },
]
</script>
<template>
  <section id="tentang" aria-labelledby="about-title">
    <h2 id="about-title">{{ content.name }} Indonesia</h2>
    <p>
      Top up game, isi pulsa, beli paket data, dan dapatkan token listrik di
      satu tempat.
    </p>
    <ul>
      <li v-for="item in benefits" :key="item.title">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linejoin="round"
          stroke-linecap="round"
          aria-hidden="true"
        >
          <path :d="item.path" />
        </svg>
        <div>
          <h3>{{ item.title }}</h3>
          <p>{{ item.description }}</p>
        </div>
      </li>
    </ul>
  </section>
</template>
<style scoped>
section {
  margin-top: 56px;
  scroll-margin-top: 24px;
}
section > p {
  font-size: 16px;
  margin-top: 16px;
}
ul {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 32px 56px;
  margin-top: 32px;
}
li {
  display: flex;
  gap: 16px;
}
svg {
  width: 54px;
  height: 54px;
  flex: none;
  padding: 12px;
  color: #8c00c2;
  background: #f7eeff;
  border-radius: 50%;
}
h3 {
  font-weight: 750;
  margin-bottom: 6px;
}
p {
  line-height: 1.65;
  margin: 0;
}
@media (max-width: 740px) {
  ul {
    grid-template-columns: 1fr;
    gap: 24px;
  }
  svg {
    width: 44px;
    height: 44px;
    padding: 10px;
  }
  li {
    gap: 12px;
  }
}
</style>
