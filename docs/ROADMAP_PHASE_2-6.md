# Roadmap website top-up · Phase 2–6

**Draf 1.0 · 26 Desember 2026 · 56 kandidat pekerjaan setelah MVP F01–F34**

Dokumen ini melanjutkan PRD v0.2 untuk toko top-up game, pulsa, paket data dan token listrik. Gunakan setiap kotak sebagai calon tiket pengembangan. Kotak tercentang menandai fitur yang lulus uji lokal. Nomor fitur mengikuti roadmap awal agar mudah dirujuk dari desain, arsitektur dan pengujian.

## Mulai dari mana?

**Rilis kecil pertama yang disarankan** mencakup F38 untuk pembelian ulang dan F41 untuk saran operator. Keduanya memanfaatkan alur tamu yang sudah dirancang. Jika keluhan pelanggan lebih banyak menyangkut keterlambatan produk, dahulukan F73 dan F79 agar gangguan bisa diketahui lebih awal.

| Fase | Fokus | ID | Jumlah | Keputusan sebelum mulai |
|---|---|---|---:|---|
| [Phase 2](#phase-2) | Pengalaman pelanggan | F35–F47 | 13 | Bagian pembelian mana yang paling sering diulang atau salah? |
| [Phase 3](#phase-3) | Pemasaran dan loyalitas | F48–F60 | 13 | Berapa pagu promosi dan kontribusi minimum per SKU? |
| [Phase 4](#phase-4) | Produk digital dan tagihan | F61–F70 | 10 | Produk mana yang diminta pelanggan dan disetujui mitra? |
| [Phase 5](#phase-5) | Analitik dan otomatisasi | F71–F80 | 10 | Data apa yang cukup andal untuk dipakai mengambil keputusan? |
| [Phase 6](#phase-6) | Multi-provider dan keandalan | F81–F90 | 10 | Gangguan apa yang membenarkan tambahan biaya dan kerumitan? |
| **Total** | | **F35–F90** | **56** | |

### Cara memakai daftar kerja

- **Tinggi** berarti didahulukan bila fase tersebut dipilih. **Sedang** menunggu fondasi dan bukti kebutuhan. **Rendah** dapat ditunda sampai manfaat dan risiko operasionalnya jelas. Prioritas Phase 5 dan 6 adalah usulan awal.
- **Prasyarat** menunjuk pekerjaan yang diperlukan sebelum rilis fitur. ID yang lebih besar dapat dikerjakan lebih dahulu. Contohnya F74 harus menyediakan perhitungan kontribusi sebelum F71 mengubah harga secara otomatis.
- **Uji penerimaan** merupakan kondisi yang harus dibuktikan. Tandai selesai hanya setelah fungsi, kegagalan yang relevan, hak akses dan dampak laporan lolos uji.
- Pilih beberapa fitur per rilis dan catat hasilnya. Tidak perlu menuntaskan semua kandidat dalam satu fase sebelum mengambil pekerjaan independen di fase berikutnya.

### Batas yang berlaku di semua fase

1. Pertahankan Nuxt 4 pada Cloudflare Workers, NestJS dan PostgreSQL di VPS, Prisma serta Bun Workspaces. Ukur kebutuhan kapasitas sebelum menambah layanan.
2. Pertahankan guest checkout. Jangan menautkan pembelian ke akun hanya berdasarkan nomor tujuan, alamat email atau nomor invoice.
3. DOKU Checkout tetap menjadi asumsi pembayaran awal dan DigiFlazz menjadi supplier awal. Kemampuan kanal, ketersediaan produk, tarif dan persetujuan mitra harus dibuktikan sebelum transaksi nyata. Contoh angka di sini merupakan simulasi.
4. Pisahkan status pembayaran, pengiriman, kasus dan refund. Ketika hasil provider masih ambigu, lakukan rekonsiliasi dengan referensi lama. Jangan menganggap timeout sebagai bukti gagal.
5. Gunakan waktu WIB pada antarmuka dan laporan. Simpan nominal dalam rupiah utuh. Bekukan rincian harga saat invoice dibuat dan lacak setiap koreksi melalui audit.
6. Pada notifikasi dan analitik, gunakan data seminimal mungkin. Lindungi nomor tujuan, kode voucher, token, bukti identitas dan tautan pembayaran.

## Pekerjaan yang memperluas MVP

| Dasar dari PRD | Tambahan yang dikerjakan |
|---|---|
| F12–F13 · Pesanan tamu dan akses terakhir | F35–F39 menambah akun sukarela, riwayat, pintasan beli ulang dan tujuan tersimpan. |
| F04–F06 · Harga, saldo dan status manual | F71–F72 menambah aturan otomatis yang bisa diuji, ditinjau dan dimatikan. |
| F20 dan F31 · Bukti hasil dan token terlindungi | F62–F65 memakai pola akses yang sama untuk kode voucher resmi. |
| F21 dan F27 · Dashboard dan laporan dasar | F73–F80 menambah pembandingan, peringatan dan analisis periode. |
| F24 dan F28 · Refund manual dan pencocokan dana | F88 serta F90 mengotomatiskan kasus yang dapat dibuktikan. Jalur manual tetap tersedia. |
| F18 dan F34 · Pemulihan pending dan simulasi gangguan | F81–F87 memperluas penanganan referensi lintas mitra, antrean dan keputusan pengalihan. |

## Phase 2

### Pengalaman pelanggan dan pembelian ulang

Bantu pembeli lama menyelesaikan pesanan berikutnya dengan lebih cepat. Pertahankan jalur tamu untuk pembeli yang hanya memerlukan satu transaksi.

**Urutan yang disarankan** — F38 dan F41 dapat dimulai dari MVP. Uji F40 hanya pada game yang punya sumber data tepercaya. Jalankan F35 → F37 dan F39 untuk pelanggan yang ingin akses lintas perangkat. Tambahkan F42 bila kontak terverifikasi dan kanal sudah siap.

**Ukuran hasil** — Bandingkan waktu median dari pemilihan produk sampai invoice, persentase pembelian ulang, dan jumlah laporan salah tujuan per 100 pengiriman sukses. Pisahkan hasil tamu dan akun.

### Daftar pekerjaan

- [x] **F35 · Registrasi dan login pelanggan** · Tinggi
  - **Prasyarat** — F12, F13, F26.
  - **Lingkup** — Pelanggan dapat mendaftar, memverifikasi email, masuk, memulihkan akses dan keluar. Bedakan sesi pelanggan, sesi tamu dan sesi admin. Tampilkan tawaran daftar sesudah pembelian.
  - **Uji penerimaan** — Selesaikan checkout sebagai tamu, buat akun lalu keluar. Order lama tidak berpindah otomatis berdasarkan email atau nomor tujuan. Sesi yang telah dicabut tidak bisa membuka data pribadi.

- [x] **F36 · Masuk dengan Google** · Sedang
  - **Prasyarat** — F35.
  - **Lingkup** — Tawarkan Google sebagai cara masuk tambahan. Pengguna yang sudah masuk dapat menautkan atau melepas metode autentikasi setelah membuktikan kepemilikan akun.
  - **Uji penerimaan** — Batalkan izin di tengah proses. Pengguna kembali ke halaman masuk tanpa akun ganda. Email yang sama tidak cukup untuk menggabungkan dua akun. Tolak pelepasan metode masuk terakhir.

- [x] **F37 · Riwayat transaksi lintas perangkat** · Tinggi
  - **Prasyarat** — F35, F19, F26.
  - **Lingkup** — Sediakan daftar berdasarkan tanggal, kategori dan status, detail invoice serta tautan bantuan. Izinkan klaim satu invoice tamu setelah bukti kepemilikan diperiksa dan pelanggan memberi persetujuan.
  - **Uji penerimaan** — Akun A melihat order miliknya di dua perangkat. Akun B tidak bisa membuka detail dengan mengganti nomor invoice. Klaim satu order tidak memindahkan riwayat tamu lainnya.

- [x] **F38 · Beli ulang dari invoice** · Tinggi
  - **Prasyarat** — F11, F12, F13, F20.
  - **Lingkup** — Tambahkan tombol Beli lagi pada invoice sukses milik pengguna. Isi ulang produk dan tujuan yang masih sah, ambil harga terkini, lalu buka konfirmasi. Tamu dapat memakai invoice aktif. F37 menambah pintasan dari riwayat.
  - **Uji penerimaan** — Ubah harga atau matikan SKU setelah transaksi pertama. Tampilkan harga baru atau pilihan pengganti. Klik tombol tidak langsung menagih, dan konfirmasi ganda hanya membuat satu order baru.

- [x] **F39 · Tujuan tersimpan** · Tinggi
  - **Prasyarat** — F35, F09, F29.
  - **Lingkup** — Simpan alias, game atau operator, ID dan zona sesuai izin pelanggan. Tampilkan tujuan tersamarkan pada daftar, sediakan ubah serta hapus, dan minta konfirmasi sebelum dipakai.
  - **Uji penerimaan** — Simpan dua ID game dengan zona berbeda. Memilih alias mengisi pasangan yang benar. Menghapus alias mencegah pemakaian berikutnya tanpa mengubah invoice lama.

- [x] **F40 · Validasi nickname game** · Tinggi
  - **Prasyarat** — F09, F11.
  - **Lingkup** — Untuk game dengan sumber lookup yang disetujui, periksa ID beserta zona dan tampilkan nickname sebelum konfirmasi. Tentukan per game apakah verifikasi wajib atau opsional. Batasi frekuensi pemeriksaan.
  - **Uji penerimaan** — Ubah ID saat respons pertama masih berjalan. Abaikan hasil lama. ID tidak ditemukan, layanan gangguan dan nama terverifikasi memiliki tampilan berbeda. Jangan mengklaim verifikasi saat hanya memeriksa format.

- [x] **F41 · Deteksi operator otomatis** · Tinggi
  - **Prasyarat** — F29, F30.
  - **Lingkup** — Sarankan operator dari nomor yang dinormalisasi dan petakan ke katalog aktif. Izinkan koreksi pengguna serta validasi ulang sebelum checkout.
  - **Uji penerimaan** — Format 08 dan +62 untuk nomor yang sama memberi saran konsisten. Nomor tidak dikenal menawarkan pilihan manual. Mengganti operator menghapus nominal yang tidak cocok.

- [ ] **F42 · Notifikasi WhatsApp** · Tinggi
  - **Prasyarat** — F15, F19, F24, F25.
  - **Lingkup** — Tawarkan persetujuan pengiriman ke nomor kontak yang dibuktikan pemiliknya. Pisahkan nomor kontak dari tujuan top-up. Kirim pembaruan pembayaran, hasil akhir dan refund melalui kanal resmi.
  - **Uji penerimaan** — Pembelian untuk orang lain hanya mengirim kabar ke kontak yang disetujui. Dua callback identik memicu satu pesan. Pesan tanpa token PLN atau tautan akses rahasia. Kegagalan pesan tidak mengubah transaksi.

- [x] **F43 · Notifikasi email** · Sedang
  - **Prasyarat** — F19, F24.
  - **Lingkup** — Kirim ringkasan transaksi ke alamat terverifikasi yang dipilih pembeli. Kelola pilihan kanal, percobaan ulang terbatas dan alamat yang gagal menerima pesan.
  - **Uji penerimaan** — Kirim ulang event lama setelah order sukses. Email tidak mundur ke status pending. Alamat gagal ditandai dan invoice web tetap tersedia.

- [x] **F44 · Unduh invoice PDF** · Sedang
  - **Prasyarat** — F13, F19, F20, F24.
  - **Lingkup** — Sediakan unduhan dari detail order setelah pemeriksaan hak akses. Cantumkan nomor, waktu WIB, rincian produk, potongan, total, status dan refund. Pisahkan token atau kode voucher dari bukti pembayaran.
  - **Uji penerimaan** — PDF dari transaksi yang dikembalikan memuat status dan nominal refund yang benar. Browser tanpa akses ditolak. Tidak ada nomor tujuan lengkap, rahasia pembayaran atau token.

- [x] **F45 · Produk favorit** · Rendah
  - **Prasyarat** — F35, F07.
  - **Lingkup** — Pelanggan dapat menandai dan menghapus produk favorit lintas perangkat. Tampilkan ketersediaan dan harga terkini setiap kali daftar dibuka.
  - **Uji penerimaan** — Dua ketukan simpan tidak menggandakan produk. SKU yang dinonaktifkan tetap dikenali, tetapi tidak bisa dibeli dari daftar favorit.

- [x] **F46 · Mode gelap** · Rendah
  - **Prasyarat** — F07, F19, F33.
  - **Lingkup** — Sediakan tema terang, gelap dan mengikuti sistem. Terapkan token warna pada katalog, formulir, invoice dan dialog. Simpan preferensi perangkat.
  - **Uji penerimaan** — Periksa kedua tema pada 320 px dan 1280 px. Harga, fokus keyboard, status, teks kesalahan dan tombol tetap terbaca. Tema tidak menimpa halaman pembayaran eksternal.

- [x] **F47 · Progressive Web App** · Rendah
  - **Prasyarat** — F13, F19, F33.
  - **Lingkup** — Sediakan manifest, ikon, pemasangan pada perangkat yang mendukung dan halaman offline. Cache hanya aset publik yang aman. Muat ulang harga dari server saat koneksi pulih.
  - **Uji penerimaan** — Putus jaringan setelah checkout. Aplikasi menjelaskan status belum diperbarui dan tidak mengantrekan pembayaran offline. Logout lalu buka ulang tanpa jaringan. Invoice dan token tidak tersedia dari cache.

### Keputusan rilis Phase 2

**27 Desember 2026 · F38 dan F41** — Pengujian lokal dengan PostgreSQL sementara, Chromium dan data simulasi lulus 37/37 (`bun run test:browser`).

- **F38** — Harga uji berubah dari Rp25.000 ke Rp26.000. Konfirmasi menampilkan harga terbaru dan tujuan tersamar tanpa membuat order. SKU nonaktif menawarkan katalog, gangguan jaringan menawarkan percobaan ulang. Sesi lain ditolak dan dua konfirmasi dengan kunci sama menghasilkan satu invoice baru.
- **F41** — Format 08 dan +62 memberi saran yang sama. Saat saran hilang, operator dan nominal lama dikosongkan. Pilihan manual tetap tersedia dan server menolak nomor yang tidak cocok dengan prefiks SKU.

**27 Desember 2026 · F35–F37, F39 dan F45** — Seluruh 44 tes lokal lulus dengan PostgreSQL sementara, Chromium dan simulasi provider (`bun run test:browser`).

- **F35 dan F36** — Kode verifikasi dan pemulihan hanya berlaku sekali. Reset mencabut sesi di kedua perangkat. Pembatalan Google, penautan dengan sandi dan penolakan pelepasan metode terakhir sudah diuji.
- **F37** — Klaim memindahkan satu invoice. Server menolak akses sesi tamu lama dan akun lain ke invoice dan token PLN tersebut. Dua perangkat dengan kunci upaya yang sama mendapat satu invoice.
- **F39 dan F45** — Pengujian mencakup dua zona game, perubahan dan penghapusan tujuan, pergantian akun, favorit ganda serta penonaktifan SKU. Produk favorit yang tidak tersedia tetap terlihat tanpa tautan pembelian.

Uji pengiriman Mailketing, pengalihan Google dan checkout tamu saat layanan akun terganggu di staging sebelum pilot. Jika terjadi kebocoran akses, tutup fitur akun terkait dan periksa sesi yang terdampak.

**27 Desember 2026 · F40, F43, F44, F46 dan F47** — Seluruh 46 tes lokal lulus dengan PostgreSQL sementara, Chromium dan simulasi provider (`bun run test:browser`).

- **F40** — GGapi dapat diaktifkan per game. Pengujian mencakup perubahan tujuan saat respons tertunda, ID tidak ditemukan, gangguan layanan dan penolakan checkout tanpa bukti yang cocok.
- **F43** — Pengujian mencakup persetujuan, deduplikasi, pengabaian status lama, pengembalian dana dan jeda setelah lima kegagalan. Kegagalan email tidak mengubah hasil top-up.
- **F44** — PDF memeriksa hak akses tamu dan akun. Refund utama dan tambahan tercantum tanpa bukti internal, token atau tujuan lengkap.
- **F46 dan F47** — Tema manual dan sistem diuji pada lebar 320–1280 px. Saat koneksi pulih, toko memuat ulang harga tanpa membuat order. Cache aplikasi hanya memuat halaman offline publik.

F42 (WhatsApp) ditunda atas permintaan pemilik. Sebelum rilis, uji pemetaan game dan kuota GGapi, email transaksi Mailketing dan pemasangan PWA pada perangkat sasaran.

## Phase 3

### Pemasaran dan loyalitas

Ukur seberapa banyak penjualan tambahan yang masih memberi kontribusi positif setelah diskon, biaya kanal dan komisi.

**Urutan yang disarankan** — Mulai F60 agar ada data pembanding. Lanjutkan F59 dan F50 untuk akuisisi, lalu F48 sebelum F49. Uji satu cara memberi insentif dalam setiap percobaan agar dampaknya bisa dibaca.

**Ukuran hasil** — Ukur rasio invoice terbayar terhadap invoice kampanye yang masa bayarnya sudah selesai. Bandingkan kontribusi per order dan total kontribusi dengan kelompok tanpa promo yang sebanding. Catat potongan yang benar-benar ditanggung toko.

### Daftar pekerjaan

- [x] **F48 · Voucher dan kode promo** · Tinggi
  - **Prasyarat** — F04, F11, F12, F27.
  - **Lingkup** — Admin menentukan diskon, SKU, minimum pembelian, periode WIB, batas per pengguna, pagu dan kuota. Tampilkan harga sebelum diskon, nilai potongan, total dan sebab penolakan.
  - **Uji penerimaan** — Dua pembeli mencoba kuota terakhir. Hanya satu memperoleh reservasi. Lepas kuota setelah kedaluwarsa final. Pengulangan callback tidak memotong kuota lagi.

- [x] **F49 · Flash sale** · Tinggi
  - **Prasyarat** — F48, F06.
  - **Lingkup** — Jadwalkan harga khusus dengan waktu server dan kuota. Tampilkan sisa waktu, kondisi habis dan harga normal sesudah kampanye. Lindungi invoice yang sudah disetujui.
  - **Uji penerimaan** — Ubah jam perangkat dan buka dua tab tepat saat promo berakhir. Checkout mengikuti waktu server. Harga yang sudah terkunci tidak berubah.

- [x] **F50 · Pengelolaan banner** · Tinggi
  - **Prasyarat** — F07, F08.
  - **Lingkup** — Admin dapat membuat draf, meninjau versi ponsel, menjadwalkan, mengurutkan dan mencabut banner. Gunakan tautan tujuan yang diizinkan serta teks alternatif.
  - **Uji penerimaan** — Banner kedaluwarsa hilang setelah masa cache. Produk tujuan yang ditutup tidak menawarkan checkout. Beranda tetap berfungsi bila gambar gagal dimuat.

- [x] **F51 · Harga khusus member** · Sedang
  - **Prasyarat** — F35, F04, F48.
  - **Lingkup** — Konfigurasikan harga pelanggan masuk per SKU. Tunjukkan penghematan dan aturan kombinasi dengan voucher. Periksa kelayakan kembali saat membuat order.
  - **Uji penerimaan** — Logout sebelum checkout memicu konfirmasi harga baru. Satu order tidak mendapat potongan ganda saat aturan mengizinkan hanya satu penawaran.

- [x] **F52 · Membership Silver, Gold dan Platinum** · Sedang
  - **Prasyarat** — F37, F51, F27.
  - **Lingkup** — Admin menetapkan ambang dan periode evaluasi berdasarkan transaksi sukses bersih. Tampilkan progres, manfaat, tanggal evaluasi dan riwayat perubahan tingkat.
  - **Uji penerimaan** — Akun di batas kenaikan hanya naik sekali. Refund memengaruhi evaluasi berikutnya sesuai kebijakan. Perhitungan ulang tidak mengubah harga invoice lama.

- [x] **F53 · Poin loyalitas** · Sedang
  - **Prasyarat** — F35, F48, F24.
  - **Lingkup** — Catat perolehan, penukaran, kedaluwarsa dan pembalikan poin dalam riwayat terpisah. Terbitkan sesudah pengiriman sukses dan gunakan untuk diskon sesuai batas.
  - **Uji penerimaan** — Callback sukses berulang hanya memberi satu kredit. Dua checkout tidak dapat memakai poin yang sama. Refund mengoreksi perolehan dengan catatan baru yang dapat ditelusuri.

- [x] **F54 · Program referral** · Sedang
  - **Prasyarat** — F35, F48, F60.
  - **Lingkup** — Sediakan kode undangan, status calon penerima dan syarat transaksi pertama. Usulan hadiah berupa voucher setelah transaksi memenuhi syarat dan masa pemeriksaan selesai.
  - **Uji penerimaan** — Undangan diri sendiri ditolak. Dua kode yang digunakan satu pelanggan tidak membayar dua hadiah. Transaksi gagal atau dikembalikan sebelum validasi tidak memenuhi syarat.

- [x] **F55 · Program afiliasi** · Sedang
  - **Prasyarat** — F60, F27, F24.
  - **Lingkup** — Admin menyetujui mitra, masa atribusi, besaran komisi serta jadwal verifikasi. Mitra melihat konversi agregat, komisi tertunda, sah dan dibatalkan tanpa data tujuan pelanggan.
  - **Uji penerimaan** — Dua tautan mendahului satu pesanan. Satu aturan atribusi menentukan satu penerima. Refund membatalkan komisi yang belum dibayar atau mencatat koreksi bila sudah dibayar.

- [x] **F56 · Cashback promosi** · Sedang
  - **Prasyarat** — F48, F53, F24.
  - **Lingkup** — Pilot menggunakan kredit diskon untuk pembelian berikutnya. Nyatakan bentuk manfaat, waktu terbit, batas penggunaan dan kedaluwarsa sebelum bayar. Jangan menjanjikan dana tunai pada pilot ini.
  - **Uji penerimaan** — Pesanan sukses mendapat satu manfaat. Refund membalik manfaat sesuai aturan yang ditampilkan. Kredit yang kedaluwarsa tidak dapat dipakai dan tidak bisa dicairkan.

- [x] **F57 · Bundel produk** · Rendah · Lulus uji lokal, menunggu uji refund parsial di sandbox sebelum rilis
  - **Prasyarat** — F12, F17, F24, F27.
  - **Lingkup** — Tampilkan isi, tujuan dan alokasi harga tiap komponen. Tambahkan order induk dan baris pengiriman tersendiri dengan referensi unik. Siapkan status parsial dan penanganan pengembalian per komponen.
  - **Uji penerimaan** — Dari dua komponen, satu sukses dan satu gagal final. Komponen sukses tidak dikirim ulang. Total alokasi sesuai invoice dan penyelesaian komponen gagal dapat diaudit.
  - [ ] **Syarat rilis F57** — Uji refund parsial bersama petugas refund di sandbox. Sebelum membuka penjualan bundel, cocokkan nominal refund dengan subtotal bersih komponen gagal dan periksa bukti serta laporan.

- [x] **F58 · Blog dan panduan game** · Sedang · Lulus uji lokal
  - **Prasyarat** — F07, F25.
  - **Lingkup** — Sediakan draf, pratinjau, publikasi, jadwal dan arsip. Prioritaskan panduan menemukan ID, zona atau syarat produk. Beri tautan ke katalog yang sesuai.
  - **Uji penerimaan** — Draf tidak dapat diakses publik. Mengarsipkan tulisan menghapusnya dari indeks internal. Tautan produk yang sudah ditutup tidak mengarahkan pembaca ke checkout buntu.

- [x] **F59 · SEO halaman game dan produk** · Tinggi
  - **Prasyarat** — F03, F07.
  - **Lingkup** — Tentukan URL kanonis, judul, deskripsi, konten unik, tautan internal dan sitemap untuk produk publik. Pilih prerender atau SSR sesuai pengukuran di Workers.
  - **Uji penerimaan** — Periksa HTML awal tanpa JavaScript. Nama produk dan petunjuk terbaca. Pencarian berparameter tidak menghasilkan halaman duplikat dalam sitemap. Invoice, akun dan admin tetap privat.

- [x] **F60 · Analitik kampanye** · Tinggi
  - **Prasyarat** — F12, F15, F20, F27.
  - **Lingkup** — Hubungkan kunjungan, pemilihan SKU, invoice, pembayaran dan pengiriman dengan ID kampanye. Tetapkan aturan atribusi dan pisahkan data agregat dari identitas pembeli.
  - **Uji penerimaan** — Refresh serta webhook berulang tidak menggandakan konversi. Cocokkan potongan dan hasil akhir dengan laporan order. Parameter URL sensitif tidak masuk analitik.

### Keputusan rilis Phase 3

**28 Desember 2026 · Batch 3** — Lihat [alur bundel dan panduan](../README.md#batch-3--bundel-dan-panduan).

- **F57** — Dalam simulasi invoice Rp24.899, komponen Rp12.399 sukses satu kali. Pemeriksaan ulang memakai referensi yang sama untuk komponen kedua. Setelah kegagalan final, admin mengonfirmasi refund Rp12.500. Laporan mencatat kontribusi Rp1.899 setelah modal dan biaya kanal.
- **F58** — Uji draf, jadwal WIB, pratinjau, arsip dan tautan produk. Artikel dan banner terkait hilang dari tampilan publik saat artikel diarsipkan. Produk tanpa SKU aktif memakai tautan katalog umum.
- **Batas pilot** — Satu produk utama game, pulsa atau paket data ditambah satu SKU pulsa atau paket data yang berbeda. Refund tetap manual dengan bukti. Sebelum membuka penjualan, uji alur parsial bersama petugas refund di sandbox.

**28 Desember 2026 · Batch 2A dan 2B** — Uji lokal memakai PostgreSQL sementara dan Chromium dengan layanan simulasi. Lihat [pengaturan program dan batas operasional](../README.md#batch-2a-dan-2b--loyalitas-dan-afiliasi).

- **F51 dan F52** — Checkout menolak potongan ganda dan meminta konfirmasi harga tamu saat sesi berakhir. Transaksi tepat di ambang menaikkan tingkat sekali. Perhitungan ulang setelah koreksi mempertahankan total invoice lama.
- **F53 dan F56** — Callback ulang hanya menghasilkan satu kredit per jenis. Dua upaya bersamaan menghasilkan satu penukaran. Pengujian mencakup invoice kedaluwarsa, saldo habis masa berlaku dan koreksi setelah cashback dipakai.
- **F54 dan F55** — Kode sendiri dan kode kedua ditolak. Uji dua tautan per tab, verifikasi bersamaan, agregat mitra, pembayaran komisi manual serta koreksi komisi sebelum dan sesudah pencatatan pembayaran.
- **Batas pilot** — Default nonaktif. Pemilik menetapkan ambang, potongan, perolehan, batas, masa berlaku, dan mitra sebelum aktivasi. Pembalikan manfaat setelah pengiriman sukses diuji dengan simulasi pada fungsi koreksi. F24 tetap membatasi refund utama operasional pada pengiriman gagal. Tidak ada pembayaran komisi otomatis.

**28 Desember 2026 · Batch 1** — Pengujian lokal menggunakan PostgreSQL sementara, Chromium dan simulasi layanan eksternal.

- **F48 dan F49** — Dua checkout berebut sisa pagu Rp999 dengan potongan Rp500. Hanya satu memperoleh potongan. Server mempertahankan harga saat permintaan diulang setelah promo berakhir. Pengujian juga mencakup batas akun lintas perangkat dan dua tab dengan jam perangkat berbeda.
- **F50** — Pratinjau ponsel, teks alternatif, gambar cadangan, penolakan tautan luar dan penyaringan banner kedaluwarsa atau produk nonaktif telah diuji.
- **F59** — HTML awal memuat tautan dan petunjuk produk. Sitemap mengecualikan parameter URL dan halaman privat. Periksa latensi SSR di Workers serta konfigurasi origin publik sebelum membuka pengindeksan.
- **F60** — Kunjungan berulang di tab yang sama tidak menambah hitungan dalam jendela 30 menit. Pengulangan webhook dan pembayaran tambahan tidak menggandakan konversi. Validasi laporan memakai batas hari WIB.

Simulasikan kuota terakhir, promo berakhir saat checkout dan refund. Hentikan kampanye bila pagu terlampaui atau produk dijual di bawah batas kontribusi. Harga terkunci tetap dihormati.

## Phase 4

### Ekspansi produk digital dan tagihan

Perluas katalog berdasarkan permintaan yang tercatat dan kemampuan menelusuri bukti pengiriman. Setiap SKU perlu verifikasi ketersediaan, biaya, cakupan, hak distribusi dan dukungan penyelesaian masalah.

**Urutan yang disarankan** — Pilih satu kategori berdasarkan permintaan. Jalur voucher dimulai F62 lalu salah satu F63–F65. Jalur tagihan dimulai F66 lalu satu penyedia F67–F70. F61 dapat diuji terpisah setelah persetujuan mitra.

**Ukuran hasil** — Ukur kontribusi aktual per kategori, tingkat gagal, umur pending dan jumlah kasus per 100 transaksi. Untuk tagihan, pantau dana diterima tanpa bukti pelunasan. Untuk voucher, pantau kode yang tidak tersedia setelah sukses.

### Daftar pekerjaan

- [ ] **F61 · Top-up e-wallet** · Tinggi
  - **Prasyarat** — F03, F11, F17, F28.
  - **Lingkup** — Aktifkan satu merek dan nominal terpilih setelah disetujui mitra. Tampilkan penyedia, nomor tujuan, nilai yang diterima, biaya dan total pembayaran. Terapkan batas nominal per kanal.
  - **Uji penerimaan** — Nomor salah format atau nominal di luar batas tidak dapat dibayar. Perubahan penyedia membatalkan nominal lama. Pending tidak memicu pengiriman kedua.

- [ ] **F62 · Voucher game digital** · Tinggi
  - **Prasyarat** — F20, F26, F31.
  - **Lingkup** — Pisahkan pembelian kode voucher dari top-up langsung. Tampilkan wilayah, platform, ketentuan penukaran dan masa berlaku. Gunakan akses terlindungi untuk membuka dan menyalin kode.
  - **Uji penerimaan** — Hanya pemilik invoice dapat membuka kode. Kode tidak muncul pada daftar, analitik, notifikasi atau PDF. Supplier sukses tanpa kode membuka kasus dan tidak memesan ulang.

- [ ] **F63 · Steam Wallet** · Tinggi
  - **Prasyarat** — F62.
  - **Lingkup** — Kurasi produk resmi menurut wilayah dan mata uang. Tampilkan syarat akun yang kompatibel dan petunjuk penukaran sebelum konfirmasi.
  - **Uji penerimaan** — Uji SKU dengan dua wilayah berbeda. Wilayah dan mata uang tampil konsisten dari katalog hingga invoice. Hentikan SKU bila persyaratan kompatibilitasnya belum pasti.

- [ ] **F64 · Google Play Voucher** · Sedang
  - **Prasyarat** — F62.
  - **Lingkup** — Aktifkan hanya SKU resmi yang masih tersedia dan diizinkan untuk pasar tujuan. Verifikasi status distribusi, masa berlaku serta ketentuan wilayah sebelum publikasi.
  - **Uji penerimaan** — SKU tanpa bukti ketersediaan terkini tetap nonaktif. Saat penjualan dihentikan, akses pada bukti pembelian lama dan bantuan tetap berfungsi.

- [ ] **F65 · Voucher hiburan resmi** · Sedang
  - **Prasyarat** — F62.
  - **Lingkup** — Tampilkan jenis paket, durasi, wilayah, batas akun baru atau lama dan petunjuk aktivasi. Batasi katalog pada kode resmi yang boleh dijual kembali.
  - **Uji penerimaan** — Pembeli dapat membedakan paket uji coba dan perpanjangan sebelum bayar. Toko tidak meminta kata sandi akun layanan. Paket tidak tersedia bila status distribusinya belum jelas.

- [ ] **F66 · PLN pascabayar dan dasar pembayaran tagihan** · Sedang
  - **Prasyarat** — F11, F15, F23, F28.
  - **Lingkup** — Bangun alur cek tagihan, konfirmasi nominal beserta biaya, penerimaan pembayaran dan pelunasan melalui supplier. Bedakan jelas dari token prabayar. Simpan ID tagihan, periode, masa berlaku dan nomor bukti bayar.
  - **Uji penerimaan** — Tagihan sudah lunas tidak dapat dipesan lagi. Jika nilai berubah sebelum bayar, minta persetujuan baru. Jika berubah setelah dana masuk, tahan di pemeriksaan tanpa menaikkan tagihan atau membayar dua kali.

- [ ] **F67 · PDAM** · Sedang
  - **Prasyarat** — F66.
  - **Lingkup** — Pilih daerah dan penyedia sebelum nomor pelanggan. Tampilkan periode, tagihan, denda bila ada dan biaya. Sediakan informasi daerah yang dilayani serta jam gangguan.
  - **Uji penerimaan** — Nomor pelanggan sama di dua daerah tidak tertukar. Saat pengguna mengganti daerah, hasil cek lama gugur. Bukti pelunasan menyertakan penyedia yang benar.

- [ ] **F68 · BPJS** · Sedang
  - **Prasyarat** — F66.
  - **Lingkup** — Buka hanya jenis tagihan yang disetujui mitra. Tampilkan ringkasan minimum untuk konfirmasi, jumlah periode yang berlaku dan total. Batasi informasi identitas di layar dan bukti.
  - **Uji penerimaan** — Hasil tidak ditemukan, sudah dibayar dan layanan sibuk dapat dibedakan. Data anggota tidak muncul pada URL, notifikasi atau laporan agregat.

- [ ] **F69 · Tagihan internet** · Sedang
  - **Prasyarat** — F66.
  - **Lingkup** — Kelompokkan penyedia berdasarkan jenis layanan. Tampilkan identitas pelanggan tersamar, periode, jumlah dan biaya dari hasil cek terbaru.
  - **Uji penerimaan** — Mengganti penyedia membatalkan hasil cek sebelumnya. Tagihan ganda untuk penyedia, pelanggan dan periode yang sama dicegah. Status sukses menampilkan referensi pelunasan.

- [ ] **F70 · Angsuran multifinance** · Rendah
  - **Prasyarat** — F66, F28.
  - **Lingkup** — Uji satu mitra resmi. Konfirmasi nomor kontrak tersamar, periode, angsuran dan denda yang dikembalikan mitra. Sediakan bantuan untuk perbedaan saldo tagihan.
  - **Uji penerimaan** — Tolak pelunasan bila periode atau nominal belum pasti. Gangguan setelah dana diterima membuka kasus dengan referensi yang sama dan menghentikan pengulangan otomatis yang berisiko.

### Keputusan rilis Phase 4

**F61 · Simulasi lokal** — Dompet Demo hanya menerima SKU WALLET-10 senilai Rp10.000. Uji penolakan nomor dan nominal yang salah, pergantian penyedia, rincian biaya, serta pemeriksaan pengiriman tertunda dengan referensi yang sama. F61 tetap terbuka sampai mitra menyetujui produk dan batas kanal serta pengujian sandbox lulus.

**F62 · Simulasi lokal** — Arena Demo memakai SKU VOUCHER-10 senilai Rp10.000 tanpa ID pemain. Uji akses kode oleh pemilik invoice, perpindahan akses setelah klaim akun, kerahasiaan kode dan penerimaan kode susulan tanpa pengiriman ulang. F62 tetap terbuka sampai hak distribusi, wilayah, platform dan syarat penukaran dikonfirmasi mitra serta pengujian sandbox lulus.

**F63–F65 · Simulasi lokal** — Steam Wallet Demo membedakan wilayah Indonesia (IDR) dan Amerika Serikat (USD). Google Play Demo memerlukan verifikasi distribusi simulasi setiap 24 jam. Sinema Demo membedakan uji coba akun baru dari perpanjangan akun aktif. Nilai dan persyaratan ini hanya untuk data uji. Ketiga fitur tetap terbuka sampai tersedia bukti distribusi resmi dan hasil uji mitra. Sepakati pula penanganan kasus ketika supplier menyatakan sukses tetapi kode tidak pernah diterima, serta pengujian sandbox lulus.

**F66–F70 · Simulasi lokal** — [Panduan tagihan](../README.md#batch-4--simulasi-tagihan-f66f70) mencakup tujuh SKU fiktif, hasil cek lima menit, pencegahan pembayaran ganda lintas sesi dan pemeriksaan manual dengan referensi awal. Kelima fitur tetap terbuka untuk verifikasi izin, jenis tagihan BPJS, perjanjian mitra multifinance dan pengujian sandbox lulus per penyedia. Jangan menerima dana nyata.

Buka per SKU dan per penyedia setelah uji sukses, gangguan, kesalahan tujuan, perubahan nilai dan pelacakan hasil. Matikan hanya kategori yang bermasalah. Pertahankan akses ke bukti lama dan penanganan order terbayar.

## Phase 5

### Analitik dan otomatisasi operasional

Bantu pemilik mengenali produk merugi, saldo hampir habis dan gangguan supplier sebelum dampaknya meluas. Gunakan data transaksi MVP sebagai sumber awal.

**Urutan yang disarankan** — Mulai F73, F74 dan F79. Bandingkan hasilnya dengan laporan manual. Jalankan F71 dan F72 dalam mode simulasi sebelum sistem boleh mengubah harga atau ketersediaan.

**Ukuran hasil** — Ukur selisih kontribusi terhadap laporan aktual, lama deteksi gangguan, frekuensi saldo habis dan persentase peringatan yang memang memerlukan tindakan. Tampilkan jumlah sampel dan usia data.

### Daftar pekerjaan

- [x] **F71 · Harga jual dinamis** · Tinggi
  - **Prasyarat** — F04, F27, F74.
  - **Lingkup** — Admin menetapkan batas perubahan, kontribusi minimum, pembulatan dan pengecualian. Jalankan simulasi pada data lama terlebih dahulu. Catat alasan dan harga sebelum serta sesudah setiap perubahan.
  - **Uji penerimaan** — Lonjakan modal di luar batas menahan SKU untuk pemeriksaan. Invoice lama tidak berubah. Mematikan aturan mengembalikan pengaturan manual tanpa mengabaikan perlindungan margin.

- [x] **F72 · Penonaktifan SKU otomatis** · Tinggi
  - **Prasyarat** — F06, F73.
  - **Lingkup** — Tetapkan ambang kegagalan per SKU, ukuran sampel minimum, waktu tunggu dan syarat pembukaan kembali. Bedakan gangguan supplier dari kesalahan input pelanggan.
  - **Uji penerimaan** — Satu kegagalan pada volume kecil tidak menutup produk. Lonjakan kegagalan terkonfirmasi menahan checkout baru. Pemulihan otomatis tidak mengaktifkan produk yang dimatikan admin.

- [x] **F73 · Kinerja supplier** · Tinggi
  - **Prasyarat** — F17, F18, F28.
  - **Lingkup** — Kelompokkan tingkat sukses, kegagalan, umur pending dan waktu pengiriman persentil ke-95 per supplier, SKU dan periode. Tampilkan jumlah sampel dan penyebab gangguan.
  - **Uji penerimaan** — Dari 100 order, 92 sukses, 3 gagal final dan 5 pending harus terlihat terpisah. Cek status berulang tidak menambah jumlah order. Durasi diukur dari pengiriman awal sampai hasil akhir.

- [x] **F74 · Analisis kontribusi per SKU** · Tinggi
  - **Prasyarat** — F27, F28.
  - **Lingkup** — Perluas laporan MVP dengan perbandingan antarperiode, kanal, kategori, SKU dan kampanye. Bedakan biaya aktual dan estimasi. Identifikasi produk beromzet tinggi dengan kontribusi negatif.
  - **Uji penerimaan** — Tampilkan simulasi penjualan Rp24.500 dengan diskon toko Rp1.000, modal Rp22.000 dan biaya aktual Rp600. Kontribusi Rp900. Klik angka untuk menelusuri data sumber.

- [x] **F75 · Analitik pelanggan** · Sedang
  - **Prasyarat** — F35, F37, F60.
  - **Lingkup** — Kelompokkan pelanggan menurut bulan pembelian sukses pertama dan ukur pembelian kembali dalam 30 hari. Tampilkan kelompok tamu secara terpisah dan jelaskan keterbatasan identifikasi.
  - **Uji penerimaan** — Pembelian sukses kedua oleh akun sama dihitung satu pelanggan kembali. Order gagal tidak dihitung. Akun yang belum melewati 30 hari tidak masuk kelompok evaluasi lengkap.

- [x] **F76 · Perkiraan kebutuhan deposit** · Sedang
  - **Prasyarat** — F05, F27, F73.
  - **Lingkup** — Mulai dari rata-rata penggunaan saldo per hari dan jam, bedakan hari biasa dan akhir pekan bila cukup data. Tampilkan perkiraan waktu saldo habis, kisaran kebutuhan serta usia data.
  - **Uji penerimaan** — Uji ulang terhadap data historis dan tampilkan selisih prediksi. Jika riwayat minim atau saldo usang, tampilkan data belum cukup. Sistem tidak memindahkan dana otomatis.

- [x] **F77 · Deteksi transaksi tidak wajar** · Tinggi
  - **Prasyarat** — F22, F23, F28.
  - **Lingkup** — Gunakan aturan yang bisa dijelaskan, misalnya frekuensi percobaan atau perubahan tujuan yang tidak wajar. Mulai dengan penandaan untuk ditinjau. Catat alasan, hasil dan koreksi admin.
  - **Uji penerimaan** — Skenario uji membuka satu kasus meski sinyal berulang. Admin bisa menandai salah deteksi. Peringatan tidak otomatis menyita dana, membuat refund atau mengirim ulang produk.

- [x] **F78 · Laporan keuangan terjadwal** · Sedang
  - **Prasyarat** — F27, F28, F74.
  - **Lingkup** — Buat ringkasan harian dan mingguan WIB dengan penerimaan, modal, biaya, refund dan selisih. Sediakan unduhan dengan kontrol akses dan riwayat revisi.
  - **Uji penerimaan** — Pekerjaan yang dijalankan ulang tidak menggandakan laporan atau notifikasi. Settlement terlambat menghasilkan revisi bernomor dan jejak perubahan.

- [x] **F79 · Bot Telegram untuk admin** · Tinggi
  - **Prasyarat** — F05, F21, F23.
  - **Lingkup** — Izinkan kanal admin terdaftar menerima peringatan saldo menipis, transaksi macet dan pemulihan layanan. Kelompokkan insiden serupa serta sediakan tautan ke panel yang memerlukan login.
  - **Uji penerimaan** — Sepuluh event dari insiden sama menghasilkan satu rangkuman sesuai masa jeda. Bot tidak menampilkan tujuan pembeli, kode voucher atau kemampuan mencairkan dana. Kegagalan bot tidak menghambat order.

- [x] **F80 · Dashboard kesehatan bisnis** · Sedang
  - **Prasyarat** — F21, F73, F74.
  - **Lingkup** — Satukan ketersediaan produk, tingkat sukses, umur kasus tertua, saldo, kontribusi dan waktu terakhir data diperbarui. Setiap indikator membuka daftar sumber.
  - **Uji penerimaan** — Hentikan salah satu sumber data. Kartu menandai data usang dan mempertahankan nilai terakhir. Jumlah kasus dan kontribusi cocok dengan laporan pada rentang tanggal yang sama.

### Keputusan rilis Phase 5

**[Batch 3–5 · F75–F78 dan F80](../README.md#batch-35--kesehatan-toko-dan-laporan-admin) · 29 Desember 2026** — Seluruh 84 tes lokal lulus dengan PostgreSQL dan Chromium. Uji mencakup pembelian ulang, prediksi deposit, koreksi salah deteksi, revisi settlement, unduhan CSV dan tampilan saat sumber data gagal. Agregasi F73 terhadap 100.000 sampel sintetis dengan 10 SKU mengembalikan 10 baris (1.811 byte JSON). Uji beban staging dan kalibrasi ambang aktivitas masih diperlukan.

**[Batch 2 · F71 dan F72](../README.md#batch-2--harga-dinamis-dan-gangguan-sku) · 29 Desember 2026** — Hanya simulasi lokal penuh. Seluruh 81 tes lulus dengan PostgreSQL dan Chromium. Harga Rp24.500 berubah menjadi Rp25.000 setelah pratinjau, lalu kembali ke markup manual. Lonjakan modal menahan checkout tanpa mengubah invoice lama. Dua kegagalan terkonfirmasi memicu penahanan pada ambang uji, sementara kesalahan input dikecualikan. Pemulihan tidak menyalakan SKU yang dimatikan admin. Kalibrasi ambang dan validasi penyebab gangguan diperlukan sebelum perluasan ke penyedia eksternal.

**[Batch 1 · F73, F74 dan F79](../README.md#batch-1--analitik-operasional-dan-peringatan-admin) · 29 Desember 2026** — Seluruh 77 tes lokal lulus dengan PostgreSQL dan Chromium. Dari 100 sampel pengiriman, laporan memisahkan 92 sukses, 3 gagal dan 5 pending. Contoh kontribusi menghasilkan Rp900. Total per SKU, kategori, kanal dan kampanye cocok dengan laporan keuangan pada data uji. Sepuluh pemeriksaan serentak untuk insiden yang sama menghasilkan satu pesan simulasi.

Sebelum rilis, cocokkan laporan dengan catatan manual di staging dan uji pengiriman serta pemulihan pada kanal Telegram privat admin. Bot nonaktif secara bawaan dan selama simulasi supplier.

Admin dapat menjelaskan dan membatalkan setiap perubahan otomatis. Ketika data usang, hentikan perubahan baru, pertahankan pengamanan saldo dan harga, serta beri tahu operator.

## Phase 6

### Multi-provider dan keandalan transaksi

Kurangi dampak gangguan satu penyedia tanpa menambah risiko pengiriman atau pengembalian ganda. Investasi ini masuk akal bila catatan insiden, kapasitas atau biaya menunjukkan kebutuhan.

**Urutan yang disarankan** — Untuk supplier, mulai F81 → F84 dan F85 → F83. Untuk pekerjaan finansial, mulai F87 dan F88. Uji F82 secara terpisah. Aktifkan F86 atau F90 hanya setelah uji gangguan dan pemeriksaan bukti lulus.

**Ukuran hasil** — Ukur tingkat sukses per penyedia, waktu pemulihan, nilai selisih yang belum terjelaskan, serta jumlah pengiriman atau refund ganda. Target untuk duplikasi finansial adalah nol.

### Daftar pekerjaan

- [x] **F81 · Integrasi beberapa supplier** · Tinggi
  - **Prasyarat** — F03, F17, F18, F28.
  - **Lingkup** — Pisahkan SKU toko dari penawaran supplier. Petakan dua penawaran setara beserta nominal, wilayah, skema tujuan, biaya, status dan referensi. Aktifkan pilihan manual terbatas pada satu SKU uji.
  - **Uji penerimaan** — Salah satu supplier dinonaktifkan tanpa menutup SKU yang memiliki alternatif layak. Pesanan yang sudah dikirim tetap terikat pada supplier asal untuk pemeriksaan.

- [ ] **F82 · Beberapa payment gateway** · Sedang
  - **Prasyarat** — F14, F15, F16, F24, F28.
  - **Lingkup** — Pertahankan DOKU sebagai pilihan awal. Tambahkan satu adaptor pembayaran setelah kanal lain disetujui. Simpan setiap upaya pembayaran dan pilih kanal berdasarkan ketersediaan serta biaya.
  - **Uji penerimaan** — Saat sesi pertama belum pasti, jangan membuat sesi lain. Jika dua penerimaan sah terdeteksi, hanya satu pengisian dan satu kasus dana tambahan. Refund mengacu ke kanal penerimaan asal.

- [x] **F83 · Pemilihan supplier otomatis** · Sedang
  - **Prasyarat** — F81, F84, F85.
  - **Lingkup** — Singkirkan penawaran tidak cocok, saldo tidak cukup, gangguan dan modal melebihi batas. Urutkan sisanya menurut prioritas layanan lalu kontribusi. Simpan alasan pemilihan sebelum mengirim.
  - **Uji penerimaan** — Supplier termurah yang sedang gangguan tidak dipilih. Data masukan sama menghasilkan keputusan yang dapat dijelaskan. Jika semua opsi gagal, hentikan otomatisasi dan buka kasus untuk order terbayar.

- [x] **F84 · Perbandingan harga supplier** · Tinggi
  - **Prasyarat** — F81, F74.
  - **Lingkup** — Bandingkan modal efektif, biaya, kesegaran harga, saldo, batas nominal dan kontribusi per penawaran setara. Soroti ketidaksesuaian spesifikasi untuk ditinjau admin.
  - **Uji penerimaan** — Dua produk dengan nama mirip tetapi wilayah atau bonus berbeda tidak dibandingkan sebagai produk setara. Harga usang tidak menjadi rekomendasi termurah.

- [x] **F85 · Monitoring kesehatan supplier** · Tinggi
  - **Prasyarat** — F73, F81.
  - **Lingkup** — Gabungkan hasil transaksi, waktu respons, usia sinkronisasi dan notifikasi gangguan per penyedia. Tetapkan status normal, terganggu, dihentikan sementara dan perlu verifikasi.
  - **Uji penerimaan** — Simulasikan gangguan satu supplier tanpa mengubah status supplier lain. Gunakan pemeriksaan yang tidak menimbulkan pembelian. Pemulihan perlu bukti dan tetap menghormati penutupan manual.

- [x] **F86 · Pengalihan supplier otomatis terbatas** · Rendah
  - **Prasyarat** — F83, F85, F87, F88.
  - **Lingkup** — Izinkan satu pengalihan hanya pada kegagalan final yang terbukti tidak mengirim produk dan aman dicoba ulang. Kunci order, simpan alasan serta referensi percobaan masing-masing, lalu validasi ulang batas modal dan saldo.
  - **Uji penerimaan** — Simulasikan timeout, pending, webhook terlambat, kegagalan ambigu dan kegagalan final yang memang boleh dialihkan. Hanya kasus terakhir boleh berpindah. Tidak ada percobaan baru setelah sukses, sengketa atau refund.

- [ ] **F87 · Pengelolaan antrean lanjutan** · Sedang
  - **Prasyarat** — F18, F23, F34.
  - **Lingkup** — Ukur umur antrean, pisahkan prioritas pembayaran dan pekerjaan laporan, batasi konkurensi per provider dan karantina tugas yang berulang kali gagal. Pertahankan PostgreSQL selama mampu memenuhi kebutuhan.
  - **Uji penerimaan** — Matikan pekerja setelah permintaan dikirim. Pekerja pengganti memeriksa hasil dengan referensi lama. Tugas karantina tidak diputar ulang tanpa pemeriksaan kondisi transaksi.

- [ ] **F88 · Rekonsiliasi otomatis lintas provider** · Tinggi
  - **Prasyarat** — F28, F34.
  - **Lingkup** — Cocokkan penerimaan, pengiriman, biaya dan refund dengan laporan resmi yang tersedia. Buat antrean transaksi tanpa pasangan, nominal berbeda dan settlement terlambat. Pertahankan proses manual sebagai cadangan.
  - **Uji penerimaan** — Impor laporan yang sama dua kali. Setiap event hanya memengaruhi keuangan sekali. Referensi ambigu tidak dicocokkan berdasarkan nominal semata. Selisih yang belum selesai memiliki penanggung jawab.

- [x] **F89 · Halaman status publik** · Sedang
  - **Prasyarat** — F32, F79.
  - **Lingkup** — Tampilkan keadaan pembayaran dan pengiriman per kategori, waktu pembaruan WIB, pemeliharaan dan riwayat insiden. Sediakan publikasi manual bila sumber otomatis gagal.
  - **Uji penerimaan** — Simulasikan API utama tidak tersedia. Halaman tetap dapat menampilkan pemberitahuan terakhir dan usianya. Tidak ada saldo, data pelanggan, alamat internal atau rincian kesalahan mentah.

- [x] **F90 · Refund otomatis untuk kanal terpilih** · Rendah
  - **Prasyarat** — F24, F77, F87, F88.
  - **Lingkup** — Aktifkan per kanal setelah kemampuan refund dan pemeriksaan status disetujui. Terapkan limit per transaksi dan harian. Verifikasi penerimaan, bukti gagal final serta ketiadaan pengiriman aktif. Sediakan jalur persetujuan manual.
  - **Uji penerimaan** — Dua permintaan bersamaan atau respons timeout tidak menghasilkan dua pengembalian. Tahan kasus tidak pasti dan cek referensi lama. Tampilkan dana kembali setelah provider mengonfirmasi penyelesaian.

### Batch 2 · F87 dan F88 dalam simulasi lokal

[Antrean dan rekonsiliasi](../README.md#f87-dan-f88--antrean-dan-rekonsiliasi) tersedia di panel admin. Uji pemulihan memakai referensi pengiriman lama. Dua impor serentak atas enam baris menghasilkan empat kecocokan, dua kasus dan enam duplikat yang diabaikan. Laporan resmi perlu dinormalisasi sebelum diimpor. Verifikasi pemetaan kolom per merchant, ambang 48 jam dan kapasitas antrean di staging sebelum rilis.

### Batch 3 · F81 dalam simulasi lokal

[Pengaturan supplier GAME170](../README.md#f81--pilihan-supplier-dalam-simulasi) memisahkan SKU toko dari dua penawaran. Uji mencakup penolakan wilayah berbeda, versi lama, pemilihan manual dan pemeriksaan transaksi setelah timeout. Setiap supplier memiliki akun deposit, reservasi dan debit terpisah. Panel admin mengatur ketersediaan supplier untuk pesanan baru. Adapter menyediakan pemeriksaan dukungan, saldo, pengiriman dan pemeriksaan referensi lama. Uji dua checkout serentak membuktikan hanya satu reservasi berhasil ketika saldo Nusa Demo terbatas tanpa mengurangi dana DigiFlazz. Sebelum integrasi nyata, verifikasi kontrak referensi, laporan saldo dan bukti status tiap supplier. Mode manual tetap tersedia.

### Batch 4 · F84 dan F85

[Pantau supplier](../README.md#f84-dan-f85--pantau-supplier) menyatukan perbandingan GAME170 dalam simulasi lokal dan pemantauan pasif per supplier. Uji mencakup wilayah dan bonus berbeda, harga usang, lonjakan modal, gangguan terisolasi, kesalahan input dan penutupan manual. Validasi ambang gangguan dengan data staging sebelum memperluas otomatisasi ke luar simulasi.

### Batch 5 · F83 dan F86

[Pemilihan otomatis dan failover GAME170](../README.md#f83-dan-f86--pemilihan-otomatis-dan-failover-game170) terbatas pada simulasi lokal penuh. Uji mencakup saldo terbatas, pilihan tanpa kandidat, penolakan sebelum debit, perpindahan reservasi, webhook terlambat, timeout, pemulihan lease dan refund bersamaan. Aktivasi nyata memerlukan bukti kontrak penolakan final serta pengujian ulang pada tiap supplier.

### Batch 6 · F89 dan F90

[Halaman status](../README.md#f89--status-layanan-publik) menyediakan pemantauan toko dan publikasi manual dengan cadangan saat API padam. [Refund otomatis](../README.md#f90--refund-otomatis-simulasi) hanya untuk penolakan final GAME170 melalui QRIS DOKU simulasi lokal. Verifikasi kontrak penyedia, otorisasi, anggaran, penanganan hasil terlambat dan rekonsiliasi sebelum mempertimbangkan kanal nyata.

### Keputusan rilis Phase 6

Simulasikan koneksi putus sesudah permintaan diterima, callback ganda dan hasil terlambat. Jika ada duplikasi atau bukti tidak cukup, hentikan tindakan otomatis, teruskan penerimaan notifikasi dan serahkan kasus ke admin.

## Perubahan arsitektur yang perlu diputuskan

### F57 · Satu pesanan berisi beberapa produk

MVP membatasi satu order untuk satu SKU dan satu pengiriman. Sebelum menjual bundel, pindahkan batas pengiriman ke setiap baris order. Pertahankan satu invoice induk. Alokasikan diskon dan biaya hingga jumlah per baris tepat sama dengan total invoice. Simpan status dan riwayat penyelesaian setiap baris. Order lama dapat diperlakukan sebagai order satu baris.

### F66 · Pembayaran ke toko dan pelunasan tagihan

Pisahkan hasil pengecekan tagihan, pembayaran DOKU dan bukti pelunasan supplier. Simpan identitas tagihan dan batas waktu hasil cek. Jika supplier tidak dapat memberi kepastian setelah dana masuk, tampilkan “Pembayaran diterima, pelunasan sedang diperiksa.” Tutup proses setelah mendapat bukti final. Jangan mengirim pelanggan ke formulir bayar yang baru.

### F81–F90 · Beberapa percobaan untuk satu kewajiban

Simpan satu kewajiban pengiriman untuk tiap item dan riwayat percobaan ke penyedia. Cek status transaksi menggunakan referensi percobaan yang sama. Percobaan pada penyedia lain memakai referensi tersendiri hanya setelah percobaan lama terbukti tidak memenuhi pesanan. Untuk pembayaran, pisahkan percobaan membuat sesi dari catatan dana yang benar-benar masuk.

| Kondisi | Tindakan sistem | Tindakan yang ditahan |
|---|---|---|
| Supplier utama tidak tersedia sebelum ada permintaan | Cari penawaran lain yang setara dan masih layak | Memilih produk berbeda karena lebih murah |
| Permintaan sudah dikirim, hasil belum pasti | Cek referensi lama dan buka kasus bila perlu | Pengalihan, pengiriman baru dan refund dana utama |
| Kegagalan final yang aman dicoba ulang | Kunci item, cek saldo dan biaya, pilih maksimal satu alternatif | Mengalihkan order yang sudah masuk proses refund |
| Produk sukses dan ada penerimaan kedua | Pertahankan bukti produk, pisahkan dana tambahan untuk diperiksa | Membatalkan produk sukses atau mengirim dua kali |
| Permintaan refund timeout | Periksa referensi refund dan bukti kanal | Transfer ulang sebelum hasil terdahulu dipastikan |

## Catatan untuk setiap rilis

Salin bagian ini ke tiket rilis terpilih. Sertakan data uji yang sudah disamarkan.

| Hal yang dicatat | Bukti yang diperlukan |
|---|---|
| Masalah dan sasaran | Keluhan atau data awal, ID fitur, pengguna sasaran dan ukuran keberhasilan |
| Kesiapan | Prasyarat selesai, akun uji, persetujuan mitra, batas biaya dan pemilik keputusan |
| Pemeriksaan | Uji normal, kondisi gagal, klik berulang, akses lintas pengguna dan kecocokan laporan sesuai dampak fitur |
| Pilot | SKU atau kelompok terbatas, durasi, hasil aktual dan kasus yang belum selesai |
| Pemulihan | Cara menonaktifkan perubahan, pemilik kasus dan penanganan order yang sudah dibayar |
| Keputusan | Lanjut, perbaiki atau tunda beserta alasan yang bisa diverifikasi |

**Batas dokumen** — Roadmap ini berhenti di F90. Hasil uji lokal tidak menyatakan kesiapan kanal atau peluncuran produksi.
