# PRD · Toko top-up digital

**Draf 0.2 · 26 Desember 2026 · Indonesia · Web responsif**

[Desain pengalaman pengguna](DESIGN.md) · [Arsitektur dan integrasi](ARCHITECTURE.md)

**Panduan pengembangan** · [34 pekerjaan MVP](#3-daftar-fitur-yang-harus-dikerjakan) · [Kriteria penerimaan](#5-persyaratan-dan-kriteria-penerimaan) · [Aturan bisnis](#6-aturan-bisnis) · [Rilis](#8-urutan-rilis-dan-persetujuan)

## 1. Hasil yang ingin dicapai

Pelanggan dapat membeli satu produk digital dari ponsel tanpa membuat akun, mengetahui jumlah yang dibayar sebelum meninggalkan toko, dan melacak hasilnya setelah kembali dari DOKU. Pemilik toko dapat mengenali setiap pembayaran yang belum menghasilkan produk serta menanganinya tanpa mengirim produk dua kali.

Keputusan proyek mencakup Nuxt di Cloudflare Workers, NestJS di VPS, Bun Workspaces dan DigiFlazz. DOKU Checkout menjadi asumsi kerja sampai merchant disetujui. Merek, jenis SKU yang aktif, biaya, batas waktu dan target operasional di bawah ini masih perlu divalidasi saat pilot.

## 2. Pengguna dan batas rilis

| Pengguna | Kebutuhan saat bertransaksi | Hasil yang dapat diamati |
|---|---|---|
| Pemain game | Memastikan ID, zona dan nominal benar | Ringkasan menunjukkan tujuan lengkap sebelum bayar |
| Pembeli pulsa, data atau token | Memilih produk yang cocok dan menemukan hasil pengisian | Invoice menyimpan status serta token atau referensi bila tersedia |
| Pemilik merangkap admin | Menjaga margin dan menyelesaikan kasus yang macet | Antrean pengecualian memperlihatkan nominal, usia, alasan dan tindakan berikutnya |

**P0** mencakup top-up game, pulsa, paket data dan token PLN prabayar. Mulai dari daftar SKU pilihan yang sudah diuji. Aktifkan QRIS lebih dulu dan Virtual Account bila tersedia serta marginnya layak. Rilis terbatas bisa berjalan dengan satu kanal terverifikasi. Tampilkan hanya metode yang benar-benar tersedia pada sesi pembayaran.

**Ditunda** hingga ada bukti kebutuhan pengguna atau kapasitas operasional tambahan

- Akun pembeli, riwayat lintas perangkat, pembelian ulang dan validasi nickname otomatis.
- PPOB pascabayar, saldo internal, poin, promosi, reseller, afiliasi dan aplikasi native.
- Multi-supplier, pengalihan otomatis ke supplier lain dan refund otomatis. Pengembalian dana manual tetap termasuk P0.

## 3. Daftar fitur yang harus dikerjakan

**Mulai dari satu SKU game di lingkungan uji.** Target pertama tercapai ketika admin dapat mengaktifkan produk, pembeli dapat membayarnya lewat DOKU, dan invoice menunjukkan hasil pengiriman DigiFlazz. Setelah alur itu lulus, uji kegagalan dan perluas kategori.

Setiap kotak F adalah satu pekerjaan yang bisa dipindahkan ke issue tracker. Kode F menunjukkan pekerjaan, sedangkan P01–P12 merujuk ke persyaratan lintas fitur di bagian 5. Semua kotak masih terbuka karena implementasi belum diperiksa. Urutan di bawah adalah usulan pengerjaan.

| Tahap | Pekerjaan | Demonstrasi untuk menutup tahap |
|---|---|---|
| A · Siapkan produk | F01–F06 | Admin bisa membuat satu SKU siap jual, lalu menutupnya tanpa mengubah kode. |
| B · Pembelian tamu | F07–F13 | Pembeli menemukan SKU, mengisi tujuan dan membuat satu invoice dengan total yang disetujui. |
| C · Pembayaran dan produk | F14–F20 | Satu pembayaran sandbox menghasilkan satu top-up uji yang dapat dilacak. |
| D · Penanganan masalah | F21–F28 | Admin menelusuri dana yang tertahan, menangani kegagalan serta mencocokkan laporan. |
| E · Kategori dan rilis | F29–F34 | Setiap kategori yang dibuka lulus uji produk dan admin bisa menghentikan penjualan ketika terjadi gangguan. |

**Batas peluncuran.** Tahap A–C hanya untuk lingkungan uji. Sebelum pilot berbayar, selesaikan A–D, F32–F34 dan uji kategori yang akan dibuka. F29–F31 wajib sebelum kategori masing-masing diaktifkan. Rilis MVP lengkap mencakup keempat kategori. Semua nominal contoh di bawah adalah data uji.

### A. Admin menyiapkan produk

Admin harus bisa menjawab tiga pertanyaan sebelum berjualan. Produk mana yang dijual? Berapa keuntungannya? Apakah produk dapat dikirim saat ini?

- [ ] **F01 · Masuk dan keluar dari panel admin** — Admin · P10
  - Sediakan login, verifikasi faktor kedua, sesi kedaluwarsa dan logout. Akun pertama dibuat melalui prosedur internal tanpa formulir pendaftaran publik.
  - **Uji selesai** — Pengunjung yang membuka tautan detail pesanan admin harus masuk dahulu. Setelah logout, tombol kembali dan permintaan langsung tidak membuka data.

- [ ] **F02 · Impor katalog DigiFlazz** — Sistem dan admin · P01, P09 · Setelah F01
  - Tampilkan kode SKU, brand, kategori, nama produk supplier, modal, status buyer dan seller, stok serta waktu sinkronisasi. Produk baru masuk sebagai nonaktif sampai dikurasi.
  - **Uji selesai** — Impor dua kali tidak menggandakan SKU. Sinkronisasi gagal mempertahankan data terakhir, menampilkan peringatan dan menahan checkout jika data melewati batas usia.

- [ ] **F03 · Susun produk dan nominal** — Admin · P02, P09 · Setelah F02
  - Kelompokkan SKU menjadi produk, misalnya satu halaman Mobile Legends dengan beberapa nominal. Atur nama, alias pencarian, ikon, urutan, label nominal dan petunjuk tujuan. Tentukan kolom wajib serta cara menyusun tujuan sesuai seller.
  - **Uji selesai** — Dua nominal tampil pada satu produk. SKU yang belum punya aturan tujuan atau dipetakan ganda tidak dapat diaktifkan.

- [ ] **F04 · Atur harga dan lihat simulasi margin** — Admin · P03, P09 · Setelah F03
  - Pilih markup rupiah atau persen per SKU. Tampilkan harga akhir, estimasi biaya kanal, sisa kontribusi dan batas modal supplier sebelum menyimpan. Tampilkan alasan penolakan bila harga terlalu rendah.
  - **Uji selesai** — Dengan modal Rp22.000, markup Rp2.500 dan biaya Rp500, pratinjau menampilkan Rp24.500 dan kontribusi Rp2.000. Batas minimum Rp2.100 memblokir aktivasi.

- [ ] **F05 · Pantau saldo dan cadangan** — Sistem dan admin · P09 · Setelah F02
  - Tampilkan saldo terakhir, dana yang dicadangkan untuk order terbuka, saldo efektif, ambang peringatan dan waktu cek. Beri tanda khusus jika data tidak lagi dapat dipercaya.
  - **Uji selesai** — Jika saldo efektif hanya cukup untuk satu order, dua checkout bersamaan tidak dapat menghabiskan saldo yang sama. Peringatan muncul ketika melewati ambang.

- [ ] **F06 · Buka dan tutup penjualan SKU** — Admin · P01, P09 · Setelah F04, F05
  - Pisahkan sakelar aktif milik toko dari status supplier. Jelaskan alasan SKU tidak bisa dijual, misalnya gangguan, stok habis, margin kurang, saldo kurang atau data usang.
  - **Uji selesai** — SKU yang dimatikan admin tetap mati setelah sinkronisasi. Pelanggan dengan halaman lama tidak bisa memesan SKU tersebut. Invoice lama tetap bisa dilihat.

### B. Pelanggan memilih produk dan membuat invoice

- [ ] **F07 · Beranda dan kategori** — Pelanggan · P01 · Setelah F06
  - Tampilkan kategori yang sudah dibuka, produk pilihan, ikon, nama dan harga mulai dari nominal termurah yang aktif. Sediakan keadaan memuat, gagal, kosong dan gangguan.
  - **Uji selesai** — Saat nominal termurah dinonaktifkan, harga awal mengikuti nominal aktif berikutnya. Produk tanpa nominal aktif tidak menawarkan tombol beli.

- [ ] **F08 · Cari produk dan operator** — Pelanggan · P01 · Setelah F07
  - Cari berdasarkan nama atau alias, saring menurut kategori dan sediakan aksi hapus pencarian. Pertahankan kata pencarian saat kembali dari halaman produk.
  - **Uji selesai** — Pencarian “mlbb” dan “MLBB” menemukan produk beralias MLBB. Hasil kosong memberi jalan kembali ke seluruh katalog.

- [ ] **F09 · Isi ID game dan zona** — Pelanggan · P02 · Setelah F03, F07
  - Tampilkan contoh lokasi ID, input sesuai game dan pesan kesalahan per kolom. Pertahankan nol awal. Jangan menampilkan nama pemain bila tidak ada layanan verifikasi.
  - **Uji selesai** — Game yang memerlukan zona menolak zona kosong. Beralih ke game tanpa zona menghapus nilai zona lama. Format yang ditolak tidak membuat order.

- [ ] **F10 · Pilih nominal** — Pelanggan · P01, P03 · Setelah F07
  - Tampilkan jumlah item, bonus bila terkonfirmasi, harga akhir dan status setiap pilihan. Pilih satu nominal secara eksplisit. Perbarui total ketika pilihan berubah.
  - **Uji selesai** — Tombol lanjut terkunci hingga tujuan dan pilihan valid. Mengganti produk membatalkan pilihan sebelumnya dan nominal gangguan tidak dapat dipilih.

- [ ] **F11 · Periksa dan ubah pesanan** — Pelanggan · P02, P03 · Setelah F09, F10
  - Tampilkan produk, tujuan lengkap, zona bila diperlukan, nominal, total dan petunjuk bahwa pembayaran dilakukan di DOKU. Sediakan aksi ubah tujuan dan kembali ke pilihan nominal.
  - **Uji selesai** — Jika harga berubah dari Rp24.500 ke Rp25.000, tampilkan kedua angka. Pembeli dapat batal atau menyetujui harga baru. Belum ada tagihan sebelum persetujuan.

- [ ] **F12 · Buat invoice tanpa akun** — Pelanggan dan sistem · P03, P04, P06 · Setelah F11
  - Simpan sesi tamu sebelum membuat pesanan. Validasi harga, stok, tujuan dan saldo di server. Kunci total serta batas modal, cadangkan saldo dan tampilkan nomor invoice.
  - **Uji selesai** — Klik ganda atau koneksi putus setelah server menyimpan order mengembalikan invoice yang sama. Hanya satu cadangan saldo terbentuk.

- [ ] **F13 · Buka kembali pesanan terakhir** — Pelanggan · P06 · Setelah F12
  - Sediakan pintasan dari beranda pada browser asal. Tampilkan nomor, produk, tujuan tersamar, jumlah, waktu dan status. Sediakan salin nomor invoice.
  - **Uji selesai** — Setelah tab ditutup, sesi yang masih berlaku dapat membuka pesanan terakhir. Browser lain yang hanya mengetahui nomor invoice diarahkan ke bantuan tanpa melihat detail.

### C. DOKU menerima pembayaran dan DigiFlazz mengirim produk

- [ ] **F14 · Buka DOKU Checkout** — Pelanggan · P04 · Setelah F12, F13
  - Sediakan tombol lanjut ke DOKU dengan total yang sama. Simpan sesi pembayaran sebelum membuka halaman pembayaran di tab yang sama. Tawarkan kembali sesi yang masih valid bila pelanggan batal di halaman DOKU.
  - **Uji selesai** — Menekan kembali dan melanjutkan tidak menghasilkan tagihan baru. Jika pembuatan sesi belum pasti, tampilkan pemeriksaan pembayaran dan jangan menerbitkan sesi kedua.

- [ ] **F15 · Konfirmasi dana masuk** — Sistem · P04, P05, P07 · Setelah F14
  - Cocokkan notifikasi terverifikasi dengan merchant, invoice, mata uang dan nominal. Tampilkan pembayaran diterima hanya bila cocok. Sisihkan pembayaran selisih atau tambahan untuk pemeriksaan.
  - **Uji selesai** — Redirect pelanggan, tangkapan layar pembayaran dan notifikasi tidak sah tidak memulai top-up. Dua notifikasi identik hanya mencatat satu penerimaan.

- [ ] **F16 · Kelola batas bayar dan percobaan gagal** — Sistem dan pelanggan · P04, P07 · Setelah F15
  - Tampilkan waktu akhir dan hitung mundur. Ketika waktunya lewat, sembunyikan tombol bayar dan periksa kepastian status. Tawarkan pesanan baru hanya setelah kedaluwarsa terkonfirmasi tanpa dana masuk.
  - **Uji selesai** — Satu upaya kanal gagal lalu berhasil pada sesi yang sama tetap diproses sekali. Dana yang masuk setelah kedaluwarsa membuka kasus. Jangan melepas cadangan hanya karena jam perangkat berubah.

- [ ] **F17 · Kirim pesanan ke DigiFlazz** — Sistem · P05 · Setelah F15
  - Gunakan SKU, tujuan, batas modal dan referensi tetap dari order. Tahan bila pembayaran belum cocok, ada kasus yang menghalangi atau refund sudah dimulai.
  - **Uji selesai** — Pembayaran yang sah tetap dikirim meskipun pembeli menutup halaman. Ketika dua proses menangani order yang sama, hanya satu pengisian terjadi.

- [ ] **F18 · Pulihkan transaksi pending** — Sistem · P05, P07 · Setelah F17
  - Terima perubahan hasil dari supplier dan lakukan cek terjadwal jika diperlukan. Gunakan referensi lama. Masukkan transaksi yang belum pasti setelah 15 menit ke antrean admin.
  - **Uji selesai** — Setelah timeout dan proses dimulai ulang, status sukses yang datang terlambat menyelesaikan invoice yang sama. Pesan pending yang datang sesudah sukses tidak menurunkan status.

- [ ] **F19 · Tampilkan perkembangan invoice** — Pelanggan · P06, P07 · Setelah F13, F16, F18
  - Tampilkan pembayaran dan pengiriman dalam dua langkah, waktu pembaruan, aksi sesuai status dan bantuan. Ketika offline, pertahankan informasi terakhir dengan label belum diperbarui.
  - **Uji selesai** — Saat pembayaran sukses tetapi produk pending, tampilkan “Pembayaran diterima. Produk sedang dikirim.” Tombol bayar hilang. Menekan perbarui berulang hanya membaca data toko.

- [ ] **F20 · Tampilkan bukti hasil pengisian** — Pelanggan · P06, P12 · Setelah F19
  - Tampilkan nama item, waktu selesai dan referensi bila tersedia. Pisahkan hasil yang sensitif, seperti token listrik, dari ringkasan dan pesan bantuan.
  - **Uji selesai** — Hasil yang wajib tetapi belum tersedia membuka pemeriksaan detail. Pelanggan tidak diminta membeli kembali. Tidak ada permintaan top-up tambahan.

### D. Admin menangani kendala dan menutup laporan harian

- [ ] **F21 · Dashboard operasional** — Admin · P09–P11 · Setelah F01, F19
  - Tampilkan saldo efektif, pembayaran tanpa hasil, kasus lebih dari 15 menit, refund terbuka dan kontribusi hari ini. Setiap angka membuka daftar penyusunnya.
  - **Uji selesai** — Dua order yang melewati 15 menit muncul sebagai dua kasus. Satu kasus keluar dari daftar terbuka setelah hasilnya dikonfirmasi dan kasus diselesaikan.

- [ ] **F22 · Cari pesanan dan telusuri kronologi** — Admin · P10 · Setelah F21
  - Cari nomor invoice, saring tanggal WIB, kategori, status pembayaran dan pengiriman. Tampilkan perubahan status, sumber peristiwa, biaya, referensi provider serta alasan penahanan.
  - **Uji selesai** — Admin dapat membedakan satu notifikasi duplikat dan dua pembayaran nyata untuk satu invoice. Tampilan utama menyamarkan tujuan dan tidak membuka token.

- [ ] **F23 · Kelola kasus dan pemeriksaan manual** — Admin · P07, P10 · Setelah F22
  - Buka kasus, tentukan penanggung jawab, catat alasan, jadwalkan cek yang diizinkan dan tutup dengan bukti penyelesaian. Tampilkan waktu cek berikutnya. Untuk transaksi lama, arahkan ke dukungan supplier.
  - **Uji selesai** — Admin tidak dapat memaksa sukses atau membuat referensi kirim baru. Kasus dana masuk tak cocok tetap terlihat sampai ada keputusan yang tercatat.

- [ ] **F24 · Ajukan dan konfirmasi refund manual** — Admin · P08, P10 · Setelah F23
  - Pilih penerimaan dana yang dikembalikan. Kunci nominal penuh untuk produk gagal, minta alasan, kanal dan autentikasi ulang. Setelah dana dikembalikan lewat kanal resmi, catat waktu serta bukti. Tampilkan perkembangan pada invoice.
  - **Uji selesai** — Refund ditolak selama hasil pengiriman belum pasti. Konfirmasi yang diulang tidak menggandakan refund. Pada pembayaran ganda, pengembalian dana tambahan tidak membatalkan pengisian yang sah.

- [ ] **F25 · Bantuan dan kebijakan toko** — Pelanggan · P12 · Setelah F13
  - Tampilkan kontak resmi, jam layanan, cara menemukan invoice serta ketentuan salah tujuan, privasi dan refund. Isi pesan bantuan dengan nomor invoice dan jenis kendala saja.
  - **Uji selesai** — Pengunjung tanpa sesi tetap dapat menghubungi bantuan. Pesan bawaan tidak menyertakan nomor tujuan lengkap, OTP, token atau URL pembayaran.

- [ ] **F26 · Pulihkan akses invoice tamu** — Admin dan pelanggan · P06, P12 · Setelah F22, F25
  - Setelah memeriksa bukti pembeli melalui kanal resmi, admin menerbitkan kode sekali pakai dengan masa berlaku. Pembeli menukarkan kode untuk satu invoice. Catat penerbitan dan pemakaian.
  - **Uji selesai** — Kode kedaluwarsa atau sudah dipakai ditolak. Browser lama kehilangan akses ke invoice yang dipulihkan. Order lain tetap terlindungi.

- [ ] **F27 · Laporan penjualan dan kontribusi** — Admin · P11 · Setelah F22, F24
  - Filter tanggal dan kategori. Pisahkan penerimaan, nilai pengiriman sukses, modal aktual, biaya kanal, pengembalian, kontribusi dan kasus terbuka. Tandai biaya estimasi hingga settlement tersedia.
  - **Uji selesai** — Satu pembayaran Rp24.500 dengan produk terkirim, modal Rp22.000 dan biaya aktual Rp500 menghasilkan kontribusi Rp2.000. Order belum dibayar tidak menambah penerimaan.

- [ ] **F28 · Rekonsiliasi dan jejak tindakan** — Admin dan sistem · P10, P11 · Setelah F27
  - Cocokkan transaksi lokal, penerimaan DOKU dan hasil DigiFlazz. Daftarkan referensi hilang, biaya berbeda atau dana belum teralokasi. Simpan aktor, waktu, alasan dan perubahan penting dari setiap tahap.
  - **Uji selesai** — Masukkan satu selisih biaya dan satu penerimaan tanpa pasangan. Keduanya dapat ditelusuri secara terpisah. Koreksi menyimpan riwayat awal dan bukti penyelesaian.

### E. Kategori tambahan dan kesiapan rilis

- [ ] **F29 · Pulsa prabayar** — Pelanggan dan admin · P01–P03, P06 · Setelah F20
  - Sediakan pemilihan operator, nomor HP, nominal pulsa dan total yang harus dibayar. Bedakan nilai pulsa dari harga jual. Tampilkan nomor lengkap sebelum konfirmasi.
  - **Uji selesai** — Nol awal tidak hilang, nomor yang tidak memenuhi format ditolak dan perubahan operator menghapus pilihan nominal lama. Hasil menunjukkan operator dan nominal yang benar.

- [ ] **F30 · Paket data** — Pelanggan dan admin · P01–P03, P06 · Setelah F29
  - Gunakan ulang input nomor dan operator. Tampilkan kuota utama, bonus, masa aktif serta pembatasan wilayah atau jam sesuai informasi SKU yang terverifikasi. Tahan produk yang spesifikasinya ambigu.
  - **Uji selesai** — Dua paket dengan kuota sama dan masa aktif berbeda dapat dibedakan hingga invoice. Bonus bersyarat tidak ditampilkan sebagai kuota utama.

- [ ] **F31 · Token PLN prabayar** — Pelanggan dan admin · P02, P06, P12 · Setelah F20, F26
  - Sediakan nomor meter atau ID pelanggan sesuai SKU, nominal token, harga akhir dan konfirmasi tujuan. Berikan tombol lihat serta salin token setelah pengiriman berhasil dan akses diverifikasi.
  - **Uji selesai** — Token mudah dibaca dalam kelompok angka. Salin menghasilkan nilai asli. Pembeli lain, daftar admin dan pesan bantuan tidak mengungkap token.

- [ ] **F32 · Hentikan transaksi baru saat gangguan** — Operator toko · P01, P07, P09 · Setelah F06, F23
  - Sediakan prosedur penghentian checkout global melalui konfigurasi operasional. Tampilkan pengumuman gangguan. Tetap terima notifikasi, layani invoice dan tangani pembayaran yang sudah masuk.
  - **Uji selesai** — Saat mode gangguan menyala, checkout baru dari halaman lama ditolak. Order yang sudah dibayar tetap dapat dilacak. Pemulihan tidak membuka SKU yang dimatikan admin.

- [ ] **F33 · Uji perjalanan pembeli di ponsel** — Tim penguji · P01–P07, P12 · Setelah F19, F25
  - Uji layar kecil, zoom, navigasi keyboard, tombol kembali, tab ganda, muat ulang serta perpindahan ke aplikasi pembayaran dan kembali ke toko.
  - **Uji selesai** — Total dan tujuan bisa diperiksa tanpa terpotong. Setelah jaringan putus, pembeli dapat menemukan status transaksi tanpa membuat tagihan lain.

- [ ] **F34 · Simulasi pemulihan dan tutup hari** — Operator toko dan tim penguji · P05, P07–P11 · Setelah F28, F32
  - Jalankan simulasi kehilangan callback, proses mati saat pengiriman, pemulihan cadangan dan pembandingan ulang data provider. Tinjau satu refund serta satu pesanan yang melintasi tengah malam WIB.
  - **Uji selesai** — Tidak ada pengiriman ganda setelah pemulihan, penerimaan dapat dijelaskan dan laporan masuk tanggal yang tepat. Simpan bukti uji sebelum membuka pilot.

### Pembagian pekerjaan untuk satu fitur

Contoh pemecahan **F12 · Buat invoice tanpa akun** menjadi tugas pengembangan. Terapkan pola ini untuk pekerjaan lain yang melibatkan beberapa bagian sistem.

| Bagian | Hasil yang harus diserahkan |
|---|---|
| Nuxt | Tombol konfirmasi menampilkan total, terkunci selama pengiriman dan menyediakan pemulihan saat respons terputus. |
| NestJS | Validasi tujuan, harga, ketersediaan dan sesi. Tolak perubahan harga dengan informasi yang dapat ditampilkan kembali. |
| PostgreSQL | Simpan invoice, salinan harga dan reservasi saldo sebagai satu perubahan yang berhasil atau gagal bersama. |
| Pengujian | Buktikan satu klik ganda menghasilkan satu invoice. Uji juga dua pembeli yang berebut saldo terakhir dan harga yang berubah. |
| Bukti selesai | Lampirkan hasil uji otomatis serta rekaman singkat alur berhasil dan konflik harga dengan data simulasi. |

**Cara menutup pekerjaan.** Centang kotak setelah perilaku utama, kondisi gagal dan uji selesai di baris terkait lulus. Untuk tugas yang memengaruhi transaksi, periksa juga status di invoice pelanggan, riwayat admin dan laporan. Bila fitur memerlukan konfigurasi merchant yang belum tersedia, catat sebagai terhambat sampai dapat dibuktikan.

## 4. Perjalanan utama

1. Pembeli mencari judul game atau memilih kategori, lalu membuka produk.
2. Ia memasukkan tujuan sesuai petunjuk dan memilih satu nominal. Sistem menampilkan total dalam rupiah.
3. Ia memeriksa kembali tujuan. Server memeriksa harga dan ketersediaan, kemudian membuat invoice. Jika harga berubah, pembeli harus menyetujui harga baru.
4. Toko menyimpan akses invoice pada browser dan membuka DOKU Checkout di tab yang sama. Pembeli dapat kembali melalui menu **Pesanan terakhir** di perangkat tersebut.
5. Setelah pembayaran terverifikasi, toko memesan produk ke DigiFlazz. Pembeli dapat menutup halaman selama pemrosesan.
6. Invoice menunjukkan hasil, waktu pembaruan terakhir serta pilihan bantuan. Jika pengiriman gagal secara final, admin memulai pengembalian dana.

## 5. Persyaratan dan kriteria penerimaan

Semua baris berikut wajib lulus sebelum rilis publik. Gunakan ID yang sama pada tiket dan pengujian.

| ID | Kemampuan | Syarat lulus |
|---|---|---|
| P01 | Katalog | Pencarian tanpa membedakan kapital menemukan nama dan alias. SKU nonaktif, gangguan atau data kedaluwarsa tidak bisa dipesan, termasuk lewat API. |
| P02 | Tujuan | Konfigurasi tiap SKU menentukan kolom, format dan contoh. ID dengan nol di depan tidak berubah. Input salah tidak menghasilkan invoice. Jangan meminta kata sandi, OTP atau PIN game. |
| P03 | Harga | Harga total di ringkasan, invoice dan permintaan DOKU sama. Perubahan sebelum konfirmasi memerlukan persetujuan ulang. Perubahan setelahnya tidak menaikkan tagihan. |
| P04 | Checkout | Dua ketukan atau pengulangan setelah koneksi putus mengembalikan invoice yang sama. Kembali dari DOKU tanpa konfirmasi pembayaran tidak memicu top-up. |
| P05 | Pengiriman | Hanya pembayaran sukses yang cocok dengan invoice dan nominal boleh memulai pengiriman. Notifikasi duplikat menghasilkan paling banyak satu pengisian untuk satu order. |
| P06 | Invoice tamu | Muat ulang di browser asal menampilkan hasil. Nomor invoice saja tidak membuka detail di browser lain. Token PLN hanya tampil bagi pemegang akses yang sah. |
| P07 | Pengecualian | Pembayaran masuk tetapi status supplier belum jelas menghasilkan kasus pemeriksaan. Tidak ada ajakan membayar ulang, refund maupun pengiriman baru selama hasil belum pasti. |
| P08 | Refund manual | Setelah kegagalan final terverifikasi, admin mencatat nominal penuh, alasan, kanal, bukti dan waktu. Invoice menampilkan dana kembali hanya setelah ada konfirmasi penyelesaian. |
| P09 | Produk admin | Admin dapat memetakan SKU, mengubah markup, menonaktifkan produk, melihat usia sinkronisasi dan peringatan saldo. Sinkronisasi tidak mengaktifkan kembali produk yang dimatikan admin. |
| P10 | Operasional | Admin dapat mencari invoice, menyaring kasus, melihat kronologi dan meminta cek status dengan batas frekuensi yang sama seperti sistem. Setiap tindakan tercatat. |
| P11 | Laporan | Filter tanggal WIB memisahkan pembayaran, pengiriman sukses, biaya, refund dan kasus terbuka. Angka dapat ditelusuri ke invoice dan cocok dengan data uji. |
| P12 | Bantuan | Invoice menyediakan salin nomor dan kontak resmi. Pesan bantuan bawaan hanya berisi nomor invoice serta jenis kendala. Kehilangan akses memerlukan pemeriksaan bukti oleh admin. |

## 6. Aturan bisnis

### Katalog dan harga

- Satu order memuat satu SKU, satu tujuan dan satu unit. Simpan ID sebagai teks. Tentukan penyusunan ID game dan zona untuk setiap SKU dari persyaratan seller.
- Izinkan pembelian jika admin, buyer dan seller aktif, stok tersedia, produk di luar masa gangguan dan saldo efektif cukup setelah memperhitungkan pesanan terbuka. Hentikan checkout bila snapshot harga lebih tua dari 30 menit atau saldo tidak dapat diverifikasi.
- Tetapkan markup tetap atau persentase per SKU. Harga jual = modal saat penawaran + markup yang dibulatkan ke atas ke rupiah. Biaya pembayaran ditanggung toko pada pilot. Gunakan estimasi biaya kanal termahal yang ditawarkan untuk menguji batas margin.
- Contoh simulasi dalam rupiah. Modal 22.000, markup 2.500 dan perkiraan biaya 500 menghasilkan total 24.500 dan kontribusi 2.000. Jika batas kontribusi minimum 1.500, batas biaya supplier adalah 22.500. Ini bukan tarif provider.
- Simpan biaya aktual saat tersedia. Kontribusi pesanan sukses = penerimaan dikurangi biaya supplier aktual dan biaya kanal aktual. Tandai estimasi bila settlement belum tersedia. Rekap terpisah memuat pengembalian dan biaya yang tidak dapat dipulihkan. Jangan menghitung transfer deposit sebagai biaya produk kedua kali.

### Keadaan yang perlu keputusan admin

| Kejadian | Keputusan |
|---|---|
| Waktu bayar habis di browser | Sembunyikan tombol bayar, konfirmasi status ke DOKU. Tampilkan kedaluwarsa hanya setelah konfirmasi final. |
| Dana masuk terlambat, nominal berbeda atau dua pembayaran berbeda untuk satu order | Tahan pengiriman tambahan, catat dana dan buka pemeriksaan. Cocokkan dengan laporan DOKU. |
| Harga supplier melewati batas atau saldo habis setelah dibayar | Tahan dan periksa hasil. Bila produk dipastikan tidak terkirim, kembalikan penuh tanpa meminta selisih. |
| Supplier belum memberi kepastian setelah 15 menit | Masukkan ke antrean admin. Tampilkan waktu pembaruan dan bantuan tanpa menjanjikan waktu selesai. |
| Pelanggan salah memasukkan tujuan | Tampilkan tujuan pada konfirmasi. Sesudah dikirim, periksa referensi bersama supplier sebelum memberi keputusan. |
| Pelanggan kehilangan akses | Verifikasi bukti pembayaran melalui kanal resmi. Jangan meminta OTP atau mengirim token melalui tangkapan layar publik. Catat setiap pemulihan. |

## 7. Ukuran pilot dan keputusan ekspansi

Tinjau 14 hari pertama. Target berikut adalah usulan evaluasi internal. Laporkan jumlah sampel dan kasus terbuka bersama setiap persentase.

| Indikator | Definisi | Target awal |
|---|---|---|
| Pengiriman ganda | Invoice dengan lebih dari satu pengisian berhasil | 0 |
| Pembayaran tak terlacak | Dana terverifikasi tanpa order atau kasus yang ditugaskan | 0 pada penutupan harian |
| Kecepatan | Persentase order terbayar yang sukses terkirim dalam 5 menit, hitung setelah jendela 5 menit lewat | ≥ 95% |
| Konversi | Invoice terbayar dibagi seluruh invoice bersesi DOKU dalam kohor yang waktu bayarnya sudah berakhir | Catat per kategori untuk menentukan nilai awal |
| Kontribusi | Pendapatan bersih setelah refund, biaya kanal dan biaya supplier, per SKU | Positif setelah settlement |
| Penanganan kasus | Kasus terbuka yang diperiksa admin pada hari operasional yang sama | 100% |

Gunakan data transaksi server untuk indikator keuangan. Analitik halaman hanya perlu kategori, tahap, kode kesalahan dan waktu. Hindari nomor tujuan, token, tautan bayar dan identitas pembayaran.

## 8. Urutan rilis dan persetujuan

1. **Uji satu produk.** Gunakan sandbox DOKU dan mode uji DigiFlazz. Uji satu transaksi hingga sukses serta jalur pending, gagal dan refund manual sebelum memperluas katalog.
2. **Pilot terbatas.** Aktifkan SKU teruji per kategori dengan batas nilai pesanan dan saldo yang disetujui pemilik. Cocokkan laporan dan mutasi setiap hari.
3. **Rilis publik.** Pemilik meninjau hasil pilot dan mematikan SKU bermasalah. Buka kategori berikutnya bila kontribusi dan kapasitas bantuan memadai.

### Daftar keputusan sebelum menerima uang pelanggan

- [ ] Pemilik memvalidasi persetujuan merchant untuk produk digital, kanal, biaya, pencairan, batas nominal dan proses refund per kanal.
- [ ] Pemilik menyetujui SKU, seller, contoh tujuan, batas margin, saldo cadangan serta batas nilai transaksi.
- [ ] Tetapkan nama, domain, kontak resmi, jam layanan, jangka waktu penanganan dan kebijakan refund serta privasi yang ditampilkan.
- [ ] Tim menguji siklus pembayaran lengkap, webhook ganda, kasus tanpa callback, pemulihan database, perlindungan akses invoice dan pemulihan akses pembeli.
- [ ] Admin menyelesaikan simulasi tutup hari dengan selisih yang dijelaskan dan satu refund yang dapat diaudit.

Rincian perilaku layar ada di [DESIGN.md](DESIGN.md). Aturan sinkronisasi, kontrol akses, status provider dan pengujian kegagalan ada di [ARCHITECTURE.md](ARCHITECTURE.md).
