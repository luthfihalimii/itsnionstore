# DESIGN · Pengalaman belanja dan operasional

**Draf 0.2 · 26 Desember 2026 · Nuxt 4 dan Nuxt UI**

[Persyaratan produk](PRD.md) · [Kontrak teknis](ARCHITECTURE.md)

**Mulai dari** [peta layar](#2-peta-layar) · [rincian F01–F34](#8-panduan-implementasi-per-fitur) · [pemulihan dan kasus khusus](#9-perjalanan-antarlayar-dan-pemulihan) · [uji tampilan](#10-skenario-peninjauan-sebelum-serah-terima)

## 1. Arah desain

Keputusan utama setiap layar harus menjawab satu pertanyaan pelanggan. Produk mana yang saya beli? Ke mana produk dikirim? Berapa totalnya? Apakah uang saya sudah diterima? Merek dan materi ilustrasi belum ditentukan. Gunakan nama deskriptif pada prototipe dan aset yang diizinkan untuk produksi.

Prioritaskan ponsel pada lebar 360–430 px. Tampilkan informasi transaksi pada latar terang, warna kuat untuk aksi utama, dan ilustrasi hanya untuk membantu mengenali produk. Hindari carousel otomatis, promo kosong dan pop-up login.

## 2. Peta layar

| Rute | Isi utama | Aksi utama | ID |
|---|---|---|---|
| `/` | Pencarian, kategori, produk pilihan, pesanan terakhir bila ada | Pilih produk | P01, P06 |
| `/kategori/[slug]` | Daftar game, operator atau PLN | Buka produk | P01 |
| `/produk/[slug]` | Petunjuk, tujuan, nominal dan harga | Periksa pesanan | P02–P03 |
| `/checkout` | Konfirmasi tujuan, nominal, total dan ketentuan | Lanjut ke DOKU | P03–P04 |
| `/invoice/[invoice]` | Pembayaran, pengiriman, hasil, bantuan | Sesuai status | P05–P08, P12 |
| `/bantuan`, `/ketentuan`, `/privasi` | Kontak resmi, kebijakan dan cara pemulihan | Hubungi bantuan | P12 |
| `/bantuan/pulihkan` | Kode sekali pakai | Pulihkan invoice | P06, P12 |
| `/admin/pesanan`, `/admin/kasus` | Pencarian, filter dan petugas | Telusuri kejadian | P07, P10 |
| `/admin/produk/[id]` | Pemetaan SKU dan simulasi harga | Simpan perubahan | P09 |
| `/admin/laporan/selisih` | Pencocokan penerimaan dan biaya | Tinjau bukti | P11 |
| `/admin` | Kasus perlu tindakan, saldo, ringkasan harian | Tinjau kasus | P09–P11 |
| `/admin/pesanan/[invoice]` | Kronologi, biaya, bukti, pemeriksaan dan refund | Tindakan yang diizinkan | P07–P10 |
| `/admin/produk`, `/admin/laporan` | Pengaturan SKU dan rekonsiliasi | Simpan atau tinjau selisih | P09–P11 |

Menu pelanggan berisi Beranda, Pesanan terakhir dan Bantuan. Akses admin melalui halaman masuk terpisah di `/admin/login`. Sembunyikan menu admin pada alur belanja.

## 3. Komposisi visual

| Token | Nilai usulan | Pemakaian |
|---|---|---|
| canvas / surface | `#F6F8FC` / `#FFFFFF` | Halaman dan panel |
| ink / muted | `#101828` / `#475467` | Judul, nilai transaksi dan petunjuk |
| primary / hover | `#4338CA` / `#3730A3` | Aksi utama dengan teks putih |
| success | `#166534` di `#DCFCE7` | Centang dan label selesai |
| pending | `#854D0E` di `#FEF9C3` | Jam dan label menunggu |
| error | `#991B1B` di `#FEE2E2` | Peringatan dan instruksi pemulihan |
| focus | `#1D4ED8` | Garis fokus 3 px dengan jarak 2 px |
| radius / spacing | 12 px / kelipatan 4 px | Panel, kolom dan tombol |

Gunakan font sistem sans-serif. Judul halaman 24/32 px, teks dan input 16/24 px, keterangan 14/20 px. Aktifkan angka tabular untuk harga dan invoice. Tulis **Rp24.500** dan **26 Des 2026, 14.35 WIB**. Nominal contoh di dokumen ini bersifat simulasi.

| Lebar | Katalog | Formulir dan ringkasan |
|---|---|---|
| < 640 px | 2 kolom, margin 16 px | Satu kolom, 2 pilihan nominal per baris, total dan tombol di bawah |
| 640–1023 px | 3–4 kolom, margin 24 px | Ringkasan setelah formulir, 3 nominal per baris |
| ≥ 1024 px | 5–6 kolom, konten maksimal 1152 px | Formulir 7/12, ringkasan 5/12 melekat saat menggulir |

## 4. Alur pembelian

### Beranda dan katalog

Letakkan kolom **Cari game atau operator** di bawah identitas toko. Tampilkan empat kategori utama, lalu produk yang bisa dibeli. Kartu produk memuat ikon, nama dan harga mulai dari SKU aktif termurah bila data segar. Gunakan rasio gambar tetap agar daftar tidak bergeser saat gambar dimuat.

- Pencarian kosong menampilkan semua pilihan. Bila hasil nihil, tampilkan “Produk tidak ditemukan. Coba nama game atau operator lain.” dan tombol **Hapus pencarian**.
- Saat data dimuat, tampilkan kerangka kartu. Bila gagal, tampilkan **Coba lagi**. Hindari menampilkan harga nol.
- Tampilkan label **Sedang gangguan** pada produk yang dikenal tetapi sementara tidak tersedia. Blokir transaksi dan jelaskan alasannya.

### Produk dan tujuan

Bagi layar menjadi tiga bagian bernomor. **1. Masukkan tujuan** dilengkapi panduan menemukan ID. **2. Pilih nominal** menggunakan kelompok radio. **3. Periksa pesanan** menampilkan total dan tombol lanjut. Jangan memilih nominal secara otomatis.

| Jenis | Kolom dan petunjuk | Validasi |
|---|---|---|
| Game dengan zona | ID pemain dan ID zona terpisah. Tampilkan contoh dari konfigurasi produk. | Kedua kolom wajib bila SKU mensyaratkan zona |
| Game tanpa zona | ID pemain sesuai format game | Tampilkan hanya kolom yang dibutuhkan |
| Pulsa atau data | Nomor HP dan operator terpilih | Pertahankan nol awal. Cocokkan format dan operator sebelum lanjut. |
| Token PLN | Nomor meter atau ID pelanggan sesuai SKU | Tampilkan ulang nomor dan nominal token secara terpisah |

Gunakan input teks dengan `inputmode="numeric"` hanya untuk format angka. Jangan menyatakan identitas pemain sudah terverifikasi bila hanya formatnya yang diperiksa. Saat pengguna beralih produk, kosongkan nominal dan kolom tujuan yang tidak kompatibel.

### Konfirmasi sebelum bayar

Contoh tampilan ringkasan untuk pembelian game

| Detail | Nilai contoh |
|---|---|
| Produk | Mobile Legends · 85 Diamonds |
| ID pemain | 001234567 |
| Zona | 1234 |
| Total pembayaran | **Rp24.500** |
| Pembayaran melalui | DOKU Checkout |

Tampilkan “Pastikan ID dan zona sudah benar. Produk yang sudah dikirim mungkin tidak dapat dialihkan.” Sediakan **Ubah tujuan** dan satu tombol dominan **Lanjut ke DOKU · Rp24.500**. Pembeli memilih kanal di halaman DOKU. Jangan meminta detail kartu atau PIN di toko.

- Bila harga berubah, tampilkan harga lama dan baru bersama tombol **Setujui Rp25.000** serta **Kembali**. Jangan meneruskan otomatis.
- Setelah ketukan pertama, tombol berubah menjadi **Menyiapkan pembayaran…** dan terkunci. Saat jaringan putus, **Periksa pesanan** melanjutkan upaya yang sama.
- Simpan akses pesanan sebelum berpindah halaman. Tampilkan petunjuk “Kembali ke Pesanan terakhir dari browser ini setelah membayar.”
- Jika halaman konfirmasi dibuka tanpa formulir yang valid, arahkan ke pemilihan produk. Jangan menyimpan tujuan di parameter URL.

## 5. Invoice dan kasus pengecualian

Urutan dari atas ke bawah adalah judul status, nomor invoice beserta tombol salin, langkah Pembayaran dan Pengiriman, detail produk dengan tujuan tersamarkan, total, waktu pembaruan, aksi dan bantuan. Tampilkan status pembayaran dan pengiriman secara terpisah. Gunakan baris pertama yang cocok untuk transaksi utama. Peristiwa dana tambahan ditampilkan terpisah mengikuti bagian 9 dan tidak menutupi hasil produk.

| Kondisi server | Judul dan penjelasan | Aksi |
|---|---|---|
| Akses tidak sah atau hilang | “Invoice tidak dapat dibuka. Gunakan browser saat memesan atau hubungi bantuan.” | Hubungi bantuan |
| Refund selesai | “Dana sudah dikembalikan.” Tampilkan nominal, waktu dan referensi tersamarkan. | Lihat rincian |
| Refund dalam proses | “Pengembalian dana sedang diproses.” Tampilkan tanggal permintaan. | Hubungi bantuan |
| Kasus pemeriksaan | “Pesanan sedang diperiksa. Jangan bayar ulang.” Pertahankan informasi pembayaran yang sudah terbukti. | Salin nomor invoice |
| Produk sukses | “Top-up berhasil.” Tampilkan hasil sesuai kategori. | Salin referensi atau lihat token |
| Dibayar, pengiriman gagal final | “Pembayaran diterima. Produk gagal dikirim.” Jelaskan langkah pengembalian dana. | Hubungi bantuan |
| Dibayar, antre atau diproses | “Pembayaran diterima. Produk sedang dikirim.” | Perbarui status |
| Kedaluwarsa terkonfirmasi tanpa pembayaran | “Waktu pembayaran sudah habis.” | Buat pesanan baru |
| Status belum pasti, kembali dari DOKU atau waktu lokal habis | “Kami sedang memeriksa pembayaran. Jangan bayar ulang.” | Perbarui status |
| Menunggu pembayaran dan sesi valid | Tampilkan total, waktu akhir dan hitung mundur | Lanjutkan pembayaran |

Untuk token PLN, tampilkan **Lihat token** setelah otorisasi. Gunakan kelompok angka agar mudah dibaca dan salin nilai asli. Jangan tampilkan token pada daftar, notifikasi, judul halaman atau pesan bantuan. Konfirmasi penyalinan dengan “Token disalin”. Jika hasil wajib belum ada, beri tahu bahwa detail sedang diperiksa dan buka kasus tanpa mengulang transaksi.

**Perilaku saat koneksi buruk.** Ambil status lokal tiap 5 detik selama menit pertama, lalu tiap 15 detik hingga 5 menit. Hentikan saat tab tersembunyi, status final atau batas tercapai. Muat ulang saat kembali ke tab. Setelah kegagalan, pertahankan status terakhir dan beri label “Belum diperbarui”. Aksi manual hanya membaca database toko.

## 6. Dashboard admin

Layar awal berprioritas pada pekerjaan yang memerlukan tindakan. Tampilkan saldo efektif beserta usia data, pembayaran tanpa hasil, kasus lebih dari 15 menit, refund terbuka dan kontribusi hari ini. Di bawahnya tampilkan tabel dengan kolom usia, invoice, produk, nominal, pembayaran, pengiriman dan tindakan. Urutkan kasus tertua lebih dulu. Di ponsel, ubah setiap baris menjadi kartu.

**Detail pesanan.** Gunakan dua panel untuk kronologi dan ringkasan finansial. Kronologi memperlihatkan asal peristiwa, waktu WIB, perubahan status dan alasan tanpa payload mentah. Tombol **Cek status** menampilkan waktu cek berikutnya. Jangan sediakan tombol untuk memaksa sukses atau mengirim ulang dengan referensi baru.

**Refund.** Admin memilih penerimaan terkait, memastikan kegagalan final untuk pembayaran utama atau memverifikasi kelebihan dana untuk pembayaran tambahan, lalu meninjau nominal terkunci. Dialog meminta alasan serta kanal. Setelah dana diproses di kanal resmi, admin memasukkan referensi bukti dan waktu konfirmasi. Tampilkan invoice dan nominal sekali lagi sebelum **Konfirmasi dana kembali**. Cegah pengajuan kedua untuk penerimaan yang sama saat refund sudah diajukan atau selesai.

**Produk.** Daftar menampilkan status manual dan supplier terpisah. Formulir edit menunjukkan simulasi modal, markup, biaya, kontribusi dan harga akhir. Jika margin di bawah batas, jelaskan penyebabnya dan blokir aktivasi.

**Laporan.** Sediakan filter rentang tanggal WIB dan kategori. Pisahkan nilai estimasi dari settlement yang sudah cocok. Klik angka untuk membuka daftar invoice penyusunnya.

## 7. Komponen dan pemeriksaan penerimaan

Gunakan komponen Nuxt UI untuk input, tombol, dialog, tabel dan badge. Buat komponen domain `DestinationForm`, `SkuPicker`, `PriceSummary`, `InvoiceStatus`, `TokenReveal`, `OrderTimeline` dan `RefundDialog`. Pemetaan keadaan layar berasal dari kontrak API bersama. Server menentukan tindakan yang diizinkan.

- [ ] Uji 320, 390, 768 dan 1280 px, zoom 200% dan keyboard virtual. Tombol bawah tidak boleh menutup input atau teks kesalahan.
- [ ] Semua aksi dapat diakses dengan keyboard, sasaran sentuh minimal 44 × 44 px dan kontras teks biasa minimal 4,5:1. Gunakan teks serta ikon untuk setiap status.
- [ ] Setelah validasi gagal, fokus ke kolom pertama yang salah. Kaitkan pesan dengan input. Kembalikan fokus setelah dialog ditutup.
- [ ] Umumkan perubahan status melalui `aria-live="polite"` hanya saat status berubah. Hindari pengumuman hitung mundur setiap detik.
- [ ] Uji kembali dari DOKU, refresh, tab ganda, jaringan putus, data kosong, SKU gangguan, harga berubah, refund dan invoice dari perangkat lain.
- [ ] Uji tampilan dengan nama produk panjang dan angka berawalan nol. Pastikan log analitik dan pratinjau tautan bebas data transaksi.

## 8. Panduan implementasi per fitur

Gunakan ID yang sama dengan [daftar kerja PRD](PRD.md#3-daftar-fitur-yang-harus-dikerjakan). Nama komponen di bawah merupakan usulan pembagian tanggung jawab di Nuxt. Tampilan admin boleh memakai panel samping di desktop dan layar penuh di ponsel. Lihat [kontrak per fitur](ARCHITECTURE.md#10-kontrak-implementasi-per-fitur) untuk sumber data masing-masing.

### A. Persiapan produk

| ID dan fitur | Layar atau komponen | Perilaku yang harus terlihat |
|---|---|---|
| F01 · Masuk admin | `/admin/login` · AdminLogin | Email dan kata sandi, lalu kode MFA. Kembali ke tujuan internal sesudah berhasil. Saat sesi habis, hapus data admin dari layar dan minta login ulang. |
| F02 · Impor katalog | `/admin/produk` · SyncPanel | Tampilkan waktu sinkron terakhir dan tombol Sinkronkan. Saat berjalan tampilkan progres, lalu jumlah SKU baru, berubah dan bermasalah. Jika gagal, pertahankan daftar lama. |
| F03 · Susun produk | `/admin/produk/[id]` · ProductEditor | Pilih SKU yang belum dipetakan. Lengkapi nama, kategori, ikon, alias, nominal, urutan dan aturan tujuan. Pratinjau formulir pelanggan sebelum menyimpan draf. |
| F04 · Harga dan margin | `/admin/produk/[id]` · MarginPreview | Pilih Rp atau %, lalu masukkan markup. Tampilkan modal, biaya, harga dan kekurangan margin dalam rupiah. Nonaktifkan aktivasi saat belum layak. |
| F05 · Saldo | `/admin` · BalanceTile | Pisahkan saldo supplier, cadangan, debit belum tercermin dan saldo efektif. Saat data usang tampilkan waktu berhasil terakhir, bukan nilai nol. |
| F06 · Status penjualan | `/admin/produk` · AvailabilitySwitch | Tampilkan dua kolom, “Aktif di toko” dan “Bisa dibeli”. Sediakan alasan jika berbeda. Setelah gagal menyimpan, kembalikan sakelar ke keadaan terakhir. |

### B. Pembelian tamu

| ID dan fitur | Layar atau komponen | Perilaku yang harus terlihat |
|---|---|---|
| F07 · Beranda | / dan `/kategori/[slug]` · ProductGrid | Tampilkan kategori yang dibuka dan harga terendah yang valid. Pisahkan kondisi kategori kosong, data gagal dimuat dan seluruh SKU gangguan. |
| F08 · Pencarian | `/kategori/[slug]` · CatalogSearch | Pertahankan kueri dan posisi saat kembali. Hapus pencarian mengembalikan daftar kategori. Abaikan hasil kueri terdahulu yang tiba terlambat. |
| F09 · Tujuan game | `/produk/[slug]` · DestinationForm | Tampilkan zona hanya bila disyaratkan. Saat ID tidak sah tandai kolom beserta contoh. Hapus kolom yang tidak berlaku saat ganti game. |
| F10 · Nominal | `/produk/[slug]` · SkuPicker | Satu radio per SKU, harga dan bonus terbaca terpisah. Jika pilihan menjadi tidak aktif, kosongkan pilihan dan jelaskan alasannya. |
| F11 · Konfirmasi | `/checkout` · PriceSummary | Kembali ke kolom tujuan tanpa kehilangan pilihan yang masih sah. Perubahan harga menampilkan dua angka dan pilihan setujui atau batal. |
| F12 · Invoice tamu | `/checkout` · CheckoutSubmit | Kunci tombol selama permintaan. Bila koneksi putus, gunakan “Periksa pesanan” dengan upaya yang sama. Buka invoice sebelum beralih ke DOKU. |
| F13 · Pesanan terakhir | / · RecentOrder | Pintasan hanya muncul jika ada invoice yang dapat diakses. Tampilkan tujuan tersamar. Tautan tanpa akses hanya menampilkan bantuan. |

### C. Pembayaran dan pengiriman

| ID dan fitur | Layar atau komponen | Perilaku yang harus terlihat |
|---|---|---|
| F14 · DOKU Checkout | `/invoice/[invoice]` · PaymentAction | Buka halaman DOKU di tab yang sama. Jika URL belum siap, tampilkan pemeriksaan dan nomor invoice. Setelah kembali, muat ulang status dari toko. |
| F15 · Dana masuk | `/invoice/[invoice]` · PaymentStep | Label lunas hanya mengikuti konfirmasi toko. Jika nominal berbeda, tampilkan pemeriksaan dan akses bantuan. Jangan tampilkan tombol pembayaran baru. |
| F16 · Batas bayar | `/invoice/[invoice]` · PaymentDeadline | Tampilkan jam akhir WIB dan sisa waktu. Saat hitung mundur nol, sembunyikan aksi dan baca status. Hindari membuka order baru selama status belum pasti. |
| F17 · Pengiriman | `/invoice/[invoice]` · DeliveryStep | Bedakan “Menunggu pengiriman” dari “Sedang dikirim”. Pertahankan langkah pembayaran selesai. Jangan tampilkan tombol kirim ulang. |
| F18 · Pending | `/invoice/[invoice]` · ReviewNotice | Tampilkan kapan status terakhir diterima. Saat beralih ke pemeriksaan, beri alasan ringkas dan bantuan tanpa menjanjikan jam selesai. |
| F19 · Status invoice | `/invoice/[invoice]` · InvoiceStatus | Dua langkah, waktu pembaruan dan satu aksi utama. Jangan hapus status lama saat offline. Saat kembali dari tab lain ambil status terbaru. |
| F20 · Bukti hasil | `/invoice/[invoice]` · DeliveryReceipt | Tampilkan produk, waktu dan referensi publik. Jika bukti wajib belum tersedia, jelaskan bahwa detail sedang ditelusuri. |

### D. Operasional dan bantuan

| ID dan fitur | Layar atau komponen | Perilaku yang harus terlihat |
|---|---|---|
| F21 · Dashboard | `/admin` · OperationsSummary | Klik kartu untuk membuka antrean dengan filter aktif yang terlihat. Bila data terlambat, beri waktu pembaruan dan opsi muat ulang. |
| F22 · Daftar dan detail | `/admin/pesanan` · OrderList | Cari invoice, filter tanggal, kategori, pembayaran dan pengiriman. Klik baris untuk kronologi. Kembali mempertahankan filter dan halaman. |
| F23 · Kasus | `/admin/kasus` · CaseDrawer | Pilih petugas, alasan dan tindakan. Tampilkan waktu cek berikutnya. Tombol tutup memerlukan ringkasan hasil serta bukti. |
| F24 · Pengembalian | `/admin/pesanan/[invoice]` · RefundDialog | Pilih baris dana, tinjau jumlah terkunci dan alasan, verifikasi ulang. Bedakan “Catat pengajuan” dari “Konfirmasi dana kembali”. |
| F25 · Bantuan | `/bantuan` · HelpPanel | Kontak, jam layanan, langkah pencarian invoice, kebijakan salah tujuan dan privasi. Sebelum membuka kanal eksternal tampilkan isi pesan yang akan dibagikan. |
| F26 · Akses hilang | `/bantuan/pulihkan` · RecoveryForm | Masukkan kode sekali pakai dari bantuan resmi, tampilkan gagal generik atau arahkan ke invoice. Hilangkan kode dari formulir setelah berhasil. |
| F27 · Laporan | `/admin/laporan` · RevenueReport | Filter rentang WIB dan kategori. Bedakan biaya aktual dan estimasi dengan teks. Klik angka untuk membuka rincian pembentuknya. |
| F28 · Rekonsiliasi | `/admin/laporan/selisih` · ReconciliationList | Tampilkan nilai toko, provider, selisih, petugas dan bukti. Pisahkan selisih belum selesai dari yang sudah cocok. |

### E. Kategori dan kesiapan rilis

| ID dan fitur | Layar atau komponen | Perilaku yang harus terlihat |
|---|---|---|
| F29 · Pulsa | `/produk/[slug]` · OperatorPicker | Bedakan nilai pulsa dan total. Pertahankan nomor bila hanya operator berubah, tetapi hapus nominal dan validasi ulang kecocokan. |
| F30 · Paket data | `/produk/[slug]` · DataPlanCard | Tunjukkan kuota utama dan masa berlaku pada judul. Letakkan bonus dan syarat wilayah atau jam dekat pilihan. Ulangi pembeda pada konfirmasi. |
| F31 · Token PLN | `/invoice/[invoice]` · TokenReveal | Nomor meter ditinjau sebelum bayar. Setelah sukses, buka token atas permintaan, salin nilai asli dan sembunyikan kembali saat layar ditinggalkan. |
| F32 · Gangguan global | Semua halaman toko · SalesNotice | Banner menjelaskan bahwa pembelian baru dihentikan. Pertahankan Pesanan terakhir, Bantuan dan status order. Bedakan gangguan global dari per SKU. |
| F33 · Uji ponsel | Seluruh perjalanan · Tim QA | Ulangi pembelian dari layar 320 px, gunakan keyboard, putuskan koneksi setelah konfirmasi dan kembali dari aplikasi bayar. Periksa nomor invoice tetap sama. |
| F34 · Pemulihan | `/admin/laporan/selisih` · Operator | Setelah simulasi gangguan, verifikasi antrean, bukti koreksi, laporan dua tanggal WIB serta waktu pembaruan sebelum membuka toko. |

## 9. Perjalanan antarlayar dan pemulihan

### Konfirmasi di ponsel

1. Pada bagian atas, tampilkan tombol kembali, nama produk dan panduan singkat. Kembali dari ringkasan mempertahankan pilihan valid selama halaman masih terbuka.
2. Ketika tujuan benar, buka pilihan nominal tanpa memindahkan fokus secara tiba-tiba. Saat keyboard menutup sebagian layar, gulir kolom bermasalah ke area yang terlihat.
3. Letakkan harga dan aksi pada bilah bawah dengan ruang aman perangkat. Sisakan ruang setinggi bilah di akhir konten. Saat tombol belum tersedia, beri alasan di dekat bagian yang belum lengkap.
4. Saat pembeli menekan lanjut, buat invoice dahulu. Ganti halaman konfirmasi di riwayat browser dengan halaman invoice sebelum membuka DOKU. Tombol kembali tidak mengirim formulir lagi.
5. Jika aplikasi pembayaran membuka browser lain, jangan meminta pembeli memasukkan ulang nomor tujuan. Tawarkan “Buka Pesanan terakhir di browser awal” atau “Pulihkan akses”.

### Satu invoice dengan beberapa kejadian

Contoh simulasi pesanan game bernilai Rp24.500. Teks dan aksi mengikuti data server. Jangan menyimpulkan status dari parameter URL atau dari waktu tunggu.

| Kejadian | Bagian utama invoice | Bagian tambahan dan aksi |
|---|---|---|
| Kembali dari DOKU sebelum notifikasi | “Kami sedang memeriksa pembayaran.” | Tampilkan waktu pembaruan dan Perbarui status. Jangan menawarkan bayar ulang. |
| Dana pertama sah, hasil belum pasti | “Pembayaran diterima. Produk sedang dikirim.” | Setelah 15 menit tampilkan pemeriksaan serta bantuan. |
| Produk berhasil dikirim | “Top-up berhasil.” | Tampilkan bukti hasil dan waktu. |
| Dana kedua benar-benar masuk | Pertahankan hasil sukses | Panel terpisah “Pembayaran tambahan Rp24.500 sedang diperiksa.” |
| Dana kedua dikembalikan | Pertahankan hasil sukses dan bukti | Tampilkan “Pembayaran tambahan Rp24.500 sudah dikembalikan” beserta waktu. Jangan menandai seluruh order batal. |

**Keadaan independen.** Render hasil produk, status pembayaran utama, refund per penerimaan dan kondisi jaringan secara terpisah. Saat produk sudah sukses tetapi token wajib belum ada, gunakan “Pengisian tercatat. Token masih diperiksa.” Sembunyikan aksi lihat token sampai tersedia.

### Pesan kegagalan dan fokus

| Sinyal | Teks yang dilihat pembeli | Tindakan dan fokus |
|---|---|---|
| PRICE_CHANGED | “Harga berubah. Periksa total baru sebelum lanjut.” | Fokus judul perubahan, tampilkan harga lama dan baru. Batalkan atau setujui. |
| SKU_UNAVAILABLE | “Pilihan ini sedang tidak tersedia.” | Hapus pilihan, pertahankan tujuan yang cocok dan fokus ke kelompok nominal. |
| CHECKOUT_PAUSED | “Pembelian baru sedang dihentikan sementara. Pesanan yang sudah masuk tetap bisa dicek.” | Pindah ke banner. Pertahankan pintasan invoice. |
| Respons order hilang | “Pesanan mungkin sudah dibuat. Periksa dulu sebelum mencoba lagi.” | Periksa upaya yang sama. Jika halaman dimuat ulang, periksa pesanan terakhir dan cocokkan sebelum lanjut. |
| Akses invoice ditolak | “Gunakan browser saat memesan atau pulihkan akses.” | Fokus ke Bantuan. Jangan mengungkap apakah invoice benar-benar ada. |
| Batas permintaan | “Tunggu sebentar sebelum mencoba lagi.” | Tampilkan waktu coba berikutnya jika tersedia. Jangan menjalankan pengulangan otomatis selama masa tunggu. |
| Salin gagal | “Belum tersalin. Pilih teks untuk menyalin.” | Pilih teks yang sudah dibuka pengguna. Jangan membuka token secara otomatis. |

### Admin menangani kasus

- **Penerimaan tanpa invoice.** Buka kasus dari daftar selisih. Tampilkan referensi tersamar, nominal, kanal, waktu, petugas dan status pencocokan. Jangan menampilkan tombol pengiriman. Tautkan bukti pemeriksaan sebelum kasus diselesaikan.
- **Dua admin mengedit bersamaan.** Bila versi berubah, pertahankan catatan lokal yang belum dikirim. Tampilkan versi server, siapa yang mengubahnya dan tombol muat ulang. Jangan menimpa tindakan refund yang sudah selesai.
- **Permintaan konfirmasi refund terputus.** Tampilkan “Status pencatatan belum pasti.” Muat ulang detail penerimaan dan riwayat. Jangan mengarahkan admin untuk mentransfer lagi.
- **Pemulihan tamu.** Tampilkan kode sekali saja setelah admin mengonfirmasi verifikasi bukti. Tunjukkan masa berlaku dan nomor invoice tersamar. Pengguna memasukkan kode di halaman pemulihan. Jangan sertakan kode pada URL, isi pesan bawaan, analitik atau riwayat admin.
- **Sesi admin berakhir.** Tutup dialog sensitif dan hapus isi bukti dari tampilan. Setelah login ulang, ambil status terbaru sebelum menawarkan tindakan kembali.

## 10. Skenario peninjauan sebelum serah terima

| Perangkat atau situasi | Urutan uji | Hasil yang perlu direkam |
|---|---|---|
| 320 px dan font besar | Pilih paket dengan nama panjang, buka syarat, kembali lalu ganti operator | Syarat tidak terpotong, pilihan lama dihapus, harga tidak menutupi kolom |
| 390 px dan jaringan terputus | Ketuk lanjut dua kali, putus jaringan sesudah order tersimpan, buka kembali Pesanan terakhir | Satu invoice, tujuan tersamar, aksi berikutnya jelas |
| Keyboard tanpa mouse | Cari produk, pilih nominal, ubah tujuan, terima harga baru | Urutan fokus mengikuti alur dan semua kontrol dapat dioperasikan |
| Pembaca layar | Pantau pending sampai hasil sukses | Perubahan status diumumkan satu kali, nominal dan label tombol dapat dipahami |
| Admin 1280 px dan 390 px | Buka selisih, catat refund tambahan, kembali ke transaksi | Bukti produk sukses tetap tampil, penerimaan yang dikembalikan dapat dibedakan |
| Dua browser | Pulihkan satu dari dua pesanan, lalu buka kembali keduanya | Akses lama hanya hilang untuk invoice yang dipulihkan. Tidak ada token di layar tanpa akses. |

Gunakan data simulasi. Simpan bukti tiap skenario dengan ID fitur, ukuran layar, kondisi awal, hasil aktual dan masalah yang tersisa. Matriks ini merupakan rencana pengujian.
