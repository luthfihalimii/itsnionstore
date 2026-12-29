# Tahap G.2 · ItsNionStore

Pratinjau dengan data simulasi tersedia untuk [mode terang dan flash sale](g2-terang.png) serta [grafik penjualan admin](g2-admin.png).

## Menyiapkan versi

Cadangkan database tujuan dan periksa `DATABASE_URL` sebelum menjalankan `bun run db` dari root. Migrasi `202612270002_store_tools` menambahkan kategori etalase, promo, status pemeliharaan serta kode dan potongan pada pesanan. Pesanan lama tetap memakai total sebelumnya. Gunakan versi API dan web yang sama.

## Alur pembeli

- Di katalog, ketik nama produk, alias atau operator. Tekan panah atas atau bawah untuk memilih saran dan Enter untuk membuka produk. Escape menutup saran.
- Ikon hati menyimpan produk ke `/favorit`. Favorit dan pilihan tema terang atau gelap disimpan di browser. Akses penyimpanan yang diblokir membatasi penyimpanan ke halaman aktif.
- Untuk pulsa dan paket data, nomor dengan awalan 08 dan +62 dinormalisasi ke 08. Saran berasal dari prefiks SKU yang tersedia. Operator bisa dikoreksi dan server tetap memeriksa kecocokan nomor sebelum menerbitkan invoice.
- `/riwayat` menampilkan 20 pesanan per halaman sesuai hak akses sesi tamu, dengan tujuan tersamarkan. Memulihkan satu invoice hanya memulihkan akses untuk invoice itu.
- **Beli lagi** pada invoice berhasil membuka konfirmasi baru dengan harga terkini. Tujuan lengkap tetap di server. Jika SKU dinonaktifkan atau pemetaan berubah, pilih ulang dari katalog. Pembeli tetap perlu menyetujui harga sebelum invoice baru dibuat.

## Panel admin

- `/admin` menampilkan grafik omzet dan jumlah pesanan yang berhasil dikirim per hari selama tujuh hari WIB, termasuk hari ini. Nilai memakai total sesudah potongan. Refund dicatat terpisah dalam laporan.
- `/admin/konten` menyediakan jadwal tayang banner dan artikel. Centang **Terbitkan** dan isi waktu mulai atau akhir dalam WIB. Waktu akhir tidak termasuk masa tayang. Draf dan artikel di luar jadwal disaring oleh server. Banner yang mengarah ke artikel tersebut juga disembunyikan. Halaman aktif memperbarui konten setiap 30 detik.
- `/admin/toko` mengelola kategori etalase lintas produk, urutan, visibilitas, dan penghapusan kategori. Empat jenis produk bawaan tetap menentukan format tujuan serta pemetaan supplier. Kategori etalase memakai slug produk. Periksa ulang pilihan setelah mengganti slug.
- **Mode pemeliharaan** menahan pesanan dan sesi pembayaran baru. Sesi pembayaran yang sudah dibuat, akses invoice, webhook, dan pengiriman tetap berjalan. Jika `CHECKOUT_PAUSED=true`, admin tidak bisa membuka penjualan dari panel. Status etalase diperiksa setiap 15 detik, server memeriksa ulang saat transaksi.

## Promo dan flash sale

Buat promo di `/admin/toko` dengan kode unik 3–32 karakter, satu SKU, potongan rupiah, minimum pembelian, kuota, batas per sesi tamu dan periode WIB. Centang **Flash sale publik** untuk menampilkan penawaran di beranda. Kode biasa dimasukkan saat checkout. Hanya satu potongan dapat dipakai per invoice.

Sejak Phase 3, pagu rupiah dapat diisi terpisah. Jika kosong, nilainya sama dengan potongan dikali kuota. Kuota efektif adalah nilai terkecil antara kuota awal dan jumlah potongan utuh yang bisa dibiayai pagu. Contohnya, pagu Rp9.500 dan potongan Rp2.000 membiayai maksimal empat invoice. Batas per sesi juga diperiksa per akun bagi pelanggan yang masuk. Tamu yang mengganti sesi tetap dapat memakai promo selama kuota global tersedia.

Server memeriksa harga, margin minimum, periode, pagu dan kuota di transaksi pembuatan invoice, bersama reservasi saldo. Membuka konfirmasi belum mengunci kuota. Kedaluwarsa final melepaskan kuota. Refund tidak mengembalikan kuota. Menonaktifkan kampanye tidak mengubah invoice yang sudah disetujui.

Pengujian lokal memakai data simulasi dan skema PostgreSQL sementara. Integrasi Cloudflare dan provider nyata tetap perlu diuji di staging.
