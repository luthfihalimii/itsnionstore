# Tahap E · Bukti pengujian lokal

26 Desember 2026 · Node.js, PostgreSQL lokal, Chromium Playwright, dan provider simulasi. Pengujian memakai data sintetis. Tidak ada transaksi uang, unggahan bukti, atau pemanggilan provider produksi.

Pengujian akhir `bun run test:browser` melaporkan 33 tes lulus, 0 gagal, 0 dilewati dalam 37,07 detik. Pemulihan skema beserta verifikasi salinan memakan waktu 1.812 ms. Lint, typecheck, migrasi lokal, build API, build web Node dan build Cloudflare Workers lulus. Build Workers memberi peringatan bahwa kompatibilitas Node.js tidak aktif. Runtime Workers belum diuji.

## Matriks pengujian

| ID | Kondisi awal dan tindakan | Hasil yang diperiksa |
|---|---|---|
| F29 · P01–P03, P06 | Pulsa dua operator, 320 px. Pilih nominal dengan Tab dan spasi. Ganti operator, perbaiki nomor, periksa pesanan dan kembali. | Nomor tetap tersimpan dengan nol awal. Nominal lama terhapus. Awalan yang tidak cocok ditolak. Nilai pulsa Rp10.000 dan tagihan Rp12.500 terpisah. |
| F30 · P01–P03, P06 | Dua paket 5 GB. Coba aktivasi sebelum verifikasi, lalu isi masa berlaku dan syarat. Periksa konfirmasi pada lebar 640 px dengan zoom CSS 200%. | SKU tanpa rincian tertahan. Paket 7 dan 30 hari dapat dibedakan pada invoice. Bonus malam dan wilayah terpisah dari kuota utama. Total dan tujuan muat dalam kolom. |
| F31 · P02, P06, P12 | Coba membuka hasil sebelum pembayaran, setelah sukses, dari sesi lain dan pada order non-PLN. Uji tombol lihat, salin dan sembunyikan saat halaman ditinggalkan. | Hanya pemilik order PLN sukses yang mendapat token. Angka tampil berkelompok. Fungsi salin menerima digit asli. Token tidak muncul dalam respons invoice, detail admin, audit atau pesan bantuan. Clipboard diuji dengan pengganti lokal. |
| F32 · P01, P07, P09 | Aktifkan jeda setelah konfirmasi terbuka. Proses notifikasi transaksi yang dimulai lebih dulu. Matikan jeda. | Server menolak order baru dengan 503. Banner tampil. Invoice lama dapat dibaca, pengiriman selesai, SKU game yang dinonaktifkan tetap mati. |
| F33 · P01–P07, P12 | Chromium pada 320, 390, 768 dan 1280 px. Dua klik saat menyetujui perubahan harga, respons sengaja diputus sesudah order disimpan. Muat ulang, buka tab kedua, kembali dari checkout simulasi dan lanjutkan pembayaran. | Satu invoice, reservasi, sesi pembayaran, penerimaan dan pengiriman. Browser lain tidak mendapat akses. Perubahan posisi tombol akibat hilangnya fokus di layar kecil diperbaiki dan diuji ulang. |
| F34 · P05, P07–P11 | Respons cek pembayaran sukses tanpa callback, notifikasi menyusul, proses pekerja berhenti pada pemanggilan supplier. Cadangkan dan pulihkan skema uji lalu lanjutkan dengan referensi semula. | Tanpa notifikasi, kasus terbuka dan belum ada pengiriman. Setelah pemulihan ada satu penerimaan, satu pengiriman dan satu audit sukses. Dua refund penuh dengan bukti masih ada. Dana tanpa pasangan memiliki kasus. |

## Latihan pemulihan F34

1. Jalankan `bun run test` untuk API dan restore, atau `bun run build:web` lalu `bun run test:browser` untuk menyertakan Chromium. Gunakan database pengembangan lokal dan pastikan pg_dump serta psql tersedia. Runner membuat skema acak dan kunci simulasi baru.
2. [Pengujian kategori](../apps/api/test/categories.cjs) menahan pengambilan pekerjaan pengiriman sambil memproses notifikasi. [Pengujian restore](../apps/api/test/restore.cjs) menghentikan proses anak setelah pekerja menyimpan referensi dan mengklaim pekerjaan. Simulasi mencatat referensi yang diterima oleh pengganti supplier.
3. pg_dump menyalin skema uji dalam memori. psql memulihkannya ke skema lain dalam satu transaksi. Proses terpisah tanpa scheduler memeriksa referensi, menyimulasikan berakhirnya lease dan jeda cek, lalu menjalankan satu pekerjaan yang ditinjau. Uji memeriksa salinan sebelum memulihkan proses di skema uji asal. Kedua skema dibersihkan setelah tes.
4. [Pengujian laporan](../apps/api/test/operations.cjs) memasangkan pembayaran 26 Desember pukul 23.59 WIB dengan pengiriman 27 Desember pukul 00.01 WIB. Pada salinan, bruto tanggal 26 sebesar Rp24.500 dan nilai terkirim tanggal 26 sebesar Rp0. Nilai terkirim tanggal 27 sebesar Rp24.500. Biaya Rp500 yang dikoreksi menjadi Rp600 mengurangi kontribusi dari Rp2.000 menjadi Rp1.900. Bukti sebelumnya tetap dapat ditelusuri.

Salinan uji tidak kehilangan transaksi yang diperiksa. Durasi restore beserta verifikasi dicetak oleh runner. Ini pengukuran data sintetis kecil. Latihan belum mengukur waktu pemulihan database produksi atau kehilangan data setelah titik backup.

## Batas sebelum pilot

- Jalankan kembali dengan perangkat fisik, keyboard virtual, pembaca layar, clipboard sistem serta aplikasi pembayaran di staging. Pengujian lokal menggunakan Chromium dan halaman pembayaran simulasi.
- Verifikasi persetujuan merchant, awalan operator, spesifikasi paket, format tujuan dan serial dari seller. Pastikan pengulangan referensi yang sama aman di lingkungan uji DigiFlazz. Pengujian lokal hanya membuktikan penggunaan ulang referensi dan hasil tunggal di database.
- Cocokkan laporan eksternal, tetapkan pemilik semua selisih, target durasi pemulihan serta kehilangan data yang diizinkan. Periksa cadangan terenkripsi dan pemulihan kuncinya secara terpisah. Ikuti [prosedur gangguan](../README.md#gangguan-dan-pemulihan) dan daftar kesiapan pemilik di [PRD](PRD.md).


