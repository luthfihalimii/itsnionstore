# ItsNionStore • Phase 7 Batch 1

[Konfigurasi lingkungan dan PostgreSQL 19](docs/ENVIRONMENT.md) mencakup PR-01 hingga PR-05. [DigiFlazz, QRIS dan rekonsiliasi settlement](docs/LIVE.md) mencakup PR-06 hingga PR-08. Transaksi nyata terkunci secara default.

Terapkan migrasi aditif `202612310001_status_refunds` dengan `bun run db` pada PostgreSQL simulasi terisolasi sebelum menjalankan API baru. Refund otomatis awalnya mati. Refund lama tetap manual.

## Pengamanan checkout dan operasi

Jalankan migrasi `202701020001_security`, `202701020002_delivery_budget` dan `202701020003_reset_budget` sebelum menyalakan API baru. Untuk Compose, ikuti [upgrade role database](docs/DOCKER.md#role-api). Uji lebih dahulu pada salinan terisolasi. Scheduler mulai membersihkan data lama satu menit setelah API berjalan.

- Pagu pesanan belum dibayar dihitung terpisah untuk setiap supplier di bawah kunci saldo. Nilai awal 90% dari saldo setelah debit dan buffer. Tetapkan `UNPAID_CAP_RP` di lingkungan API untuk mengganti persentase dengan nominal rupiah tetap per supplier. Nol menghentikan reservasi baru. Batas saldo efektif tetap berlaku. Lihat jumlah dan waktu reservasi tertua di `unpaid` pada respons admin `balance`. Kode `UNPAID_CAP` tidak membatalkan invoice yang sudah ada.
- Dalam 60 detik per skema, API menyediakan 20 upaya pengiriman kode pendaftaran dan 10 pemulihan. Percobaan pengiriman yang gagal tetap memakai kuota. Jeda 60 detik per alamat berlaku untuk kedua jalur, termasuk alamat tak terdaftar. API menjalankan paling banyak dua pendaftaran dan satu pengiriman pemulihan secara bersamaan.
- Respons pemulihan mengonfirmasi penerimaan permintaan tanpa mengungkapkan hasil pencarian akun atau kapasitas pengiriman. Hanya alamat terdaftar yang masuk antrean pengiriman. Antrean pemulihan di memori menampung maksimal 10 permintaan termasuk yang sedang berjalan. Permintaan bisa tidak terkirim jika antrean atau kuota penuh, proses dimulai ulang, atau waktu tunggu mencapai satu menit. Jika email tidak tiba, coba lagi setelah satu menit. Email transaksi memakai antrean terpisah.
- Pembacaan katalog, promo, konten dan status dibatasi 120 per kelompok layanan per IP per menit dan empat permintaan bersamaan per proses, maksimal tiga dari satu IP. Ukur latensi dan respons 429 di staging sebelum membuka akses. Untuk SSR, hubungkan Nuxt langsung ke API melalui jaringan privat dan isi `TRUSTED_PROXY_IP` di API dengan IP Nuxt. Jika ada proxy di depan Nuxt, isi `NUXT_TRUSTED_PROXY_IP` dengan IP proxy tersebut dan pastikan proxy mengganti `X-Forwarded-For` dengan satu IP pengunjung. Tanpa jalur tepercaya, API menghitung kuota berdasarkan IP koneksi langsung. Jangan mempercayai IP bersama yang juga dipakai klien tidak tepercaya.
- Untuk SSR di Cloudflare Workers, buat kunci acak khusus 32 byte dalam format 64 karakter heksadesimal. Pasang nilai yang sama sebagai secret runtime `WORKER_VISITOR_KEY` pada Worker dan API. Gunakan HTTPS dan arahkan permintaan melalui proxy langsung yang diizinkan oleh `TRUSTED_PROXY_IP` pada API. Proxy harus menimpa `X-Forwarded-For`, meneruskan `X-Store-Visitor` tanpa mencatatnya dan mencegah akses langsung ke API. Sinkronkan jam kedua server. Worker menandatangani IP dari [CF-Connecting-IP](https://developers.cloudflare.com/fundamentals/reference/http-headers/#cf-connecting-ip) untuk permintaan masuk langsung. API memeriksa tanda tangan sekali per permintaan baca publik, terikat ke metode dan jalur dengan masa berlaku 30 detik. Riwayat pemakaian tersimpan di memori proses API. Tanpa bukti valid, kuota mengikuti alamat koneksi yang dikenali API dan bisa terbagi antar pengunjung. Biarkan kunci kosong pada staging privat tanpa SSR.
- Setiap menit, bersihkan hingga 500 baris per jenis. Sesi tamu kedaluwarsa tanpa invoice serta kode kedaluwarsa bisa dihapus. Setelah 90 hari, kunjungan yang sudah tidak berlaku diringkas per kampanye dan hari WIB. Kunci upaya pembayaran bertanggal dapat dibersihkan setelah 90 hari jika invoice final juga tidak berubah selama 90 hari dan tidak ada kasus terbuka. Pembersihan melewati sesi atau invoice yang sedang dikunci dan memeriksa kembali relasi setelah memperoleh kunci. Order, penerimaan, bukti dan audit tetap disimpan. Saat mencoba pembayaran lagi pada halaman yang sama, web menggunakan kunci sebelumnya.
- Jangan tempel identitas, tujuan lengkap, kode atau tautan pembayaran di catatan petugas. Catatan menolak pola URL, email dan deretan angka panjang, dengan pengecualian tanggal YYYY-MM-DD dan nomor invoice. Kolom petugas menerima email admin. Audit menyimpan revisi penugasan, catatan dan ringkasan kasus secara terenkripsi. Catatan pemeriksaan, percobaan ulang arsip dan alasan pemulihan tersimpan terenkripsi dengan `PROVIDER_DATA_KEY`. Admin dengan sesi TOTP terverifikasi dapat memilih **Buka catatan** pada tindakan tersebut di Jejak tindakan. API mencatat setiap pembukaan tanpa menyalin teksnya. Perubahan ini tidak membersihkan audit atau cadangan lama.

## F89 · Status layanan publik

Buka **Status layanan** di bagian bawah toko atau kunjungi `/status`. Halaman menampilkan pembayaran dan pengiriman per kategori, waktu WIB, usia data serta 20 pemberitahuan terakhir. Jeda checkout atau pemeliharaan toko menandai pembayaran dalam pemeliharaan. Jeda pengiriman berlaku untuk seluruh kategori. Pesanan terbayar yang belum selesai setelah 15 menit menandai keterlambatan pada kategorinya. Status ini menggambarkan aktivitas toko dan tidak menjamin ketersediaan penyedia eksternal.

Admin terverifikasi dapat menerbitkan status per kategori dan layanan di `/admin/status`. Pilih **Pemeliharaan**, **Terlambat** atau **Gangguan**, kemudian kembalikan ke pemantauan otomatis setelah pulih. Pemberitahuan hanya memengaruhi halaman status. Admin tetap dapat menerbitkan pemberitahuan jika pembacaan sinyal gagal selama API dan database masih tersedia.

Halaman memeriksa ulang setiap 30 detik saat terbuka. Jika API tidak terjangkau, server web menggunakan respons publik terakhir di memori proses. Browser juga menyimpan salinan lokal beserta waktu aslinya. Setelah server web dimulai ulang, pengunjung baru bisa melihat status belum tersedia sampai pembaruan pertama berhasil. Halaman ini tidak memuat data pelanggan, saldo atau pesan kesalahan internal.

## F90 · Refund otomatis simulasi

1. Gunakan konfigurasi simulasi lokal penuh F81 dan F83. Buka `/admin/refund` sebagai admin terverifikasi. Aktifkan hanya untuk QRIS DOKU simulasi. Batas awal Rp50.000 per refund dan Rp200.000 per hari dapat diubah hingga Rp500.000 dan Rp5.000.000. Pagu menghitung seluruh permintaan otomatis sejak 00.00 WIB, termasuk yang belum selesai.
2. Uji dengan GAME170 tunggal, pemilihan otomatis dan `FIXTURE_GAME170_REJECT=both`. Kosongkan kembali setelah uji. Hanya penolakan final simulasi sebelum pengiriman dan debit yang memenuhi syarat. Sistem memeriksa penerimaan utama tunggal, kanal dan rupiah yang sesuai, reservasi yang sudah dilepas, hasil akhir, kasus terbuka dan sisa pagu dalam transaksi yang sama. Pembayaran tambahan, bundel, kanal lain dan kasus di luar batas tetap mengikuti alur manual F24.
3. Periksa **Refund terbuka**, detail pesanan, audit dan invoice. ID refund yang sama dipakai untuk pemeriksaan ulang. Simulasi menyimpan bukti penyedia terpisah. Status **Dana kembali** baru muncul setelah bukti cocok. Bila waktu tunggu habis, worker memeriksa referensi lama. Jika bukti berbeda, periksa kasus dan gunakan **Cek refund simulasi** di detail pesanan tanpa membuat pengembalian baru. Menonaktifkan kebijakan menghentikan pengajuan baru, sementara pemeriksaan tetap berjalan dalam simulasi lokal.
4. Tidak ada transfer uang atau permintaan refund ke penyedia eksternal. Aktivasi nyata memerlukan persetujuan kanal dan verifikasi kontrak idempotensi, bukti, status serta rekonsiliasi.

## F83 dan F86 · Pemilihan otomatis dan failover GAME170

1. Ikuti konfigurasi lokal F81 di bawah. Jalankan `bun run db` pada database simulasi terisolasi untuk menerapkan `202612300008_supplier_routing`. Mode awal tetap manual. Aktifkan kedua penawaran jika ingin menguji perpindahan.
2. Sebagai admin terverifikasi, buka **Produk → Pantau supplier**. Pilih prioritas biaya atau supplier, periksa pratinjau dan simpan. Server menyingkirkan penawaran yang tidak setara, tidak aktif, terganggu, perlu verifikasi, usang, kekurangan saldo atau melampaui batas modal. Status normal mendahului data yang belum cukup. Dalam kelompok yang sama, pilihan admin didahulukan, lalu modal terendah dan nama provider. Harga jual tetap sama untuk kedua pilihan. Setiap proses API menyimpan statistik kesehatan pratinjau toko selama 10 detik. Reservasi dan pengiriman selalu memeriksa ulang data terkini. Panel menampilkan 20 keputusan terakhir serta jumlah failover dan hasil sukses.
3. Saat reservasi, server menyimpan pilihan, alasan dan batas modal invoice. Menonaktifkan penjualan SKU di toko tidak menahan pesanan lunas. Ketersediaan supplier, kesehatan, kesetaraan, saldo dan batas modal tetap diperiksa. Sebelum pengiriman pertama, jika pilihan hilang, server dapat memilih alternatif sekali tanpa membuat referensi percobaan awal. Jika semua pilihan gugur, periksa kasus `ROUTING_BLOCKED`, pulihkan kondisi, aktifkan kembali mode otomatis (termasuk failover bila sudah ada penolakan awal), lalu tutup kasus dengan bukti untuk menjadwalkan pemeriksaan ulang. **Hentikan otomatisasi** mengembalikan mode manual dan menahan order otomatis yang belum dikirim. Pemeriksaan pengiriman yang sudah dimulai tetap memakai referensi asal.
4. Untuk menguji F86, aktifkan failover sebelum checkout dan jalankan API dengan `FIXTURE_GAME170_REJECT=digiflazz`, `nusademo` atau `both`. Kosongkan kembali setelah uji. Penolakan ini dihitung sebagai kegagalan supplier dan bisa memicu status terganggu. Hanya penolakan simulasi sebelum pengiriman dan debit yang membolehkan failover. Server memindahkan reservasi sekali, menyimpan referensi lama dan menggunakan referensi baru pada supplier pengganti. Referensi penolakan awal (`rejectedRef`) dibuat oleh simulasi. Integrasi nyata memerlukan referensi yang benar-benar dikirim ke supplier. Cocokkan penolakan awal dengan nominal nol di F88. Jika penolakan final tidak dapat dialihkan, tinjau `ROUTING_EXHAUSTED` dan proses refund sesuai bukti. Timeout, pending dan webhook gagal tidak mengizinkan failover. Hasil yang bertentangan memerlukan pemeriksaan manual.

**Sebelum keluar dari simulasi lokal**, selesaikan pesanan otomatis yang tertunda, hentikan otomatisasi dan pilih kembali DigiFlazz di F81. Jika mode lingkungan telanjur berubah, GAME170 otomatis tidak tersedia dan pengaturan manual terkunci. Pulihkan konfigurasi lokal F81 pada database simulasi asal, selesaikan kasus dan ulangi langkah tadi. Jangan gunakan database simulasi untuk kanal eksternal.

## F84 dan F85 · Pantau supplier

Jalankan `bun run db` pada database simulasi terisolasi untuk menerapkan migrasi aditif `202612300007_supplier_prices`. Ikuti pengaturan F81 di bawah dan sinkronkan katalog. Buka **Produk → Pantau supplier** di `/admin/supplier` dengan akun admin terverifikasi. Halaman membaca data setiap 30 detik tanpa membuat pembelian. Jika pembaruan gagal atau melewati 10 detik, panel menandai hasil terakhir sebagai usang dan menyembunyikan rekomendasi hingga data baru tersedia. Jika akses ditolak, panel menghapus hasil terakhir.

- **Harga** — Bandingkan 170 koin Arena Demo Indonesia tanpa bonus dengan pemetaan ID dan zona yang sama. Kontribusi adalah harga jual aktif dikurangi biaya kanal dan modal masing-masing, sebelum promo dan komisi. Harga jual bisa berubah saat pilihan manual disimpan karena markup dihitung ulang. Hanya penawaran aktif yang memenuhi batas checkout, saldo efektif, margin dan kesegaran data yang dapat direkomendasikan. Rekomendasi harga tetap bisa muncul saat sampel kinerja belum cukup.
- **Riwayat** — Riwayat hanya mencakup penawaran simulasi F81 dengan modal tetap Rp33.000 dan Rp32.000. Sinkronisasi mencatat nilai awal dan mengabaikan modal di luar spesifikasi. Perubahan harga supplier nyata belum didukung. Panel menampilkan sepuluh catatan terbaru dan menandai kenaikan minimal 10% terhadap catatan sebelumnya. Sinkronisasi dengan harga sama tidak menambah catatan. Uji lonjakan memakai catatan terdahulu buatan di database tes. Waktu katalog menunjukkan sinkronisasi, bukan waktu perubahan harga.
- **Kesehatan** — Panel mengelompokkan pengiriman 24 jam terakhir per akun supplier, termasuk tagihan simulasi. Laporan F73 tetap merinci merek tagihan. Persentase sukses memakai seluruh hasil final, durasi rata-rata dan P95 memakai hasil dengan waktu valid. Tiga kegagalan supplier terkonfirmasi dalam maksimal lima hasil terakhir yang dapat dinilai langsung memicu status terganggu. Kesalahan input dan kegagalan yang belum diklasifikasi tidak dihitung sebagai bukti. Lima sukses diperlukan untuk status normal. Jika belum ada tiga kegagalan dan sampel kurang dari lima, data ditandai belum cukup. Hasil campuran lainnya, pending minimal 15 menit, katalog lebih dari 30 menit atau saldo tidak valid maupun lebih dari 10 menit memerlukan verifikasi. Pengiriman yang belum selesai tetap diperiksa meski usianya melewati 24 jam. Penutupan manual selalu didahulukan.
- **Peringatan** — Kanal Telegram F79 memberi tahu admin tentang gangguan atau pengiriman DigiFlazz yang tertunda. Pengingat gangguan berhenti saat supplier ditutup manual atau bukti gangguan tidak lagi cukup. Setelah gangguan, pemberitahuan pemulihan menunggu status normal dan dicoba ulang jika pengiriman pesan gagal. Pesanan terbayar yang masih menunggu tetap dipantau tanpa menggandakan peringatan keterlambatan. Telegram tetap mati dalam simulasi. Pemantauan pasif tidak mengganti supplier, membuka penutupan manual, mengalihkan pesanan atau memindahkan saldo.

## F81 · Pilihan supplier dalam simulasi

1. Gunakan PostgreSQL simulasi terisolasi dengan `SUPPLIER=fixture`, `DOKU_SANDBOX=false`, satu API dan `WEB_ORIGIN` lokal (localhost, 127.0.0.1 atau [::1]). Origin VPS tidak dapat mengaktifkan fitur ini. Hentikan worker lama, jalankan `bun run db` untuk migrasi `202612300005_supplier_offers` dan `202612300006_supplier_deposits`, lalu `bun run dev`.
2. Masuk sebagai admin terverifikasi. Di **Produk dan nominal**, klik **Sinkronkan**. Petakan `GAME170` ke produk Game Arena Demo, 170 koin Indonesia, dengan ID pemain dan zona (`ID_ZONE`). Matikan aturan otomatis untuk SKU ini. Atur markup, periksa margin dan aktifkan SKU seperti biasa.
3. Di **Supplier GAME170 · Simulasi**, pilih DigiFlazz (`GAME170`, Rp33.000) atau Nusa Demo (`NUSA-170-ID`, Rp32.000). Hapus centang **Biarkan penawaran lain aktif** untuk menonaktifkan penawaran sebelumnya, lalu **Simpan pilihan supplier**. Tindakan ini mengaktifkan penawaran terpilih, memperbarui modal, menaikkan versi SKU dan mencatat perubahan di audit. Periksa kembali harga jual. Pembeli dengan versi lama harus memuat ulang harga.
4. Pesan satu item dan simulasikan pembayaran. Di **Pesanan**, periksa supplier, kode penawaran dan referensi tersamar. Pilihan manual berlaku untuk pesanan baru. Menyimpannya saat mode otomatis aktif akan menahan pesanan otomatis yang belum dikirim. Ikuti langkah pemulihan F83 di atas. Untuk kembali ke DigiFlazz, pilih dan simpan kembali sebelum melepas pemetaan. Bila pengiriman belum pasti, gunakan pemeriksaan status dengan referensi awal. Jangan membuat pengiriman pengganti.
5. Untuk rekonsiliasi F88 gunakan `nusademo,delivery,<referensi>,32000` untuk pengiriman Nusa Demo. Baris harus cocok dengan supplier asal dan referensi penuh dari laporan simulasi.

Untuk membuat baris laporan Nusa Demo, jalankan kueri baca-saja berikut di `psql` pada database simulasi terisolasi. Masukkan invoice saat diminta. Salin hasil hanya ke panel rekonsiliasi. API tetap menyamarkan referensi.

```sql
\prompt 'Invoice simulasi ' invoice
SELECT concat_ws(',', o.supplier, 'delivery', d.ref, d."actualCost")
FROM "Order" o JOIN "Delivery" d ON d."orderId" = o.id
WHERE o.invoice = :'invoice' AND o.supplier = 'nusademo'
  AND o."fulfillmentStatus" = 'SUCCESS' AND d."actualCost" IS NOT NULL;
```

### Deposit dan ketersediaan supplier

Di **Produk dan nominal → Deposit supplier · Simulasi**, periksa deposit, reservasi aktif, debit tertunda, cadangan toko dan saldo efektif tiap supplier. Tombol **Nonaktifkan** menahan pesanan baru untuk semua SKU supplier itu. Untuk menjaga GAME170 tetap dijual, pilih terlebih dahulu penawaran lain yang aktif dan memiliki saldo cukup. Penawaran SKU dan ketersediaan seluruh supplier adalah dua pengaturan terpisah.

- Saldo efektif setiap akun dihitung dari deposit dikurangi reservasi aktif, debit tertunda dan cadangan toko. Reservasi mengikuti supplier saat checkout. Saat pesanan berhasil, modal aktual menggantikan reservasi. Sinkronisasi berikutnya menyelesaikan debit akun itu sekali saja.
- DigiFlazz membaca saldo dari simulator yang sudah ada. Nusa Demo mulai dengan Rp40.000 dan mempertahankan saldo setelah sinkronisasi. Tombol **Tambah Rp40.000 simulasi** hanya mengubah akun Nusa Demo lokal. Aksi admin dicatat di audit dan perubahan dengan versi lama ditolak.
- Ringkasan saldo dan proyeksi kebutuhan deposit di dasbor utama tetap untuk DigiFlazz. Periksa kedua saldo di halaman produk. Jika satu saldo usang, pesanan baru di supplier itu ditahan. Sinkronisasi saldo berjalan setiap lima menit.
- Migrasi mengaitkan reservasi lama dengan supplier pesanan dan memindahkan debit Nusa Demo yang masih tertunda. Jangan jalankan worker lama setelah migrasi. Verifikasi kedua saldo sebelum melanjutkan simulasi.

Nusa Demo hanya melayani pesanan tunggal GAME170 dalam simulasi lokal. Pilihan manual mematikan F83 dan F86. Nusa Demo tidak terhubung ke jaringan.

## F87 dan F88 · Antrean dan rekonsiliasi

Jalankan `bun run db` pada database simulasi terisolasi untuk migrasi `202612300002_queue_statements`, `202612300003_statement_hint` dan `202612300004_reconciliation_trace`. Hentikan worker lama sebelum migrasi dan jalankan API serta web versi baru bersama. Gunakan satu API per database.

Di **Laporan → Rekonsiliasi** (`/admin/laporan/selisih`), admin terverifikasi dapat melihat jumlah tugas siap, berjalan dan dikarantina per jenis dan provider. Umur dalam detik dihitung sejak waktu jatuh tempo terlama untuk tugas aktif. Arsip harian yang menunggu pergantian hari WIB tidak dihitung. Klik **Perbarui antrean** untuk mengambil data terbaru.

Worker membatasi dua tugas aktif per provider dan satu untuk email. Hanya satu cek status pembayaran per gateway boleh berjalan agar webhook tetap bisa diproses. Tugas yang jatuh tempo tanpa lease aktif dihitung sebagai siap. Arsip memproses hingga 20 tugas per menit, atau 10 jika pembayaran atau notifikasi sudah mengantre 30 detik sejak jatuh tempo. Tugas yang gagal dicoba kembali satu per satu. Setiap kelompok memakai lease 90 detik. Transaksi baru tidak membuka kembali arsip yang dikarantina. Setelah lease 90 detik terlewati, worker pengganti memeriksa pengiriman dengan referensi semula. Lima kegagalan berturut-turut mengarantina tugas, termasuk lease arsip yang habis saat worker berhenti. Tutup buku berjalan terpisah dari penerbitan ulang arsip. Audit karantina memuat kategori penyebab tanpa pesan kesalahan mentah. Periksa kasus, bukti provider dan status invoice sebelum memakai pemeriksaan manual. Jangan mengubah status antrean lewat SQL. Untuk arsip gagal, periksa audit `EDITION_FAILED` dan bandingkan dengan laporan langsung. Setelah penyebab diperbaiki, pilih arsip dalam karantina di Rekonsiliasi, isi hasil pemeriksaan dan konfirmasi. Tindakan ini dicatat sebagai `EDITION_RETRY` dan hanya menghitung ulang arsip.

### Membandingkan laporan resmi

Pilih **Bandingkan laporan provider**. Salin hanya kolom berikut dari laporan QRIS atau pengiriman sukses yang sudah diverifikasi dan dinormalisasi. Satu baris berisi provider, jenis, referensi dan rupiah bulat tanpa pemisah ribuan. Maksimal 100 baris dan 10.000 karakter per impor, tanpa judul atau kutip. Contoh simulasi berikut memakai referensi fiktif.

```csv
doku,receipt,REF001,24500
doku,fee,REF001,500
doku,net,REF001,24000
mayar,refund,REF002,10000
digiflazz,delivery,REF003,22000
```

- Untuk DOKU gunakan kode persetujuan QRIS. Untuk Mayar gunakan ID transaksi pembayaran asal. Gunakan referensi itu juga untuk biaya dan refund. Jangan masukkan ID webhook, data pelanggan, tujuan, token atau URL.
- `receipt` membandingkan penerimaan IDR, `fee` biaya settlement terakhir, `net` penerimaan dikurangi biaya settlement terakhir sebelum refund, `refund` refund terkonfirmasi dan `delivery` biaya aktual pengiriman sukses per referensi item. Untuk bundel gunakan satu baris per komponen.
- Kombinasi provider, jenis, referensi dan nominal yang sama hanya diperiksa sekali. Nominal berbeda membuat catatan baru. Data tanpa pasangan pasti atau dengan nominal berbeda masuk ke kasus atas nama pengimpor. Simpan nomor impor bersama laporan asal. Nomor audit impor dan baris sumber tetap terhubung ke kasus meskipun catatannya disunting. Impor sebelum migrasi pelacakan tidak memiliki tautan ini. Setelah koreksi manual, tutup kasus dengan bukti. Untuk `net`, setiap versi settlement diperiksa sekali. Impor ulang setelah pencatatan atau koreksi biaya akan membandingkan nilai baru tanpa menghapus riwayat.
- Pemeriksaan per jam menugaskan penerimaan IDR yang terhubung ke pesanan dan belum memiliki settlement setelah 48 jam ke Admin keuangan. Setiap putaran membuka maksimal 50 kasus baru dari yang terlama dan mencatatnya dalam audit pesanan. Penerimaan yang sudah berumur 48 jam saat migrasi perlu direkonsiliasi manual. Penerimaan tambahan dan dana yang telah dikembalikan tetap perlu dicocokkan dengan settlement kanal asal. Keterlambatan saja tidak berarti ada selisih rupiah. Sesuaikan penugasan kasus di panel. Ambang simulasi ini perlu dikalibrasi dengan jadwal merchant sebelum rilis.

Impor hanya membandingkan data. Pencatatan settlement dan refund tetap melalui prosedur manual. Tidak ada pengambilan laporan eksternal, pemindahan dana atau pengiriman ulang.

## F82 · Pilihan QRIS DOKU dan Mayar

Jalankan `bun run db` pada database simulasi terisolasi untuk menerapkan migrasi `202612300001_payment_gateways`. Invoice dan penerimaan lama tetap menggunakan DOKU. Deploy API dan web bersama. Jangan menjalankan API lama setelah Mayar diaktifkan.

### Simulasi lokal

Dengan `SUPPLIER=fixture`, `DOKU_SANDBOX=false` dan `MAYAR_ENABLED=false`, kedua pilihan menggunakan halaman simulasi lokal. Masuk sebagai admin terverifikasi dan buka **Pembayaran** di `/admin/pembayaran`. Awalnya hanya DOKU yang aktif dengan biaya tetap sesuai `CHANNEL_FEE`.

1. Coba tarif contoh DOKU Rp500 dan Mayar Rp100 ditambah 100 basis poin (1%). Centang Mayar dan bandingkan Rp24.500 dengan Rp40.000. Estimasi Mayar masing-masing Rp345 dan Rp500. Angka ini hanya contoh pengujian. Isi tarif merchant yang telah diverifikasi sebelum menguji sandbox.
2. Simulasi tidak menyimpan perubahan. Pilih **Simpan tarif** untuk menerapkan tarif dan ketersediaan ke sesi baru. Server menghitung biaya tetap ditambah persentase yang dibulatkan ke atas dalam rupiah. Pilihan termurah harus aktif dan memenuhi batas biaya invoice. DOKU menang jika seri. Jika tidak ada pilihan layak, sesi baru ditolak. Total pembeli dan alokasi anggaran bundel tetap.
3. Buat pesanan dan buka invoice. Pilihan di layar merupakan pratinjau. Saat sesi dimulai, server mengunci gateway, versi tarif dan estimasi. Mengubah tarif atau mematikan kanal di panel tidak mengalihkan sesi tersebut. Bila pembuatan sesi tidak pasti, cek invoice yang sama dan tinjau kasus admin. Jangan membuka sesi kedua.
4. Periksa **Pesanan** untuk riwayat 20 kunci upaya terbaru, biaya dan penerimaan. Satu pembayaran utama dapat memicu satu pengiriman. Dana tambahan ditinjau terpisah dan refund manual terikat pada kanal asal. Estimasi penghematan di panel memakai selisih terhadap tarif DOKU saat sesi dibuat untuk semua invoice lunas sejak migrasi. Gunakan settlement untuk biaya aktual.

### Sandbox Mayar

Gunakan skema baru per pasangan akun DOKU dan Mayar, dengan supplier simulasi dan [DOKU Sandbox](#doku-sandbox-dengan-supplier-simulasi). Siapkan QRIS saja tanpa biaya tambahan kepada pembeli pada akun [Mayar sandbox](https://web.mayar.io/). Menurut [dokumentasi pembuatan pembayaran](https://docs.mayar.id/api-reference-v2/reqpayment/create), metode di halaman tautan mengikuti pengaturan merchant.

- Isi variabel di `apps/api/.env` sesuai `.env.example`. Gunakan `DOKU_SANDBOX=true`, `MAYAR_ENABLED=true`, `MAYAR_SANDBOX=true`, ID merchant, API key sandbox dengan akses baca dan tulis, token webhook dan nama host checkout merchant yang persis, tanpa protokol atau path. Jangan menyimpan rahasia di web.
- Daftarkan `POST /api/v1/webhooks/mayar` untuk `payment.received`. Pastikan [webhook](https://docs.mayar.id/integration/webhook) mengirim token melalui `X-Callback-Token`, ID merchant serta ID transaksi di `data.transactionId` atau ID tautan pembayaran di `data.productId`. `data.id` hanya mengidentifikasi webhook. Tanpa ID transaksi, server memeriksa daftar transaksi pada detail pembayaran dan memvalidasi setiap transaksi terhadap tautan tersebut. Konfirmasi bentuk header dan payload dengan akun uji. Server hanya memproses pembayaran setelah [detail transaksi](https://docs.mayar.id/api-reference-v2/transaction/detail) mengonfirmasi merchant, tautan, referensi, kanal QRIS, status dan nominal. Worker memeriksa status bila ID transaksi tersedia. Jika respons pembuatan hilang, callback yang terverifikasi dapat memulihkan ID melalui UUID permintaan pada [detail pembayaran](https://docs.mayar.id/api-reference-v2/reqpayment/detail). Bila respons dan callback sama-sama hilang, periksa kasus manual dengan referensi lama. Waktu pembaruan Mayar dipakai sebagai waktu bukti, sehingga pembaruan terlambat masuk pemeriksaan.
- Aktifkan kanal di panel setelah memeriksa tarif. Uji nominal, kedaluwarsa, callback ganda, koneksi terputus dan pencocokan settlement di sandbox. Jika perlu menghentikan sesi baru, matikan kanal di panel dan pertahankan konfigurasi API untuk memeriksa transaksi lama. Produksi tetap nonaktif.

## Phase 5.5

## Docker untuk simulasi lokal dan staging

Ikuti [panduan Docker](docs/DOCKER.md) untuk menjalankan API dengan Prisma 7 dan PostgreSQL 18, migrasi dari PostgreSQL 17, Caddy HTTPS serta uji pemulihan. Web tetap dijalankan terpisah. Pembayaran produksi masih dinonaktifkan.

## Batch 3–5 · Kesehatan toko dan laporan admin

Terapkan migrasi aditif `202612290005_report_editions` pada database simulasi dan buat ulang Prisma Client sebelum menjalankan API. Gunakan admin terverifikasi. Semua tanggal mengikuti WIB.

### Transaksi tidak wajar (F77)

Buka **Kasus → Transaksi tidak wajar**. Setiap menit, sistem memeriksa interval sepuluh menit yang sedang berjalan dan interval sebelumnya. Contohnya, pukul 09.12 sistem memeriksa 09.00–09.09 dan 09.10–09.12 secara terpisah. Lima invoice atau tiga tujuan utama berbeda pada satu akun atau sesi tamu memicu satu kasus pada invoice pertama dalam interval. Hanya invoice yang berhasil dibuat yang dihitung. Permintaan ulang yang menghasilkan invoice yang sama tidak menambah jumlah.

Tinjau catatan dan invoice terkait. Isi penanggung jawab, catatan dan referensi bukti, lalu pilih **Salah deteksi** atau **Aktivitas terkonfirmasi**. Untuk memperbaiki keputusan, buka **Selesai → Koreksi hasil**. Koreksi mempertahankan referensi bukti asli. Di **Jejak tindakan**, pilih **Buka revisi sebelumnya** atau **Buka revisi ini** untuk membaca keputusan, petugas dan catatan pada saat tindakan dicatat. Hanya admin terverifikasi yang dapat membukanya. Setiap pembukaan mencatat ID tindakan dan revisi yang dibaca tanpa menyimpan ulang teksnya. Jangan menyalin data pribadi ke catatan. Peringatan tidak menahan pembayaran, mengirim ulang produk atau memulai refund. Kalibrasi ambang di staging sebelum mengandalkannya. Gangguan scheduler yang panjang bisa membuat interval terlewat.

### Analitik pelanggan dan kebutuhan deposit (F75–F76)

- **Laporan → Analitik pelanggan** mengelompokkan akun dan sesi tamu menurut bulan pertama pengiriman sukses penuh yang sudah dibayar. Persentase pembelian ulang memakai kelompok yang sudah melewati 30 hari. Satu pembeli dihitung paling banyak sekali. Pergantian sesi bisa memisahkan kunjungan orang yang sama. Klaim invoice dapat mengubah kelompok.
- **Laporan → Kebutuhan deposit** memakai hingga 28 hari penuh sejak pemakaian pertama dalam rentang itu, termasuk hari dengan nol pemakaian. Biaya aktual dihitung per pengiriman sukses, termasuk per komponen bundel. Minimal delapan hari harus memiliki pemakaian. Jika ada empat hari pembanding sejenis, rata-rata memisahkan hari kerja dan akhir pekan. Kisaran menggunakan minimum dan maksimum harian.
- Prediksi memakai saldo efektif dan penggunaan rata-rata tiap jam, dengan sisa waktu jam berjalan diperhitungkan. Uji balik membandingkan pemakaian kemarin dengan prediksi dari hari sebelumnya. Saldo usang atau modal kosong menghentikan prediksi. Pengisian deposit selalu manual.

### Arsip keuangan (F78)

Di **Laporan → Arsip keuangan**, buka rincian atau unduh CSV per revisi. Scheduler memeriksa setiap menit. Saat pertama berjalan, sistem menerbitkan ringkasan kemarin dan minggu terakhir yang sudah selesai (Senin–Minggu). Setelah itu, satu hari terlewat diproses per putaran. Ringkasan memakai aturan laporan keuangan. Selisih biaya adalah biaya aktual dikurangi estimasi untuk penerimaan dengan settlement dalam periode itu. Hanya penerimaan utama memakai estimasi biaya invoice. Biaya aktual penerimaan tambahan dihitung penuh.

Pengiriman sukses atau sebagian dan koreksi komisi memicu penghitungan ulang periode penyelesaian pengiriman. Refund memakai tanggal konfirmasi. Antrean harian tetap terbuka sampai pergantian hari WIB. Jika transaksi masuk saat arsip dihitung, scheduler memeriksa kembali periode tersebut pada putaran berikutnya. Settlement susulan atau koreksi memicu penghitungan ulang periode penerimaan, penyelesaian pengiriman, serta tanggal settlement lama dan baru. Perubahan angka menghasilkan revisi bernomor tanpa menghapus versi sebelumnya. Laporan tersedia di panel tanpa pengiriman eksternal. Penerimaan IDR yang terlambat dan biaya susulan pada bundel yang sudah selesai juga memicu penghitungan ulang hari dan minggu terkait. Cocokkan arsip dengan laporan langsung sebelum tutup buku.

### Dashboard dan kinerja supplier (F80 dan F73)

Di **Operasional toko**, pilih indikator untuk melihat sumbernya. Persentase sukses mengikuti waktu mulai pengiriman dan mencakup pending dalam pembagi. Kasus hari ini mengikuti waktu pembukaan dan belum selesai. Umur kasus terlama meliputi semua kasus terbuka. Jika sumber gagal, nilai terakhir di halaman aktif ditandai usang. Setelah halaman dimuat ulang, nilai yang belum tersedia ditampilkan sebagai tanda pisah.

PostgreSQL menghitung jumlah, umur pending, P95 dan penyebab per kelompok langsung dari referensi pengiriman. API menerima satu baris per SKU atau penyedia. Periode maksimum tetap 92 hari.


## Batch 2 · Harga dinamis dan gangguan SKU

Terapkan migrasi `202612290004_sku_automation` di database simulasi sebelum memulai API dan worker. Aturan awalnya mati dan terbatas pada `SUPPLIER=fixture` dengan `DOKU_SANDBOX=false`. Gunakan game, pulsa, paket data atau token PLN yang sudah dipetakan. Biarkan aturan mati pada SKU yang dikecualikan.

Di **Admin → Produk → Edit produk dan harga**, buka **Aturan otomatis** untuk satu SKU. Pilih **Simulasikan aturan** untuk memeriksa pengiriman final 60 menit terakhir beserta harga usulan. Periksa jumlah sampel, waktu WIB dan alasan penahanan. Simulasi tidak mengubah transaksi. Pilih **Terapkan aturan** setelah meninjau hasilnya. Pratinjau berlaku lima menit. Jika waktu habis, versi berubah atau hasil berbeda, muat ulang dan simulasikan lagi.

### F71 · Harga dinamis

Isi kontribusi minimum, batas perubahan modal atau harga per pembaruan dan pembulatan rupiah. Server memakai minimum yang lebih tinggi antara pengaturan SKU dan `MIN_MARGIN`. Contohnya, modal Rp22.000, biaya kanal Rp500 dan kontribusi minimum Rp2.101 menghasilkan Rp25.000 setelah dibulatkan ke atas ke kelipatan Rp500. Diskon Rp500 akan melanggar minimum tersebut.

Pratinjau membandingkan usulan dengan harga sebelum diskon pada setiap snapshot, termasuk per komponen bundel. Simulasi memakai modal saat pemesanan dan estimasi biaya kanal saat ini. Gunakan laporan kontribusi F74 untuk memeriksa hasil aktual. Perubahan di luar batas menahan checkout baru sampai admin meninjau ulang. Isi minimum nol dan terapkan kembali untuk memulihkan markup manual. Batas margin toko tetap berlaku dan invoice lama tetap memakai harga asal.

### F72 · Gangguan supplier

Isi persentase gagal, sampel minimum dan waktu tunggu. Periksa bukti di invoice sebelum menandai penyebab gagal. Penandaan langsung disimpan dan bisa dikoreksi. Hanya keberhasilan dan kegagalan supplier terkonfirmasi yang masuk pembagi. Hasil pending, kesalahan input dan kegagalan yang belum ditinjau tidak dihitung. Setiap referensi dihitung satu kali.

Jika sedikitnya dua kegagalan supplier memenuhi ambang dan sampel minimum, checkout SKU ditahan. Pemulihan memerlukan waktu tunggu selesai, tidak ada kegagalan supplier terkonfirmasi dalam satu jam terakhir, serta sinkronisasi katalog setelah masa tunggu dengan SKU tersedia. Pemeriksaan berjalan setiap menit dan setelah sinkronisasi berhasil. Saldo atau katalog usang menghentikan penyesuaian dan pemulihan. SKU yang dimatikan admin tetap mati. Isi ambang nol untuk mematikan aturan. Lihat perubahan dan alasannya di **Jejak tindakan**.

### Mencoba kedua penahanan pada GAME85

Gunakan database simulasi terpisah dengan GAME85 aktif dan markup Rp2.500. Ubah variabel di `apps/api/.env` hanya saat antrean uji kosong. Setiap kali mengubahnya, mulai ulang API dan worker lalu sinkronkan katalog. Kedua opsi ini diabaikan saat memakai DOKU Sandbox.

1. Aktifkan harga dinamis sesuai contoh F71 dengan batas perubahan Rp1.000. Atur `FIXTURE_GAME85_COST=22500` untuk melihat harga Rp25.500. Naikkan modal ke `25000` dan pastikan checkout tertahan. Kosongkan variabel, sinkronkan ulang dan terapkan kontribusi nol untuk kembali ke harga manual.
2. Aktifkan F72 dengan ambang 50%, minimal dua sampel dan jeda satu menit di toko uji tanpa riwayat sukses satu jam terakhir. Atur `FIXTURE_GAME85_FAILURE=true`. Seluruh pengiriman GAME85 saat opsi aktif, termasuk komponen bundel, akan gagal. Buat dan bayar dua invoice simulasi satu per satu. Tunggu hasil final masing-masing. Di pratinjau, tandai kegagalan pertama sebagai gangguan supplier, simulasikan lagi, lalu tandai yang kedua. Pastikan pembelian baru tertahan.
3. Kembalikan `FIXTURE_GAME85_FAILURE=false`. Untuk menguji pemulihan otomatis, tunggu kedua kegagalan keluar dari jendela satu jam dan sinkronkan kembali. Untuk mengakhiri uji lebih awal, terapkan ambang nol.

## Batch 1 · Analitik operasional dan peringatan admin

Buka **Admin → Laporan** dengan akun admin terverifikasi. Pilih tanggal WIB hingga 92 hari dan tekan **Tampilkan**. Gunakan **Perbarui data** untuk membaca ulang transaksi. Waktu penghitungan dan waktu transaksi terakhir ditampilkan terpisah. Migrasi `202612290002_delivery_dates` dan `202612290003_delivery_finished` menambahkan indeks waktu mulai dan selesai pada tabel `Delivery`. Jalankan melalui Prisma tanpa pembungkus transaksi agar setiap `CREATE INDEX CONCURRENTLY` berjalan terpisah.

### Kinerja supplier (F73)

Pilih **Kinerja supplier per SKU** atau **Kinerja per supplier**. Tanggal mengikuti pengiriman pertama. Satu referensi dihitung sekali, termasuk ketika operator memeriksa ulang. Setiap komponen bundel memiliki referensi sendiri. Sumber mengikuti database supplier yang terikat pada API. Dalam simulasi, tagihan dikelompokkan menurut penyedia demo.

Persentase sukses, gagal dan pending memakai seluruh sampel sebagai pembagi. P95 memakai urutan ke-95 dari 100 durasi terurut, dibulatkan ke atas untuk jumlah sampel lain. Hanya durasi valid dari awal pengiriman sampai hasil final yang dihitung. Umur pending terlama dihitung sampai waktu laporan. Penyebab gagal mengikuti peninjauan admin per referensi, termasuk tiap komponen bundel. Kesalahan input dan kegagalan yang belum ditinjau tetap masuk jumlah gagal, tetapi dipisahkan dari gangguan supplier terkonfirmasi. Riwayat kasus pada invoice bisa berlaku untuk beberapa komponen. Pesanan yang belum mulai dikirim dapat diperiksa di **Operasional toko → Dibayar, belum ada hasil**.

### Kontribusi (F74)

Bandingkan SKU, kategori produk, kanal pembayaran utama atau kampanye dengan periode sebelumnya yang sama panjang. Tanggal mengikuti penyelesaian pengiriman. Pilih **Rincian** untuk membuka invoice dari kedua periode. Penjualan sudah dikurangi potongan. Untuk harga Rp24.500, potongan Rp1.000, modal Rp22.000, biaya aktual Rp600 dan komisi nol, kontribusi sebesar Rp900.

Biaya mengikuti settlement terakhir per penerimaan. Selama menunggu settlement, gunakan estimasi biaya utama dan tandai kontribusi sementara. Modal yang belum diketahui membuat kontribusi terkait belum tersedia. Pada bundel, alokasikan biaya secara proporsional hanya ke komponen sukses. Sisa pembulatan masuk ke komponen sukses terakhir. Komisi aktif dibebankan ke produk utama. Bandingkan total semua kelompok dengan laporan keuangan tanpa filter kategori karena laporan keuangan mencatat bundel sebagai kategori tersendiri.

### Telegram admin (F79)

Peringatan nonaktif secara bawaan dan selalu nonaktif saat `SUPPLIER=fixture`. Untuk uji staging yang disetujui pemilik, gunakan bot khusus dan satu kanal privat yang hanya diikuti admin. Beri bot izin mengirim pesan. Atur `TELEGRAM_BOT_TOKEN` dan `TELEGRAM_ADMIN_CHAT_ID` (ID numerik kanal) hanya di lingkungan API. Pastikan `WEB_ORIGIN` mengarah ke panel yang benar. Jangan mencatat URL permintaan Telegram karena memuat token. Kosongkan kedua variabel dan mulai ulang API untuk mematikan bot.

Scheduler memeriksa setiap menit. Satu rangkuman memuat peringatan saldo efektif yang mencapai atau melewati batas bawah `BALANCE_WARNING`, saldo atau katalog usang, dan jumlah order terbayar yang tertahan minimal 15 menit. Waktu sejak pembayaran utama tetap dihitung saat pengiriman dimulai. Pesan memuat tautan ke `/admin` yang memerlukan login. Perubahan kondisi memicu pembaruan, insiden yang sama diingatkan setelah 15 menit, dan pemulihan dilaporkan saat kondisi kembali normal.

Jika saldo usang dan nilai terakhir rendah, rangkuman menampilkan kedua kondisi. Log kegagalan mencatat tahap tanpa URL atau token. Kegagalan kirim dicoba ulang dengan jeda 1 hingga 15 menit terpisah dari transaksi. Jika respons hilang setelah pesan diterima, pesan dapat terduplikasi. Gunakan panel admin sebagai acuan. Tes lokal mengganti panggilan Telegram dengan respons simulasi.

## Phase 4

## Batch 4 · Simulasi tagihan (F66–F70)

Jalankan migrasi `202612290001_bills` setelah migrasi bundel di database uji. Gunakan `SUPPLIER=fixture` untuk API dan worker. Sinkronkan katalog, buat satu produk per kategori dengan contoh nomor uji 10 digit, petakan SKU, verifikasi spesifikasi dan atur markup (misalnya Rp2.500) sebelum aktivasi. Semua penyedia dan nilai berikut fiktif. Jangan masukkan nomor pelanggan sungguhan.

| Kategori | SKU | Pilihan uji |
|---|---|---|
| PLN Pascabayar | `BILL-PLN` | Listrik Demo, terpisah dari token prabayar |
| PDAM | `BILL-PDAM-A`, `BILL-PDAM-B` | Kota Utara dan Kota Selatan, denda Rp500 hanya di Utara |
| BPJS | `BILL-BPJS` | Kesehatan Demo, mandiri satu bulan |
| Internet | `BILL-NET-A`, `BILL-NET-B` | Fiber rumah dan nirkabel |
| Angsuran | `BILL-CREDIT` | Kredit Demo, denda Rp1.000 |

Pilih daerah atau jenis layanan dan penyedia, lalu masukkan `1234567890`. Pilih **Cek tagihan**. Periksa nomor tersamar, bulan WIB, pokok Rp10.000, denda dan biaya. Hasil cek berlaku lima menit. Mengubah pilihan atau nomor membatalkan hasil cek. Pembayaran ke toko dan pelunasan ke penyedia memiliki status terpisah. Tunggu bukti pelunasan pada invoice atau PDF. Tidak ada beli ulang atau bundel untuk tagihan.

Saat cek tagihan, kirim `skuId` dan `customerId` ke `POST /api/v1/bills/inquiry`. Gunakan nilai `proof` dari respons sebagai `billProof`. Saat koneksi pulih, checkout mengirim ulang kedua input beserta `billProof` ke endpoint yang sama. Server memeriksa nominal tanpa memperpanjang masa berlaku hasil cek. Jika hasil cek berubah atau kedaluwarsa, cek ulang tagihan sebelum membuat invoice.

Untuk menghitung potongan lewat `customer/loyalty/quote` atau `promo-quote`, isi `billNumber` dengan `customerId` dari permintaan awal dan `billProof` dengan `proof` dari respons. Server menggunakan nominal yang sudah diverifikasi, termasuk setelah revisi. Saat membuat invoice, kirim nomor yang sama di `destination.customerId` dan nilai `proof` yang sama di `billProof`.

Gunakan tiga digit terakhir nomor uji untuk memeriksa kondisi berikut.

- `001` tidak ditemukan, `002` sudah dibayar, `003` sibuk, `004` periode atau nominal belum pasti.
- `005` pokok naik Rp1.000 sebelum bayar. Tunggu scheduler mengakhiri invoice lama, lalu cek ulang dan konfirmasi harga baru.
- `006` pokok naik Rp1.000 setelah dana diterima. Sistem menahan pelunasan dan saldo. Di **Admin → Pesanan**, setelah jeda satu menit gunakan pemeriksaan status pada referensi lama. Simulasi memastikan pelunasan tidak dikirim. Ikuti alur refund utama sampai dikonfirmasi sebelum membuat invoice baru.
- `007` respons pelunasan tertunda. Pemeriksaan manual pada referensi yang sama mengambil bukti simulasi. Jangan kirim ulang, membayar kembali atau mentransfer refund nyata. Jika hasil tetap tidak pasti, hubungi dukungan penyedia sebelum batas pemeriksaan 24 jam.

## Batch 3 · Simulasi Steam Wallet, Google Play dan hiburan (F63–F65)

Semua SKU di bawah memakai data fiktif. Wilayah, nominal, masa berlaku, harga dan aturan akun hanya contoh untuk menguji checkout. Kode tidak bisa ditukarkan di layanan nyata.

Gunakan `SUPPLIER=fixture` pada API dan worker, lalu sinkronkan katalog. Buat satu produk per merek. Pilih SKU di panel admin agar nominal terisi otomatis. Isi petunjuk penukaran, simpan produk, periksa ketentuan setiap SKU, verifikasi, atur markup (misalnya Rp2.500) dan aktifkan SKU.

| Produk simulasi | Kategori | SKU | Syarat yang perlu diperiksa |
|---|---|---|---|
| Steam Wallet Demo | Voucher game | `STEAM-ID`, `STEAM-US` | Dompet IDR untuk Indonesia atau USD untuk Amerika Serikat. Harga checkout tetap rupiah. |
| Google Play Demo | Voucher aplikasi | `PLAY-ID` | Akun Indonesia dengan saldo IDR. Verifikasi distribusi simulasi berlaku 24 jam. |
| Sinema Demo | Voucher hiburan | `FILM-TRIAL`, `FILM-RENEW` | Uji coba 7 hari untuk akun baru atau perpanjangan 30 hari untuk akun aktif. |

Perubahan syarat membatalkan kelayakan penjualan sampai verifikasi ulang. Untuk memperbarui verifikasi Google Play, nonaktifkan SKU, sinkronkan katalog, periksa kembali ketersediaan dan izin simulasi, lalu verifikasi dan aktifkan kembali. Penghentian penjualan tidak mencabut akses pemilik ke kode dan bantuan pada invoice lama.

## Batch 2 · Simulasi voucher game (F62)

Gunakan `SUPPLIER=fixture` di API dan worker dengan database simulasi. Sinkronkan katalog, lalu petakan `VOUCHER-10` ke kategori **Voucher game**. Isi label `10000` dan petunjuk penukaran, verifikasi spesifikasi, atur markup Rp2.500 dan aktifkan SKU. Harga normalnya Rp12.500.

Pilih voucher Arena Demo di halaman produk tanpa memasukkan ID pemain. Periksa syarat sebelum membayar. Simulasi ini menggambarkan penukaran sekali di PC untuk wilayah Indonesia dalam 30 hari sejak pengiriman. Kode demo tidak bisa ditukarkan di layanan nyata.

Setelah pengiriman berhasil, pemilik invoice bisa memilih **Lihat kode voucher**, **Salin kode** dan **Sembunyikan**. Kode disimpan terenkripsi dan tidak disertakan dalam riwayat, analitik, email atau PDF. Jika supplier melaporkan sukses tanpa kode yang valid, kasus tetap terbuka sampai kode diterima dengan referensi yang sama. Jangan kirim pesanan kedua.

Jika kode tidak kunjung diterima, teruskan referensi dan waktu kejadian ke pengelola simulasi. Jangan menyalin kode ke catatan kasus. Alur refund utama tidak menerima status pengiriman sukses. Sepakati prosedur penyelesaian dengan mitra sebelum penjualan sungguhan.

## Batch 1 · Simulasi e-wallet (F61)

Gunakan `SUPPLIER=fixture` dengan database simulasi. Sinkronkan katalog, lalu petakan `WALLET-10` ke kategori **E-wallet** dengan tujuan tunggal dan label `10000`. Verifikasi awalan nomor uji `0812`, atur markup Rp2.500 dan aktifkan SKU. Pilih **Dompet Demo** di halaman produk dan masukkan nomor uji. Saldo yang diterima Rp10.000, biaya layanan sebelum diskon Rp2.500 dan total normal Rp12.500.

Hanya satu penyedia dan satu nominal yang didukung. Bundel dan penyimpanan tujuan e-wallet tidak tersedia. Jika hasil tertunda, periksa dengan referensi yang sama. Jangan buat pesanan pengganti.

Jika mode supplier tidak cocok saat pengiriman e-wallet atau voucher, sistem membuka kasus dan mempertahankan cadangan saldo. Pulihkan API dan worker ke mode simulasi dengan database simulasi asal. Setelah memeriksa konfigurasi, tutup kasus dengan bukti lewat panel admin untuk melanjutkan antrean yang sama. Jika mode worker masih salah, sistem membuka kasus baru dan menyimpan riwayat kasus lama. Pembayaran simulasi tidak melibatkan uang pelanggan. Jangan mentransfer refund nyata untuk invoice demo.

Jika muncul pesan “Antrean belum siap”, tunggu worker menyelesaikan tugasnya, muat ulang kasus lalu coba tutup kembali.

Pada simulasi, biaya layanan adalah selisih harga normal dan saldo yang diterima. Hasil sukses tanpa nomor seri memerlukan pemeriksaan bukti. Sebelum penjualan nyata, konfirmasikan aturan biaya, bukti pengiriman dan batas kanal bersama mitra, lalu uji di sandbox.

## Phase 3

## Batch 3 · Bundel dan panduan

Jalankan migrasi `202612280002_bundle` setelah migrasi loyalitas. Terapkan API, worker dan web yang sama sebelum membuka checkout. Invoice lama tetap memakai alur satu produk.

**Bundel dua produk (F57)**

1. Pada checkout game, pulsa atau paket data, pilih **Tambah pulsa atau paket data**. Pilih SKU lain dan isi nomor 08 sesuai operator. Token PLN dan beli ulang tetap memakai satu produk. Periksa kedua tujuan, syarat, subtotal, dan total sebelum membuat satu invoice.
2. Harga, batas transaksi, saldo dan margin diperiksa server. Potongan hanya untuk produk utama. Biaya kanal satu invoice dibagi proporsional terhadap subtotal bersih. Sisa pembulatan masuk ke baris kedua. Batas biaya supplier per produk tetap memperhitungkan seluruh biaya kanal untuk menjaga margin saat produk lainnya gagal. Poin, cashback dan komisi dihitung dari produk utama dan baru terbit bila semua komponen sukses. Referral menilai total invoice yang sukses penuh.
3. Tiap komponen mempunyai referensi DigiFlazz tetap. Pemeriksaan ulang hanya mengirim permintaan untuk baris tanpa hasil final. Status ambigu menahan saldo terkait. Jangan membuat pesanan pengganti sebelum hasil supplier dipastikan.
4. Buka **Admin → Pesanan** dan periksa rincian bundel. Untuk status **Terkirim sebagian**, tinjau jumlah refund berdasarkan subtotal bersih komponen gagal. Jika semua gagal, kembalikan seluruh penerimaan utama. Setelah kedua hasil final, ikuti alur pengajuan, transfer manual satu kali dan konfirmasi bukti. Pembayaran tambahan tetap ditangani terpisah. Potongan saldo yang terpakai dikembalikan hanya bila produk utama gagal dan refund utama terkonfirmasi.
5. Laporan memakai kategori **Bundel**. Penjualan dan modal komponen sukses dicatat saat hasil terakhir final, dengan biaya kanal satu kali. Refund dicatat pada tanggal konfirmasi WIB. Penerimaan asli tetap utuh. Uji alur parsial bersama petugas refund di sandbox sebelum aktivasi produksi.

Jika harga bundel berubah, checkout memuat ulang harga produk utama. Periksa harga baru dan pilih kembali produk tambahan sebelum membuat invoice. Pada pengiriman parsial, pemberitahuan pemeriksaan bukti tetap terlihat selama kasus bukti terbuka, termasuk saat refund diproses.

Jika supplier mengonfirmasi pengiriman tanpa biaya yang valid, sistem tetap mencadangkan saldo untuk komponen itu. Callback sukses berikutnya dengan referensi, SKU dan tujuan yang cocok dapat melengkapi biaya satu kali. Jika saldo supplier sudah disinkronkan setelah pengiriman, biaya itu masuk ke laporan tanpa mengurangi saldo lagi.

**Blog dan panduan game (F58)**

Buka **Admin → Konten toko → Artikel**. Isi lokasi ID pemain, zona dan persyaratan produk. Pilih produk terkait dan buka **Pratinjau artikel**. Gunakan **Terbitkan** dan periode WIB untuk penjadwalan. Menyimpan **Arsipkan artikel** menyembunyikan artikel, URL publik dan banner terkait. Hapus centang untuk mengembalikannya sebagai draf. Jika produk tidak lagi memiliki SKU aktif, artikel mengarahkan pembaca ke katalog umum. Pratinjau tetap di panel admin.

## Batch 2A dan 2B · Loyalitas dan afiliasi

Jalankan migrasi `202612280001_loyalty` sesudah migrasi kampanye. Program awalnya **nonaktif** dengan perolehan dan batas penukaran nol. Buka **Admin → Loyalitas** untuk menyimpan aturan, potongan per SKU dan persetujuan mitra. Pelanggan dapat membuka **Akun → Manfaat member dan undangan**. Uji dalam simulasi sebelum mengaktifkan program.

- **Harga dan tingkat (F51–F52)** — Tetapkan potongan rupiah per SKU untuk Member, Silver, Gold dan Platinum. Harga berlaku sesudah dipilih di checkout. Pilih satu potongan saja, termasuk voucher, flash sale dan penukaran saldo. Server memeriksa ulang sesi, versi aturan, tingkat, saldo, margin dan total saat membuat invoice. Ambang menghitung pesanan akun yang lunas dan terkirim tanpa refund utama dalam N hari kalender termasuk hari ini. Evaluasi dilakukan saat membuka manfaat, meminta harga atau memesan. Periode bergeser tiap pukul 00.00 WIB. Perubahan tingkat tidak mengubah invoice lama.
- **Poin dan cashback (F53, F56)** — 100 basis poin (bps) = 1%. Masing-masing nilai dibulatkan ke bawah. Pesanan harga normal yang memenuhi margin mendapat kredit setelah pengiriman sukses. Satu poin bernilai Rp1. Cashback dan voucher undangan juga berupa saldo diskon tanpa pencairan. Penukaran memakai saldo yang akan kedaluwarsa paling awal, dibatasi saldo, batas per invoice dan margin SKU. Invoice mengunci penukaran hingga kedaluwarsa atau refund utama terkonfirmasi. Pengembalian tidak memperpanjang masa berlaku. Koreksi perolehan yang sudah dipakai dapat menghasilkan saldo negatif.
- **Undangan (F54)** — Satu kode per akun sebelum invoice pertama. Hanya invoice akun pertama setelah pengikatan yang dinilai. Periksa minimum dari total setelah potongan. Pengiriman gagal, invoice kedaluwarsa, atau refund utama menggugurkan hadiah. Setelah masa verifikasi, pengundang mendapat voucher sesuai aturan saat kode diikat.
- **Mitra (F55)** — Setujui kode akun mitra untuk menerbitkan tautan kampanye. Atribusi mengikuti kampanye terdaftar terakhir per tab. Masa atribusi mitra dihitung sejak kunjungan, dalam kelipatan 24 jam. Akun mitra yang membeli lewat tautannya sendiri tidak mendapat komisi. Jika mitra mengklaim invoice tamu dari kampanyenya sendiri, sistem membatalkan komisi atau mencatat koreksi jika sudah dibayar. Komisi dihitung dari total setelah potongan jika sisa margin mencukupi sesudah poin dan cashback. Laporan mengurangi kontribusi sebesar komisi tertunda, sah atau dibayar. Mitra hanya melihat agregat. Admin mencatat komisi yang sudah dibayar secara manual. Konfirmasi refund utama membatalkan komisi atau mencatat koreksi atas pembayaran sebelumnya.
- **Operasional** — Scheduler memeriksa verifikasi dan kedaluwarsa setiap menit. Kasus pemblokir menunda verifikasi. Menonaktifkan program menghentikan penawaran dan penukaran baru. Invoice yang terbit tetap mengikuti snapshot, dan masa berlaku saldo tetap berjalan. Kebijakan refund operasional F24 tetap berlaku. Pembayaran tambahan tidak membalik manfaat pesanan.

## Batch 1 · Kampanye dan promosi

Jalankan migrasi `202612270005_campaigns` setelah migrasi akun dan email. Terapkan API dan web yang sesuai bersama-sama. Pagu awal promo lama sama dengan kuota dikali potongan.

- **Analitik kampanye (F60)** — Buka **Laporan → Analitik kampanye** di panel admin. Daftarkan kode publik seperti `libur-sekolah`, salin tautan atau tambahkan `?utm_campaign=libur-sekolah` pada halaman produk. Jangan gunakan data pribadi atau kode voucher sebagai nama kampanye.
- **Atribusi** — Kampanye biasa berlaku selama 30 menit per tab. Atribusi mitra mengikuti aturan Batch 2. Muat ulang tidak memperpanjang masa kunjungan. Toko mencatat pilihan SKU pertama per kunjungan dan menyimpan kode kampanye pada invoice. Data kunjungan hanya berisi kode publik, ID acak, waktu dan SKU. Pelacakan dapat terlewat jika jaringan atau penyimpanan browser bermasalah.
- **Laporan** — Pilih rentang hingga 92 hari WIB. Kunjungan dan invoice dikelompokkan menurut tanggal pembuatannya masing-masing. Konversi memakai jumlah invoice dibayar dibagi jumlah invoice dibayar dan kedaluwarsa. Penjualan, potongan dan kontribusi mengikuti hasil pengiriman sukses terkini. Laporan keuangan memakai tanggal peristiwa sehingga total harian bisa berbeda. Bandingkan dengan baris tanpa kampanye dan promo.
- **SEO (F59)** — Tetapkan `NUXT_PUBLIC_SITE_URL` di web saat build dan runtime hanya setelah siap diindeks. Gunakan origin HTTPS tanpa garis miring akhir. Jika kosong, situs tetap `noindex` dan sitemap kosong. Periksa HTML awal produk, `/sitemap.xml` dan `/robots.txt`. Sitemap hanya memuat beranda dan produk dengan SKU aktif. URL kanonis tidak menyertakan parameter pencarian atau kampanye.
- **Banner (F50)** — Buka **Konten toko** untuk melihat pratinjau ponsel, mengisi teks alternatif dan kode kampanye opsional. Teks alternatif bawaan memakai judul. Banner produk tanpa SKU aktif disembunyikan saat konten dimuat ulang.
- **Voucher dan flash sale (F48–F49)** — Buka **Pengaturan toko** untuk mengatur pagu dalam rupiah. Batas per akun berlaku lintas perangkat. Promo yang berakhir saat checkout meminta persetujuan harga normal. Lihat [aturan kuota dan margin](docs/TAHAP-G.2.md#promo-dan-flash-sale).

## Cek nickname, notifikasi dan invoice

Jalankan migrasi `202612270004_email_updates` setelah migrasi akun. Gunakan versi API dan web yang sama.

- **Cek nickname (F40)**. Atur `NICKNAME_GAMES` di API dengan format `slug-toko:kode-game:required` atau `slug-toko:kode-game:optional`, dipisahkan koma. Contoh `mlbb:mobile-legends:required,ff:free-fire:optional`. Kosong berarti nonaktif. Periksa pemetaan saat mengganti slug. Ikuti [panduan GGapi](https://ggapi.co.id/blog/cek-nickname-game-api) dan isi `GGAPI_KEY` hanya di server untuk cek nyata. Pastikan paket dan kuota disetujui sebelum mengaktifkan. Jangan mencatat URL keluar karena memuat ID dan zona.
- **Simulasi**. Pakai `SUPPLIER=fixture` dan, misalnya, `NICKNAME_GAMES=arena:demo:required` untuk produk game dengan slug `arena`. Masukkan `001234567` dan zona `123` bila diperlukan untuk melihat Nion Demo. ID `503` menyimulasikan gangguan, ID lain tidak ditemukan. Tombol **Cek nickname** memanggil `POST /api/v1/nickname`. Bukti berlaku lima menit untuk produk, versi pemetaan dan tujuan yang sama. Pembelian ulang memakai invoice milik sesi tersebut. Batas per proses adalah 10 permintaan per IP dan 30 lookup per menit.
- **Email transaksi (F43)**. Di **Akun → Notifikasi transaksi**, aktifkan pemberitahuan ke alamat akun terverifikasi. Default mati. Worker mengirim ringkasan lewat Mailketing setelah pembayaran, hasil akhir pengiriman dan konfirmasi refund. Worker mengabaikan pemberitahuan lama jika status sudah berubah. Setelah lima upaya gagal dengan jeda satu menit, notifikasi dijeda dan pemberitahuan muncul di Akun. Pelanggan dapat mengaktifkannya kembali. Respons sukses Mailketing menyatakan email diterima antrean, tanpa jaminan masuk kotak surat. Jika respons penyedia terputus setelah email diterima, percobaan ulang bisa menghasilkan email ganda.
- **PDF (F44)**. Pilih **Unduh invoice PDF** pada detail invoice. `GET /api/v1/orders/:invoice/pdf` memeriksa ulang sesi pemilik. PDF mencantumkan waktu WIB, produk, harga, potongan, total, status dan refund. Simpan berkas di perangkat pribadi. Karakter di luar set Latin yang didukung font PDF akan tampil sebagai `?`.

## Tema dan pemasangan aplikasi

Pilih **Tema toko** di bagian bawah toko untuk menggunakan tema gelap, terang, atau **Ikuti sistem**. Tombol di navigasi memilih tema manual. Preferensi tersimpan di perangkat.

Gunakan build web pada HTTPS atau localhost. Pilih **Instal ItsNionStore** jika browser menawarkan pemasangan, atau gunakan menu instalasi browser. Service worker hanya menyimpan `/offline.html` di Cache Storage. Saat offline, periksa kembali invoice setelah koneksi pulih. Aplikasi tidak mengantrekan checkout atau pembayaran untuk dikirim otomatis.

## Akun pelanggan

Jalankan migrasi `202612270003_customer_accounts` bersama versi web dan API ini. Gunakan database uji terpisah untuk `bun run db`. Pesanan lama tetap milik tamu. Setelah login, buka **Riwayat → Pesanan tamu** dari browser yang berhak, buka satu invoice dan konfirmasikan klaim. Setelah klaim, pemulihan akses dilakukan lewat akun.

- Atur `CUSTOMER_SESSION_MINUTES` dan `CUSTOMER_CODE_MINUTES` di API. Contoh lokal memakai sesi 60 menit dan kode 10 menit. Kode hanya berlaku sekali untuk tujuan asalnya. Reset kata sandi mencabut semua sesi pelanggan tersebut.
- Untuk pendaftaran dan lupa kata sandi, pasang `MAILKETING_API_TOKEN`, `MAILKETING_FROM_NAME` dan `MAILKETING_FROM_EMAIL` dari domain terverifikasi di server. [Mailketing API v2](https://api.mailketing.co.id/docs/) menerima email melalui `POST /send`. Respons sukses berarti masuk antrean. Mode supplier simulasi tidak menonaktifkan email. Tes otomatis mengganti panggilan eksternal dengan simulasi.
- Untuk [Google OAuth](https://developers.google.com/identity/openid-connect/openid-connect), isi `GOOGLE_CLIENT_ID` dan `GOOGLE_CLIENT_SECRET` di API. Daftarkan URI pengalihan persis `${WEB_ORIGIN}/akun/google`. Sembunyikan parameter callback dari log akses. Akun Gmail baru dapat langsung masuk. Alamat lain atau email yang sudah digunakan harus masuk melalui email dahulu lalu menautkan Google dengan sandi. Identitas Google dikenali dari `sub`.
- Halaman `/akun` tersedia dari menu Akun. Favorit tamu tetap lokal. Favorit akun tersinkronisasi dan tujuan disimpan atas permintaan di halaman game, pulsa atau paket data. Checkout tamu tetap tersedia jika layanan email dan Google belum dikonfigurasi.
- Saat pelanggan masuk, gunakan `accountId` dari `GET /api/v1/customer` untuk checkout, klaim, favorit, pengelolaan dan pemakaian tujuan tersimpan, preferensi email serta penautan atau pelepasan Google. Server memeriksa sesi pelanggan dan menolak permintaan jika akun sudah berganti. Muat ulang halaman dan periksa akun sebelum mencoba lagi.

Halaman **Favorit** memuat hingga dua produk sekaligus, termasuk saat berpindah halaman. Setiap kartu langsung tampil begitu datanya tersedia. Jika API membatasi permintaan, halaman mencoba sekali lagi. Jika masih gagal, tautan produk tetap tersedia dan **Coba lagi** memuat ulang data yang belum berhasil diambil.

[Panduan G.2](docs/TAHAP-G.2.md) menjelaskan riwayat tamu, beli ulang, favorit, promo, kategori, jadwal tayang dan mode pemeliharaan.

[Antarmuka dan konfigurasi Cloudflare Tahap G](docs/TAHAP-G.md). Login admin memerlukan pasangan kunci Turnstile dan aplikasi TOTP. Gambar bawaan tersedia secara lokal. Setelah migrasi, buka `/admin/konten` untuk mengelola tampilan, banner dan blog. Lihat [pengaturan R2](docs/TAHAP-G.md#gambar-cloudflare-r2) untuk unggahan.

[Audit Tahap F](docs/TAHAP-F.md) mencatat perbaikan, pengujian lokal dan risiko yang masih terbuka. Gunakan `WEB_ORIGIN` berupa origin HTTPS tanpa path atau garis miring di akhir. HTTP hanya diizinkan untuk localhost, 127.0.0.1 dan [::1].

F01–F06 menyediakan login admin dengan TOTP, sinkronisasi DigiFlazz, pemetaan produk dan nominal game, simulasi harga, pengecekan saldo serta aktivasi SKU. F07–F13 menambahkan katalog, pencarian, checkout tamu, reservasi saldo dan akses invoice dari browser asal. F14–F20 mencakup sesi pembayaran, notifikasi, pengiriman, pemeriksaan transaksi dan bukti hasil. F21–F28 menambahkan penanganan kasus, refund manual, pemulihan akses, bantuan dan laporan. F29–F34 menambahkan pulsa, paket data, token PLN, penghentian transaksi dan latihan pemulihan. Gunakan mode simulasi atau akun sandbox. Jangan menerima uang pelanggan.

## Menjalankan secara lokal

Gunakan Node.js 24, Bun 1.4.3 dan database PostgreSQL 18 lokal khusus pengembangan.

Jika API berada di belakang Caddy, isi `TRUSTED_PROXY_IP` dengan satu alamat IP Caddy yang terhubung langsung ke API. Batasi akses ke port internal dan pastikan proxy menimpa header penerusan dengan alamat klien yang diverifikasi. Uji batas laju dari dua klien sebelum rilis. Kosongkan untuk koneksi langsung.

1. Jalankan `bun install --frozen-lockfile` di root.
2. Salin `apps/api/.env.example` ke `apps/api/.env` jika belum ada. Isi `DATABASE_URL` untuk database kosong yang Anda kelola. Buat `MFA_KEY`, `DESTINATION_KEY` dan `PROVIDER_DATA_KEY` secara terpisah dengan `openssl rand -hex 32`. Simpan kunci terpisah dari cadangan database. Mengganti kunci tanpa migrasi bisa membuat rahasia TOTP, tujuan lama, URL checkout dan bukti tidak bisa dibaca.
3. Isi konfigurasi di bawah. Jalankan `bun run db` untuk validasi, pembuatan Prisma Client dan migrasi lokal, lalu `bun run build:api`.
4. Buat akun awal di terminal privat. Gunakan sandi 14–128 karakter dan simpan rahasia yang muncul sekali ke aplikasi autentikator TOTP. Jangan mencatat keluaran terminal ini di log.

```bash
read -rp 'Email admin: ' ADMIN_EMAIL
read -rsp 'Kata sandi: ' ADMIN_PASSWORD
echo
ADMIN_EMAIL="$ADMIN_EMAIL" ADMIN_PASSWORD="$ADMIN_PASSWORD" bun run --cwd apps/api admin
unset ADMIN_EMAIL ADMIN_PASSWORD
```

5. Jalankan `bun run dev`. Buka [panel admin](http://localhost:3000/admin) menggunakan nama host localhost untuk kedua aplikasi. API berjalan pada port 3001. [Swagger lokal](http://localhost:3001/docs) tersedia dalam mode development. Gunakan `NUXT_PUBLIC_API` dengan akhiran `/api/v1/admin/` jika alamat API berubah. Samakan `WEB_ORIGIN` dengan origin browser. Gunakan HTTPS di luar localhost.
6. Buka Produk, tunggu sinkronisasi, lalu pilih Susun produk. Tambahkan GAME85 dan GAME170, isi label, petunjuk dan contoh tujuan. Simpan produk, simulasikan markup Rp2.500 untuk GAME85, lalu simpan harga. Aktifkan SKU dari daftar. Matikan kembali dan jalankan Sinkronkan untuk memastikan status manual dipertahankan. Untuk mengedit pemetaan, nonaktifkan SKU produk terkait lebih dulu.

## Mencoba pembelian tamu

Buka [beranda](http://localhost:3000/) setelah mengaktifkan SKU. Cari produk dengan nama atau alias. Isi contoh ID, misalnya 001234567, dan zona jika diperlukan. Pilih nominal, periksa total dan buat invoice. Nominal tidak dipilih otomatis. Browser hanya menyimpan kunci upaya di sessionStorage selama pengiriman. Saat respons terputus, tekan Periksa pesanan atau muat ulang checkout untuk mencari upaya yang sama.

Buka kembali invoice lewat Pesanan terakhir. Browser lain tidak mendapat akses dari nomor invoice. Pesanan yang belum pernah memulai pembayaran melepaskan cadangan lewat scheduler setelah tenggat. Gunakan data simulasi saja.

API publik memakai prefiks `/api/v1`. `GET /products` menerima q, category dan page (24 produk per halaman). `GET /products/:slug` menyediakan pilihan nominal dan versi harga. Ambil token dari `GET /guest-sessions/csrf` dan kirim sebagai `X-CSRF-Token` bersama cookie dan Origin pada POST sesi serta order. `POST /orders` memerlukan `Idempotency-Key` UUID v4 yang sama untuk setiap pengulangan upaya. `GET /orders/latest` dapat menerima header tersebut untuk pencarian upaya tertentu. `GET /orders/:invoice` hanya mengembalikan tujuan tersamar.

## Konfigurasi simulasi

Nilai berikut hanya contoh pengujian. Semua nominal dalam rupiah. Biaya kanal memakai estimasi kanal termahal yang ditawarkan. API menerima persentase dalam basis poin, misalnya 250 untuk 2,5%. Formulir menggunakan persen dengan titik desimal.

```dotenv
SUPPLIER=fixture
SESSION_MINUTES=10
CHALLENGE_MINUTES=3
CHANNEL_FEE=500
MIN_MARGIN=1500
BALANCE_BUFFER=0
BALANCE_WARNING=30000
GUEST_MINUTES=60
RESERVATION_MINUTES=15
OPEN_PER_GUEST=3
OPEN_PER_DESTINATION=2
MAX_TOTAL=500000
CHECKOUT_PAUSED=false
```

Mode simulasi menyediakan 21 SKU dan saldo Rp40.000 tanpa akses jaringan supplier. Mode ini ditolak saat NODE_ENV bernilai production. Gunakan database berbeda untuk tiap akun DigiFlazz dan simulasi.

## Mencoba Tahap C

1. Dalam mode `SUPPLIER=fixture`, buat invoice dan tekan Lanjut ke DOKU. Halaman simulasi lokal menampilkan total. Kembali ke invoice lalu lanjutkan lagi untuk menguji penggunaan ulang sesi yang sama.
2. Tekan Simulasikan bayar. Pekerja memproses event, mencatat dana, lalu menjalankan pengiriman uji. Tunggu pembaruan otomatis atau tekan Perbarui status. Buka Pesanan terakhir untuk melihat referensi toko. Tidak ada transfer dana atau pembelian produk nyata.
3. Untuk menguji kedaluwarsa, biarkan sesi tanpa pembayaran. Jam perangkat hanya mengendalikan tampilan. Server melepaskan cadangan setelah status final terkonfirmasi. Pemeriksaan pembayaran dijadwalkan per menit.
4. `POST /api/v1/payments` memerlukan sesi pemilik invoice (tamu atau pelanggan), CSRF, Origin, Idempotency-Key UUID dan body `{"invoice":"..."}`. Jika menerima 202 PAYMENT_VERIFYING, baca invoice yang sama. Hindari mencatat URL pembayaran atau isi webhook. Kasus pengecualian tersimpan di tabel Review.

### DOKU Sandbox dengan supplier simulasi

Untuk menguji QRIS tanpa akun DigiFlazz, gunakan `SUPPLIER=fixture` dan `DOKU_SANDBOX=true`. Jika opsi ini kosong atau `false`, supplier simulasi tetap memakai halaman pembayaran lokal. Di luar produksi, `SUPPLIER=digiflazz` selalu memakai DOKU sandbox. Untuk produksi, lihat [pengaman transaksi live](docs/LIVE.md).

1. Masuk ke [DOKU Sandbox](https://sandbox.doku.com/bo/login). Di **Settings → API Keys**, salin **Client ID** ke `DOKU_CLIENT_ID` dan **Active Secret Key** ke `DOKU_SECRET` di `apps/api/.env`. Kolom **API Key**, kunci publik dan **SNAP Settings** tidak dipakai untuk Checkout Non-SNAP. Jangan gunakan kredensial produksi.
2. Pakai database atau skema PostgreSQL kosong tersendiri di `DATABASE_URL`, misalnya dengan parameter `schema=doku_sandbox`. Skema ini terikat pada Client ID sandbox dan supplier simulasi. Simpan konfigurasi lokal sebelumnya untuk kembali ke simulasi. Jalankan `bun run db` dan `bun run build:api`, lalu siapkan admin dan SKU seperti pada panduan lokal.
3. Pastikan QRIS tersedia di akun uji. Atur [Notification URL](https://developers.doku.com/get-started-with-doku-api/notification/setup-notification-url) ke `https://<host-api-uji>/api/v1/webhooks/doku` yang dapat dijangkau DOKU. Pertahankan path, header tanda tangan dan body asli. Atur `WEB_ORIGIN` ke origin web uji. Halaman kembali ke invoice tidak mengonfirmasi pembayaran.
4. Jalankan `bun run dev`. Buat invoice GAME85 dan pilih **Lanjut ke DOKU**. Pastikan browser membuka `sandbox.doku.com`. Gunakan [simulator DOKU](https://developers.doku.com/accept-payments/doku-checkout/integration-guide/simulate-payment-and-notification) dan periksa satu penerimaan serta satu pengiriman simulasi. Jika notifikasi belum masuk, periksa invoice dan pengaturan webhook. Jangan membayar ulang.

Dalam mode ini, API menolak `payments/simulate`. Katalog simulasi hanya menyediakan game, pulsa, paket data dan token PLN. E-wallet, voucher dan tagihan demo tetap khusus simulasi lokal.

### Staging dengan akun uji

- Gunakan database terpisah, `SUPPLIER=digiflazz`, `DIGIFLAZZ_USERNAME`, `DIGIFLAZZ_KEY`, `DIGIFLAZZ_WEBHOOK_SECRET`, `DOKU_CLIENT_ID` dan `DOKU_SECRET` khusus pengujian. Jangan gunakan NODE_ENV=production. Setel WEB_ORIGIN ke origin HTTPS toko dan SUPPORT_URL ke tautan HTTPS resmi bila tersedia.
- Adaptor [Checkout Non-SNAP](https://developers.doku.com/accept-payments/doku-checkout/integration-guide/backend-integration) pada pengujian ini memakai sandbox dan QRIS. Pasang URL notifikasi HTTPS API dengan path `/api/v1/webhooks/doku`. Pertahankan path dan body asli sampai NestJS. Periksa [notifikasi QRIS](https://developers.doku.com/get-started-with-doku-api/notification/http-notification-sample-non-snap) dan [cek status](https://developers.doku.com/get-started-with-doku-api/check-status-api/non-snap) pada akun merchant sebelum pilot. Identitas penerimaan sementara menggabungkan merchant, kanal dan approval_code. Pastikan acquirer menjamin keunikan. Jika mata uang absen pada QRIS, adaptor memerlukan sesi IDR yang sudah terverifikasi.
- [Top-up DigiFlazz](https://developer.digiflazz.com/api/buyer/topup/) dalam mode uji mengirim testing=true. Aktifkan [webhook prabayar](https://developer.digiflazz.com/api/buyer/webhook/) dengan secret dan path `/api/v1/webhooks/digiflazz`. Verifikasi IP, SKU, format tujuan dan kode hasil. Fase ini memperlakukan Sukses/00 dan Gagal/02 sebagai hasil final. Hasil ambigu diperiksa dengan referensi yang sama dan diteruskan ke pemeriksaan manual setelah 15 menit. Kode serial disimpan terenkripsi. Invoice memberikan referensi toko dan waktu selesai.

## Tahap D · Operasional dan bantuan

Jalankan `bun run db` sebelum membuka panel yang diperbarui. Migrasi menambah catatan refund, settlement, izin akses pengganti dan data kasus. Jumlah duplikat notifikasi dihitung sejak migrasi.

- Buka `/admin` untuk saldo dan antrean. Dari `/admin/pesanan`, cari invoice atau filter tanggal pembuatan WIB, status dan kategori. Cek manual menggunakan tugas dan referensi yang sudah ada. Untuk pengiriman berusia 24 jam, lanjutkan melalui dukungan supplier.
- Di `/admin/kasus`, isi petugas dan catatan. Untuk menutup kasus, masukkan hasil serta referensi bukti resmi. Jangan masukkan sandi, kode, tujuan lengkap atau tautan pembayaran dalam catatan. Jika versi berubah, bandingkan catatan dengan versi server sebelum memuat ulang.
- Untuk refund, pilih penerimaan pada detail pesanan. Setelah mencocokkan bukti, catat pengajuan dan mulai penanganan. Lakukan pengembalian satu kali melalui kanal resmi. Catat bukti dan waktu dana kembali dalam WIB. Jika respons terputus, periksa riwayat dahulu. Sistem tidak mentransfer uang. Status PAID dipertahankan. Dana tambahan ditangani terpisah.
- Untuk pemulihan, verifikasi pembeli secara manual lewat kontak resmi. Masukkan alasan dan sandi admin, lalu berikan kode sekali pakai lewat kanal yang sudah diverifikasi. Kode berlaku 10 menit dan kode baru menggantikan kode lama. Penukaran di `/bantuan/pulihkan` memindahkan akses satu invoice. Jangan simpan kode dalam catatan.
- Salin `apps/web/.env.example` ke `apps/web/.env` bila belum ada. Sebelum build, isi `NUXT_PUBLIC_SUPPORT_URL` dengan tautan HTTPS resmi yang sama dengan SUPPORT_URL dan `NUXT_PUBLIC_SUPPORT_HOURS` dengan jam layanan beserta zona waktunya. Kontak tidak muncul jika kosong. Minta pemilik meninjau teks `/bantuan`, `/ketentuan` dan `/privasi` sebelum rilis.

### Rekonsiliasi dan tutup hari WIB

Di `/admin/laporan`, periksa penerimaan berdasarkan pembayaran, penjualan dan modal berdasarkan pengiriman sukses, refund berdasarkan konfirmasi, serta kasus yang dibuka dalam periode dan masih terbuka. Klik nilai untuk melihat entri. Kontribusi dihitung per pengiriman sukses menggunakan modal aktual, biaya utama (estimasi sampai settlement) dan biaya tambahan yang telah dicatat. Jika modal belum tersedia, kontribusi ditandai belum tersedia. Penerimaan tanpa pasangan ikut dalam bruto IDR tanpa filter kategori.

Cocokkan laporan eksternal dengan invoice dan notifikasi terverifikasi. Catat biaya aktual per penerimaan melalui **Catat settlement** beserta waktu dan bukti. Koreksi menambah entri dan mempertahankan riwayat. Biaya aktual mengikuti tanggal settlement terbaru untuk penerimaan tersebut. Periksa `/admin/laporan/selisih` untuk selisih biaya, referensi hilang, dana tidak cocok dan hasil yang belum jelas. Lihat jejak tindakan di `/admin/audit`.

Pemeriksaan otomatis tiap jam, termasuk pukul 00.00 WIB, memakai catatan lokal dari webhook, respons supplier dan bukti yang dimasukkan admin. Tidak ada impor otomatis rekening koran atau laporan settlement provider. Saat API berhenti, jadwal tidak berjalan. Periksa periode yang terlewat secara manual setelah pemulihan.

## Tahap E · Kategori dan kesiapan rilis

### Konfigurasi produk

Jalankan `bun run db`, sinkronkan katalog, lalu pilih **Susun produk** di panel. Pilih kategori yang sesuai, gunakan format tujuan tunggal dan tambahkan SKU. Simpan, verifikasi rincian setiap SKU, atur margin dan aktifkan dari daftar. Perubahan pada nama, kategori atau merek supplier membatalkan verifikasi. Periksa ulang setiap perubahan ketentuan seller meskipun nama produk tetap sama.

| Kategori | SKU simulasi | Contoh konfigurasi |
|---|---|---|
| Pulsa | PULSA-A, PULSA-B | Label 10000. Awalan 0812 untuk Seluler A dan 0813 untuk Seluler B. |
| Paket data | DATA-7, DATA-30 | Label Reguler, awalan 0812, kuota utama 5 GB, masa aktif 7 atau 30 hari. Isi bonus, wilayah dan jam sesuai bukti seller. |
| Token PLN | PLN-20 | Label 20000, tujuan Nomor meter, 11 digit dalam simulasi. Pilih ID pelanggan dan jumlah digit bila disyaratkan SKU. |

Nominal pulsa dan token adalah nilai produk sebelum menghitung harga jual. Untuk spesifikasi, gunakan `PATCH /api/v1/admin/skus/:id` dengan version dan spec. Awalan dipisahkan koma. Kolom verified menyatakan admin sudah memeriksa ketentuan. Kuota utama memakai MB atau GB, masa aktif menggunakan hari penuh. Tahan SKU jika keterangan seller belum pasti atau formatnya tidak didukung.

Tujuan pesanan berupa satu string pada destination.phone, destination.meter atau destination.customerId sesuai pilihan. Validasi HP lokal saat ini mengharuskan 10–13 digit berawalan 08 dan cocok dengan awalan yang diverifikasi. Tidak ada konversi ke +62. Periksa aturan seller sebelum mengaktifkan kategori. Hasil PLN hanya diterima bila serial berisi 20 digit setelah spasi dan tanda hubung dihapus. Format lain masuk pemeriksaan. `POST /api/v1/orders/:invoice/reveal` membutuhkan Origin, CSRF dan sesi pemilik. Hasil tidak disimpan oleh aplikasi web. Menyembunyikan tampilan tidak menghapus salinan di clipboard.

### Gangguan dan pemulihan

1. Catat waktu WIB, gejala dan SKU terdampak. Atur `CHECKOUT_PAUSED=true` di lingkungan API, lalu muat ulang semua proses API. Periksa `GET /api/v1/store-status` dan banner toko. Checkout baru ditolak. Invoice, sesi pembayaran yang sudah tersedia, webhook, penanganan kasus serta pengiriman yang sudah dibayar tetap berjalan.
2. Jika ada risiko kirim ganda, tetapkan juga `DELIVERY_PAUSED=true` dan muat ulang API. Ini menghentikan pengambilan tugas pengiriman baru. Permintaan yang sudah dikirim perlu dicocokkan dengan provider. Jangan kosongkan antrean atau membuat referensi pengganti.
3. Pulihkan cadangan ke lingkungan terisolasi tanpa kredensial produksi dan tanpa akses keluar. Jangan nyalakan scheduler pada salinan. Cocokkan referensi DOKU, hasil DigiFlazz, saldo, penerimaan tambahan, kasus, refund, dan batas hari WIB. Catat periode hilang dan durasi pemulihan. Buat kasus dengan petugas untuk setiap selisih. Jangan memutar ulang seluruh antrean.
4. Setelah verifikasi, aktifkan kembali pengiriman dengan `DELIVERY_PAUSED=false`, muat ulang dan pantau kasus. Periksa saldo serta daftar SKU. Buka checkout dengan `CHECKOUT_PAUSED=false` dan muat ulang API. SKU yang dimatikan admin tetap nonaktif.

Lihat [bukti pengujian Tahap E](docs/TAHAP-E.md) untuk cakupan simulasi dan batas verifikasi.

## Verifikasi

- `bun run lint`, `bun run typecheck`, `bun run test` menjalankan ESLint, TypeScript dan pengujian Node.js. Pengujian membutuhkan izin membuat skema sementara pada PostgreSQL lokal serta `pg_dump` dan `psql` versi 18 di `PATH`. Skema uji dihapus setelah selesai.
- `bunx playwright install chromium`, `bun run build:web`, lalu `bun run test:browser` menjalankan pengujian yang sama beserta alur browser admin dan pembeli pada port 3107. Gunakan build Node untuk pengujian ini.
- `bun run --cwd apps/web build:worker` membuat build Cloudflare Workers di lokasi output Nuxt yang sama. Tetapkan NUXT_PUBLIC_API saat build dan runtime agar server Nuxt serta browser dapat membaca konten toko. Perintah ini tidak melakukan deploy.

Semua pengujian memakai data simulasi. Uji staging masih diperlukan untuk memvalidasi respons akun DigiFlazz, kuota sinkronisasi, aturan tujuan seller dan biaya sebenarnya.
