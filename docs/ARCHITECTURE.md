# ARCHITECTURE · Sistem top-up prabayar

**Draf 0.2 · 26 Desember 2026 · Rancangan implementasi MVP**

[PRD dan kriteria bisnis](PRD.md) · [Layar dan interaksi](DESIGN.md)

**Mulai dari** [kontrak HTTP](#4-kontrak-http-aplikasi) · [pemetaan F01–F34](#10-kontrak-implementasi-per-fitur) · [batas transaksi](#11-batas-transaksi-dan-kondisi-bersamaan) · [contoh respons](#12-kontrak-keluaran-dan-operasi-sensitif) · [pemulihan](#13-laporan-dan-prosedur-pemulihan)

## 1. Keputusan teknis

| Area | Pilihan | Alasan dan konsekuensi |
|---|---|---|
| Repository | TypeScript, Bun Workspaces, satu `bun.lock` | Berbagi kontrak tanpa menambah orkestrator build |
| Web | Nuxt 4, Nuxt UI, Tailwind CSS, Pinia bila diperlukan | Satu aplikasi pelanggan dan admin di Cloudflare Workers |
| API | NestJS di Node.js LTS, REST, Swagger, class-validator | Satu proses aplikasi modular. Bun menangani paket dan script. |
| Data | PostgreSQL dan Prisma pada VPS | Transaksi lokal untuk pesanan, pekerjaan dan audit. Satu VPS menjadi titik kegagalan yang harus diuji pemulihannya. |
| Pekerjaan | NestJS Schedule dan tabel pekerjaan PostgreSQL | Pekerjaan bertahan saat proses mati. Belum perlu Redis atau message broker. |
| Infrastruktur | Docker Compose, Caddy, GitHub Actions | Tiga layanan VPS berupa Caddy, API dan database. Penyimpanan R2 opsional untuk aset publik. |
| Provider | DOKU Checkout Non-SNAP dan DigiFlazz Buyer API prabayar | Kontrak DOKU perlu dikonfirmasi saat onboarding. Jika merchant menggunakan SNAP, ganti adaptor dan uji ulang sebelum aktivasi. |

### Topologi

```mermaid
flowchart TD
    B[Browser] --> W[Nuxt di Workers]
    B --> G[Cloudflare dan Caddy]
    W -->|Katalog publik| G
    G --> A[NestJS]
    A --> P[(PostgreSQL)]
    A --> D[DOKU Checkout]
    A --> F[DigiFlazz]
    D -->|Notifikasi| G
    F -->|Webhook| G
    B -->|Pembayaran| D
```

Gunakan domain contoh `toko.example.com` dan `api.example.com` yang berada di situs induk yang sama. Browser memanggil API secara langsung. Worker tidak memegang kunci provider. Caddy meneruskan path webhook utuh ke NestJS. Publikasikan hanya jalur HTTPS yang diperlukan. Jangan mengekspos PostgreSQL atau port internal aplikasi.

Prerender kerangka beranda, kategori dan bantuan. Render informasi publik produk dengan SSR bila anggaran CPU Workers mencukupi. Ukur CPU dan latensi pada preview. Gunakan prerender untuk halaman produk yang mahal. Harga dan ketersediaan dimuat dari API. Checkout, invoice dan admin memakai CSR. Terapkan `Cache-Control: private, no-store` untuk respons pribadi, nonaktifkan cache CDN pada rute tersebut dan gunakan `Referrer-Policy: no-referrer` untuk alur transaksi. Cache hanya katalog publik dengan TTL pendek, misalnya 60 detik.

## 2. Monorepo dan pemisahan modul

| Path | Tanggung jawab |
|---|---|
| `apps/web` | Halaman Nuxt, aksesibilitas, formulir, tampilan status dan klien API |
| `apps/api/src/modules/catalog` | Kategori, konfigurasi tujuan, SKU, sinkronisasi harga dan saldo |
| `apps/api/src/modules/orders` | Validasi harga, invoice, akses tamu, reservasi dan orkestrasi transaksi |
| `apps/api/src/modules/payments` | Adaptor DOKU, verifikasi notifikasi, cek status dan pencocokan dana |
| `apps/api/src/modules/fulfillment` | Adaptor DigiFlazz, pemetaan tujuan, pengiriman dan pemrosesan hasil |
| `apps/api/src/modules/operations` | Kasus, refund manual, laporan dan audit |
| `apps/api/src/modules/auth` | Sesi admin dan pemeriksaan peran di server |
| `apps/api/src/jobs` | Klaim tugas, jadwal, batas laju dan pemulihan |
| `apps/api/prisma` | Skema, migrasi dan seed nonproduksi |
| `packages/shared` | Kontrak API publik, nama status dan tipe. Hindari ekspor Prisma, rahasia dan kode khusus Node ke web. |
| `packages/config`, `infrastructure` | Konfigurasi TypeScript, lint, Docker dan Caddy |

Konfigurasi root minimum yang diusulkan

```json
{
  "name": "topup-platform",
  "private": true,
  "workspaces": ["apps/*", "packages/*"],
  "scripts": {
    "dev": "bun --filter '@topup/*' --if-present dev",
    "build:web": "bun --filter @topup/web build",
    "build:api": "bun --filter @topup/api build",
    "test": "bun --filter '@topup/*' --if-present test"
  }
}
```

Definisikan nama workspace sesuai filter dan gunakan `workspace:*` untuk dependensi internal. Kunci versi Bun dan Node pada CI serta image. Jalankan `bun install --frozen-lockfile` dari root. Bangun paket bersama sebelum aplikasi jika paket mengekspor hasil kompilasi. Pastikan CI gagal jika suite pengujian wajib tidak tersedia. Jalankan hasil build API dengan Node di container produksi. Konfigurasi ini merupakan spesifikasi untuk repository yang akan dibuat.

## 3. Model data dan aturan konsistensi

Semua nilai uang disimpan dalam rupiah utuh dengan batas positif sesuai kebijakan transaksi. Gunakan `bigint` untuk akumulasi dan serialisasikan uang sebagai string desimal bulat di JSON. Simpan waktu dalam UTC dan kelompokkan laporan menurut Asia/Jakarta. Gunakan teks untuk semua ID tujuan.

| Entitas | Data penting dan batasan |
|---|---|
| `products`, `skus` | Slug unik, kategori, skema tujuan, kode buyer unik, stok, status lokal dan seller, modal, markup, batas kontribusi, versi dan waktu sinkronisasi |
| `guest_sessions` | Hash token acak, masa berlaku dan pencabutan. Satu sesi dapat memiliki banyak order. |
| `orders` | UUID, invoice unik, pemilik sesi, SKU, tujuan terenkripsi, tampilan tersamar, snapshot harga dan batas modal, versi, kedaluwarsa, penanda pemeriksaan |
| `idempotency_keys` | Unik pada sesi, operasi dan kunci. Simpan sidik payload serta ID hasil tanpa detail sensitif. |
| `payments` | Satu sesi Checkout per order untuk MVP, invoice merchant dan Request-Id unik, jumlah, status, waktu bayar, batas waktu, URL dilindungi |
| `payment_receipts` | Satu baris per transaksi dana terverifikasi dengan referensi provider unik, kanal, nominal, settlement dan biaya. Simpan penerimaan kedua sebagai selisih. |
| `fulfillments` | `order_id UNIQUE`, `ref_id UNIQUE`, status, waktu kirim, hasil terakhir, modal aktual, kode respons, serial atau token terenkripsi |
| `balance_reservations` | Per order, jumlah maksimum yang dicadangkan, waktu dan status pelepasan. Gunakan kunci baris akun supplier saat alokasi. |
| `webhook_events` | Provider, kunci deduplikasi, hash payload, waktu, status proses dan data minimum terenkripsi untuk diproses ulang |
| `jobs` | Jenis, ID objek, kunci tugas unik, jumlah upaya, waktu siap, batas sewa, kesalahan terakhir dan waktu selesai |
| `cases`, `refunds` | Alasan, penanggung jawab, status, ID penerimaan dana, bukti, jumlah dan waktu. Maksimal satu refund aktif atau selesai per penerimaan. |
| `admin_users`, `audit_logs` | Akun, peran, MFA, aktor, tindakan, entitas, alasan, perubahan tersamarkan dan waktu. Log hanya ditambah. |

Simpan harga penawaran dan batas modal saat order dibuat. Hitung batas modal dari total dikurangi cadangan biaya dan kontribusi minimum. Tolak bila di bawah modal terbaru. Cadangkan batas tersebut secara atomik hanya bila saldo efektif mencukupi. Batasi pesanan terbuka per sesi dan tujuan. Lepas saat pembayaran kedaluwarsa terkonfirmasi atau pengiriman gagal final. Untuk pengiriman sukses, perhitungkan debit sampai snapshot saldo terbaru mencakup debit itu. Jika terjadi ketidakpastian saldo, tahan penjualan dan lakukan rekonsiliasi.

## 4. Kontrak HTTP aplikasi

Semua path di bawah menggunakan prefiks `/api/v1`. Publikasikan skema OpenAPI untuk tim. Batasi akses antarmuka Swagger produksi. Kembalikan kesalahan berupa `{code, message, traceId, fields?}` tanpa payload provider.

| Metode dan rute | Akses dan perilaku |
|---|---|
| `GET /products?category=&q=` dan `GET /products/:slug` | Publik. Berikan harga, versi, kolom tujuan dan status. Sembunyikan biaya supplier. |
| `POST /guest-sessions` | Buat atau gunakan kembali cookie sesi sebelum pemesanan agar respons order yang hilang dapat dipulihkan. |
| `POST /orders` | Sesi tamu dan `Idempotency-Key`. Terima SKU, tujuan, versi harga dan total yang dilihat. Validasi ulang. Buat order dan reservasi dalam satu transaksi. |
| `POST /payments` | Sesi pemilik, invoice dan kunci idempotensi. Kembalikan URL Checkout valid atau 202 saat hasil belum pasti. Jangan membuat sesi kedua untuk invoice sama. |
| `GET /orders/latest` dan `GET /orders/:invoice` | Sesi pemilik. Baca database lokal dan sertakan status, waktu, tujuan tersamar, kasus, refund dan aksi yang diizinkan. |
| `POST /orders/:invoice/reveal` | Sesi pemilik, verifikasi ulang hak, batasi laju, audit akses dan kembalikan token bila sukses. |
| `POST /webhooks/doku` dan `POST /webhooks/digiflazz` | Autentikasi tanda tangan sesuai provider, tanpa sesi pelanggan. |
| `GET /admin/orders`, `GET /admin/orders/:invoice` | Filter status, usia, kasus dan tanggal. Detail memuat riwayat dan audit tersamarkan. |
| `PATCH /admin/skus/:id`, `GET /admin/reports` | Admin. Validasi versi perubahan. Laporan menggunakan rentang tanggal WIB. |
| `POST /admin/orders/:invoice/check` | Admin. Jadwalkan cek jika masih diizinkan. Jangan mengirim ulang secara langsung. |
| `POST /admin/orders/:invoice/refunds`, `POST /admin/refunds/:id/confirm` | Admin terotorisasi, autentikasi ulang, kunci idempotensi, alasan dan bukti. |
| `POST /admin/orders/:invoice/recover-access` | Setelah verifikasi pemilik secara manual, catat alasan dan terbitkan kode sekali pakai yang kedaluwarsa. |
| `POST /orders/recover` | Tukar kode lewat body dengan sesi penerima yang valid atau sesi baru. Pindahkan akses hanya untuk invoice tersebut dan batalkan kode secara atomik. |

Contoh permintaan order untuk produk dengan zona

```json
{
  "skuId": "demo-ml-85",
  "destination": { "playerId": "001234567", "zoneId": "1234" },
  "priceVersion": 17,
  "expectedTotal": "24500"
}
```

Gunakan 201 untuk order baru, 200 untuk hasil yang sudah ada, 409 untuk `PRICE_CHANGED`, `SKU_UNAVAILABLE` atau penggunaan kunci sama dengan isi berbeda, 422 untuk format tujuan salah dan 429 untuk batas laju. Beri hasil 404 konsisten untuk invoice yang tidak ada atau bukan milik sesi. Saat pengguna menyetujui perubahan harga, gunakan versi baru dan kunci baru. Respons pemulihan atau pengulangan selalu memeriksa status terkini.

## 5. Alur pembayaran dan pengiriman

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as NestJS
    participant P as PostgreSQL
    participant D as DOKU
    participant F as DigiFlazz
    B->>A: Buat order dan minta Checkout
    A->>P: Simpan harga, reservasi dan identitas pembayaran
    A->>D: Minta sesi pembayaran
    D-->>A: URL dan batas waktu
    A-->>B: Invoice dan URL
    B->>D: Bayar
    D->>A: Notifikasi
    A->>P: Simpan peristiwa terverifikasi
    A-->>D: Akui penerimaan
    A->>P: Cocokkan dana dan antrekan pengiriman
    A->>F: Top-up dengan ref_id tetap
    F-->>A: Hasil awal
    A->>P: Simpan perubahan status
    opt Hasil awal pending
        F->>A: Webhook hasil
        A->>P: Cocokkan dan perbarui hasil
    end
    B->>A: Baca invoice
    A-->>B: Status lokal terbaru
```

### DOKU Checkout

1. Simpan identitas permintaan sebelum HTTP. NestJS menandatangani `POST /checkout/v1/payment` sesuai Non-SNAP dengan waktu UTC. Pilih host sandbox atau produksi dari konfigurasi. Validasi domain HTTPS dari `response.payment.url` sebelum redirect. Simpan batas waktu yang sesuai dengan sesi.
2. Jika pembuatan sesi timeout, rekonsiliasi dengan invoice atau Request-Id yang sudah disimpan. Jangan menerbitkan tagihan kedua. Redirect pelanggan hanya membuka invoice.
3. Baca raw body dan header notifikasi. Verifikasi tanda tangan sesuai kontrak kanal menggunakan identitas merchant, path notifikasi sebenarnya, timestamp, request ID dan digest yang dipersyaratkan. Bedakan skema permintaan keluar dan notifikasi masuk. Gunakan test vector resmi dan sandbox.
4. Cocokkan invoice, merchant, mata uang IDR, nominal dan referensi transaksi. Simpan notifikasi secara durabel sebelum memberi respons sukses sesuai kontrak DOKU. Jika database gagal, kembalikan kegagalan sementara. Notifikasi valid tetapi tidak cocok masuk antrean pemeriksaan.
5. Terima hanya `SUCCESS` terverifikasi untuk memulai pemenuhan. Upaya kanal `FAILED` bisa belum final. Catat upaya tersebut tanpa menutup order. Bila perlu gunakan `GET /orders/v1/status/{invoice-or-request-id}` sesuai interval DOKU, paling cepat 60 detik setelah penyelesaian pembayaran. Jika waktu belum diketahui, gunakan jeda konservatif dan utamakan notifikasi.
6. Di dalam satu transaksi database, kunci order, catat penerimaan, tetapkan `PAID` dan buat satu pekerjaan pengiriman bila semua syarat lolos. Jika status sudah kedaluwarsa, ada selisih atau ada penerimaan tambahan, buka kasus dan tahan pengiriman baru.

### DigiFlazz Buyer API

- Sinkronkan katalog lewat `POST /v1/price-list`. Data berfilter dapat tertinggal 10–15 menit. Simpan snapshot berhasil terakhir dan jangan mengosongkan katalog karena respons rusak.
- Kunci order dan periksa kembali pembayaran, kasus, refund dan reservasi. Simpan `ref_id` unik sebelum menghubungi `POST /v1/transaction`. Kirim SKU, `customer_no` sesuai konfigurasi seller, tanda tangan sesuai dokumentasi dan `max_price` dari order. Jangan menahan transaksi SQL saat menunggu HTTP.
- Petakan `Sukses`, `Pending` dan `Gagal` berdasarkan hasil beserta kode respons. Timeout dan hasil ambigu tetap dalam pemeriksaan. Untuk pending prabayar, gunakan permintaan dengan **referensi dan parameter transaksi yang sama**. Jangan membuat referensi baru.
- Aktifkan secret webhook. Verifikasi `X-Hub-Signature` atas raw body sesuai dokumentasi, cocokkan event, referensi, SKU dan tujuan. Pisahkan ping dari perubahan bisnis. Abaikan regresi status dan karantina hasil final yang bertentangan.
- Jarak antarcek untuk transaksi yang sama minimal satu menit. Gunakan jeda bertambah, misalnya 1, 2, 4 dan 8 menit. Setelah 15 menit alihkan ke admin. Sebagai batas internal yang lebih konservatif, terapkan blokir aplikasi pada usia 24 jam untuk panggilan cek ulang prabayar, termasuk jalur admin. Gunakan dukungan supplier untuk kasus lama. DigiFlazz memperingatkan cek setelah 90 hari bisa membuat transaksi baru.

## 6. Status bersama dan idempotensi

| Dimensi | Nilai internal | Ketentuan |
|---|---|---|
| Pembayaran | `PENDING`, `PAID`, `EXPIRED` | Keterlambatan dicatat sebagai dana masuk disertai kasus. Pertahankan waktu kedaluwarsa historis. |
| Pengiriman | `WAITING_PAYMENT`, `QUEUED`, `PROCESSING`, `SUCCESS`, `FAILED`, `CANCELLED` | Gunakan CANCELLED untuk order kedaluwarsa tanpa kirim. FAILED hanya jika kegagalan final diketahui. |
| Kasus | `NONE`, `OPEN`, `RESOLVED` | Kasus dapat dibuka tanpa menghapus status pembayaran atau hasil supplier. |
| Refund per penerimaan | `NONE`, `REQUESTED`, `IN_PROGRESS`, `REFUNDED` | Pembayaran tetap PAID untuk audit. Status dana kembali terpisah dari pengiriman. |

**Urutan pemrosesan.** Deduplikasi peristiwa dengan ID provider bila stabil atau sidik peristiwa terverifikasi. Duplikasi bisnis ditahan lagi lewat kunci unik penerimaan, order, pengiriman dan pekerjaan. Notifikasi berbeda bisa mewakili hasil yang sama. Akui duplikat yang sudah tersimpan tanpa mengulang efek.

**Pemulihan proses.** Scheduler mengklaim pekerjaan siap menggunakan transaksi singkat dan `FOR UPDATE SKIP LOCKED`. Simpan lease dan status sebelum pekerjaan eksternal. Bila lease berakhir setelah pengiriman mungkin terjadi, lakukan pemeriksaan dengan referensi lama. Tangani balapan antara respons sinkron dan webhook dengan satu fungsi transisi yang mengunci baris. Hentikan pemrosesan otomatis saat hasil konflik.

**Refund.** Kunci penerimaan dan order. Untuk produk gagal, perlu bukti gagal final atau pembatalan terverifikasi tanpa pengiriman. Untuk dana berlebih, cocokkan penerimaan tambahan secara terpisah. Blokir refund pembayaran utama saat hasil supplier belum jelas. Admin memproses melalui kanal resmi lalu mencatat bukti yang sudah dikonfirmasi. Jangan mengembalikan dana dua kali bila pencatatan timeout. Rekonsiliasi bukti sebelum mencoba tindakan baru.

## 7. Operasional dan keamanan

| Pekerjaan | Jadwal usulan | Jika gagal |
|---|---|---|
| Ambil tugas siap | Tiap 2–5 detik, batch kecil | Pulihkan lease, batasi upaya dan buka kasus setelah batas tercapai |
| Katalog | 15 menit dengan batas provider | Blokir checkout setelah snapshot 30 menit |
| Saldo | 5 menit dan sesudah perubahan penting sesuai kuota | Tahan checkout bila data lebih dari 10 menit atau di bawah cadangan |
| Invoice dan pending | Seleksi tiap menit berdasarkan waktu cek berikutnya | Jangan polling provider dari browser atau melewati batas provider |
| Rekonsiliasi | Tiap jam dan tutup hari WIB | Bandingkan invoice, penerimaan, biaya, hasil supplier dan refund. Catat selisih per referensi. |
| Backup | Harian terenkripsi di luar VPS | Peringatan jika gagal, uji restore sebelum rilis dan berkala |

- Simpan rahasia server di konfigurasi runtime terpisah per lingkungan. Rahasia meliputi koneksi database, kredensial DOKU, API key dan secret webhook DigiFlazz serta kunci sesi dan enkripsi. Jangan menyertakan nilai dalam repo, build Nuxt atau log.
- Gunakan sesi tamu acak berentropi tinggi dalam cookie host-only API dengan `HttpOnly`, `Secure` dan `SameSite=Lax`. Kirim permintaan browser dengan credentials. CORS hanya untuk origin toko yang disetujui. Validasi Origin dan token CSRF untuk mutasi browser. Webhook menggunakan autentikasi provider tersendiri.
- Pisahkan sesi admin, wajibkan MFA dan pemeriksaan peran server. Batasi login, pembuatan order, akses invoice, pemulihan dan pengungkapan token. Terapkan Turnstile bila ada penyalahgunaan. Bebaskan path webhook dari tantangan interaktif sambil tetap memeriksa tanda tangan.
- Enkripsi tujuan, token dan bukti sensitif. Pisahkan kunci dari backup. Tentukan retensi sesi, bukti dan data pribadi sebelum peluncuran. Samarkan data pada log. Gunakan trace ID dan ID internal untuk penelusuran.
- Pantau jumlah dana tanpa order, pembayaran tanpa hasil >15 menit, antrean tertua, saldo rendah, kegagalan verifikasi, 5xx dan status backup. Kirim peringatan ke operator tanpa data pembeli.
- Saat insiden, nonaktifkan checkout baru dan pertahankan penerimaan webhook serta akses invoice. Setelah restore, tahan pekerjaan outbound sampai transaksi yang mungkin hilang dibandingkan dengan catatan kedua provider. Backup harian saja dapat kehilangan perubahan antarbackup. Tentukan kebutuhan pemulihan berbasis WAL sebelum menerima volume yang lebih besar.

## 8. Deployment dan pengujian

1. **Pull request.** Instal dari root, validasi skema Prisma, jalankan lint, typecheck, unit dan integrasi PostgreSQL. Gunakan fixture provider tersamarkan. Jalankan build Nuxt dan NestJS menurut perubahan. Perubahan lockfile atau paket bersama menguji keduanya.
2. **Staging.** Gunakan domain dan database terpisah, DOKU sandbox serta mode pengujian DigiFlazz. Verifikasi path notifikasi dan raw body melewati Cloudflare serta Caddy. Pastikan IP keluar VPS sesuai pengaturan provider. Larang kredensial produksi pada preview.
3. **Produksi.** Bangun image API dan simpan versi sebelumnya. Terapkan migrasi kompatibel via Prisma, deploy API, pastikan readiness database dan scheduler, lalu deploy Worker dari workspace web dengan Wrangler. Verifikasi halaman publik, origin dan sesi tamu.
4. **Rollback.** Kembalikan Worker atau image API ke versi kompatibel. Pertahankan data transaksi. Hindari rollback skema destruktif dan pemutaran ulang pekerjaan tanpa rekonsiliasi.

### Matriks uji sebelum rilis

| ID PRD | Simulasi | Bukti yang diharapkan |
|---|---|---|
| P01–P03, P09 | Dua pembeli memperebutkan saldo terakhir, harga berubah, SKU mati manual | Reservasi tidak melebihi saldo, respons konflik tepat, tidak ada tagihan harga lama |
| P04–P05 | Klik ganda, redirect palsu, notifikasi sukses berulang dan bersamaan | Satu invoice per upaya, paling banyak satu pengisian, tidak ada top-up dari redirect |
| P04, P07 | Kanal gagal lalu sukses, nominal salah atau sukses setelah kedaluwarsa | Gagal sementara tidak final, dana tak cocok masuk kasus |
| P05, P07 | Proses mati sesudah supplier menerima permintaan, callback datang lebih dahulu | Referensi tetap, hasil sukses tidak mundur menjadi pending |
| P06, P12 | Invoice ditebak dari browser lain, kode pemulihan dipakai dua kali | Akses ditolak, token tidak bocor, sesi lama kehilangan akses setelah pemulihan |
| P07–P08 | Status ambigu, transaksi tua, admin ganda dan konfirmasi refund berulang | Cek lama diblokir, tidak ada refund saat ambigu, satu bukti per penerimaan |
| P09–P11 | Sinkronisasi gagal, settlement berbeda, transaksi mendekati tengah malam WIB | Produk tertahan, selisih tercatat dan laporan masuk hari yang tepat |
| P05, P10 | Webhook tanpa tanda tangan atau database sementara mati | Tidak ada mutasi tanpa verifikasi, event belum tersimpan tidak diakui sukses |

## 9. Referensi implementasi

- [Bun Workspaces](https://bun.com/docs/pm/workspaces) dan [filter script](https://bun.com/docs/pm/filter)
- [Nuxt di Cloudflare Workers](https://developers.cloudflare.com/workers/framework-guides/web-apps/more-web-frameworks/nuxt/) dan [batas Workers](https://developers.cloudflare.com/workers/platform/limits/)
- [NestJS Task Scheduling](https://docs.nestjs.com/techniques/task-scheduling)
- [DOKU Checkout backend](https://developers.doku.com/accept-payments/doku-checkout/integration-guide/backend-integration), [HTTP Notification](https://developers.doku.com/get-started-with-doku-api/notification) dan [Check Status Non-SNAP](https://developers.doku.com/get-started-with-doku-api/check-status-api/non-snap)
- [DigiFlazz daftar harga](https://developer.digiflazz.com/api/buyer/daftar-harga/), [top-up](https://developer.digiflazz.com/api/buyer/topup/), [cek status](https://developer.digiflazz.com/api/buyer/cek-status/) dan [webhook](https://developer.digiflazz.com/api/buyer/webhook/)

Rujuk kontrak merchant yang aktif dan hasil sandbox untuk memfinalkan format payload, kode respons, batas laju dan kanal. Dokumen ini belum merupakan bukti bahwa integrasi sudah diuji.

## 10. Kontrak implementasi per fitur

Tabel ini memperluas kontrak bagian 4 untuk [34 pekerjaan PRD](PRD.md#3-daftar-fitur-yang-harus-dikerjakan). Semua rute aplikasi relatif terhadap `/api/v1`. Endpoint admin mengikuti autentikasi dan audit bagian 7. Operasi internal dijalankan oleh NestJS dan tidak memiliki endpoint publik. Lihat [perilaku layar](DESIGN.md#8-panduan-implementasi-per-fitur).

### A. Persiapan produk

| ID dan fitur | Modul dan titik masuk | Aturan implementasi |
|---|---|---|
| F01 · Masuk admin | **Auth** · `POST /admin/auth/login`, `POST /admin/auth/mfa`, `POST /admin/auth/logout`, `GET /admin/me` | Login awal hanya menghasilkan tantangan MFA. Rotasi sesi saat berhasil. Logout membatalkan sesi server. |
| F02 · Impor katalog | **Catalog** · `POST /admin/catalog/sync`, `GET /admin/catalog/sync/:id` | Kembalikan 202 dan ID proses. Gabungkan pemicu bersamaan. Validasi data sebelum mengganti snapshot, SKU baru nonaktif. |
| F03 · Susun produk | **Catalog** · `POST /admin/products`, `PATCH /admin/products/:id`, `GET /admin/products/:id` | Satu SKU hanya terikat satu produk. Simpan urutan, contoh, format dan versi aturan. Gunakan penyusun tujuan dari daftar yang diizinkan. |
| F04 · Harga dan margin | **Catalog** · `POST /admin/skus/:id/preview`, `PATCH /admin/skus/:id` | Hitung ulang dengan modal dan aturan terbaru saat simpan. Bila versi berlainan, kembalikan 409 dan minta pratinjau ulang. |
| F05 · Saldo | **Catalog dan Orders** · `GET /admin/balance` | Sertakan waktu snapshot, ambang, cadangan dan alasan blokir. Kunci baris akun saat memesan. |
| F06 · Status penjualan | **Catalog** · `GET /admin/skus`, `PATCH /admin/skus/:id` | Pisahkan status lokal dan status supplier. Uji aturan kelayakan yang sama di katalog dan di transaksi pembuatan order. |

### B. Pembelian tamu

| ID dan fitur | Modul dan titik masuk | Aturan implementasi |
|---|---|---|
| F07 · Beranda | **Catalog** · `GET /products` | Kelompokkan per produk, sertakan kategori dan harga minimum dari SKU layak jual. Hapus harga minimum jika semua pilihan tertutup. |
| F08 · Pencarian | **Catalog** · `GET /products?category=&q=` | Cari pada nama dan alias tanpa membedakan kapital. Batasi panjang kueri, gunakan urutan stabil dan paginasi. |
| F09 · Tujuan game | **Catalog dan Orders** · `GET /products/:slug`, `POST /orders` | Terima ID sebagai teks. Tolak kolom tujuan yang tidak dikenal. Simpan versi pemetaan seller yang dipakai saat order dibuat. |
| F10 · Nominal | **Catalog** · `GET /products/:slug` | Kirim SKU publik, nominal, kondisi tersedia, harga dan versi. Jangan mengirim kode seller, batas modal atau biaya. |
| F11 · Konfirmasi | **Orders** · `POST /orders` | Bandingkan expectedTotal dan priceVersion. Bila berbeda kembalikan PRICE_CHANGED dan penawaran baru tanpa reservasi. |
| F12 · Invoice tamu | **Orders** · `POST /guest-sessions`, `POST /orders` | Idempotensi per sesi. Simpan order, reservasi dan hasil kunci dalam satu commit. Respons memuat invoice, total dan waktu akhir. |
| F13 · Pesanan terakhir | **Orders** · `GET /orders/latest`, `GET /orders/:invoice` | Resolusi latest mendahului rute dinamis. Filter kepemilikan di query database. Jangan mengandalkan nomor invoice untuk otorisasi. |

### C. Pembayaran dan pengiriman

| ID dan fitur | Modul dan titik masuk | Aturan implementasi |
|---|---|---|
| F14 · DOKU Checkout | **Payments** · `POST /payments` | Buat satu sesi per order. Jika pembuatan belum pasti, balas 202 dan antrekan rekonsiliasi. URL hanya diberikan kepada pemilik yang boleh membayar. |
| F15 · Dana masuk | **Payments** · `POST /webhooks/doku` | Pisahkan event dari penerimaan aktual. Simpan penerimaan tidak cocok sebagai kasus, kirim ke antrean hanya sekali bila cocok. |
| F16 · Batas bayar | **Payments** · Pekerjaan reconcile_payment | Hitung menggunakan waktu server. Konfirmasi final sebelum kedaluwarsa. Bedakan sesi belum dibuat, hasil pembuatan ambigu dan sesi aktif. |
| F17 · Pengiriman | **Fulfillment** · Pekerjaan submit_fulfillment | Kunci dan cek kelayakan lagi. Buat atau gunakan baris fulfillment order. Pakai tujuan beku, ref_id tetap dan max_price. |
| F18 · Pending | **Fulfillment** · `POST /webhooks/digiflazz` dan pekerjaan check_fulfillment | Jadwalkan satu cek berikutnya per referensi. Buka kasus jika melewati ambang. Hasil akhir yang konflik membutuhkan peninjauan. |
| F19 · Status invoice | **Orders** · `GET /orders/:invoice` | Proyeksi dari database lokal dan actions berdasarkan hak akses. Kembalikan versi naik untuk menolak respons antartab yang sudah lama. |
| F20 · Bukti hasil | **Fulfillment** · `GET /orders/:invoice` | Pisahkan status transaksi dari ketersediaan bukti. Hasil wajib hilang membuka kasus detail tanpa tugas pengiriman kedua. |

### D. Operasional dan bantuan

| ID dan fitur | Modul dan titik masuk | Aturan implementasi |
|---|---|---|
| F21 · Dashboard | **Operations** · `GET /admin/overview` | Gunakan definisi filter yang sama untuk penghitung dan daftar. Sertakan waktu pengambilan dan identitas filter. |
| F22 · Daftar dan detail | **Operations** · `GET /admin/orders`, `GET /admin/orders/:invoice` | Paginasi stabil berdasarkan waktu dan ID. Tampilkan sumber event, perubahan dan penerimaan berbeda. Jangan mengirim payload mentah. |
| F23 · Kasus | **Operations** · `GET /admin/cases`, `POST /admin/cases`, `PATCH /admin/cases/:id`, `POST /admin/orders/:invoice/check` | Dukung kasus tanpa invoice. Simpan kaitan referensi bila tersedia. Perubahan memakai versi dan audit. Cek admin tunduk pada batas pekerjaan otomatis. |
| F24 · Pengembalian | **Operations** · `POST /admin/orders/:invoice/refunds`, `POST /admin/refunds/:id/start`, `POST /admin/refunds/:id/confirm` | Kunci receiptId dan order. Gunakan kunci idempotensi setiap langkah. Transisi start mencatat penanganan eksternal oleh admin, tanpa transfer API. |
| F25 · Bantuan | **Web** · Halaman publik dari konfigurasi web | Versikan kontak dan kebijakan saat build. Prefill pesan hanya dengan nomor invoice dan jenis masalah. Jangan kirim data otomatis. |
| F26 · Akses hilang | **Auth dan Orders** · `POST /admin/orders/:invoice/recover-access`, `POST /orders/recover` | Kode disimpan sebagai hash dan dikonsumsi atomik. Pindahkan satu invoice ke sesi penerima tanpa memberikan akses ke order lain. |
| F27 · Laporan | **Operations** · `GET /admin/reports`, `GET /admin/reports/entries` | Tetapkan dasar waktu setiap metrik. Gunakan agregasi per peristiwa finansial agar join dengan event tidak menggandakan nilai. |
| F28 · Rekonsiliasi | **Operations** · `GET /admin/reconciliation`, `GET /admin/audit`, `PATCH /admin/cases/:id` | Buat satu kasus per selisih terbuka. Pencocokan manual menambahkan bukti dan catatan koreksi. Pertahankan nilai asal. |

### E. Kategori dan kesiapan rilis

| ID dan fitur | Modul dan titik masuk | Aturan implementasi |
|---|---|---|
| F29 · Pulsa | **Catalog dan Orders** · `GET /products/:slug`, `POST /orders` | Gunakan skema pulsa, validasi format lokal dan operator dari konfigurasi SKU. Simpan nol awal hingga normalisasi seller yang terdokumentasi. |
| F30 · Paket data | **Catalog dan Orders** · `PATCH /admin/skus/:id`, `GET /products/:slug` | Wajibkan data terverifikasi untuk kuota, masa aktif dan pembatasan yang berlaku. Simpan deskripsi produk saat order dibuat. |
| F31 · Token PLN | **Orders** · `POST /orders/:invoice/reveal` | Periksa ulang kepemilikan, jenis SKU dan hasil sukses pada setiap permintaan. Catat akses tanpa mencatat token. |
| F32 · Gangguan global | **Operations dan Orders** · `GET /store-status` dan konfigurasi operator | Gunakan sakelar checkout pada server. Tolak order baru walau halaman tercache. Pertahankan webhook, pembacaan invoice dan pengiriman order yang sudah dibayar. |
| F33 · Uji ponsel | **Web dan API** · Uji E2E pada staging | Rekam satu invoice, satu reservasi dan satu hasil untuk dua ketukan dan pemulihan koneksi. Jangan merekam tujuan atau token nyata. |
| F34 · Pemulihan | **Operasional** · Latihan restore dan rekonsiliasi | Jalankan pada salinan terisolasi tanpa akses outbound produksi. Simulasikan satu callback hilang dan satu proses mati setelah pengiriman. |

## 11. Batas transaksi dan kondisi bersamaan

### Urutan data

```mermaid
erDiagram
  GUEST_SESSION ||--o{ ORDERS : memiliki
  ORDERS ||--o| PAYMENT : menagih
  PAYMENT o|--o{ RECEIPT : mencocokkan
  RECEIPT ||--o| REFUND : dikembalikan
  ORDERS ||--o| FULFILLMENT : mengirim
  ORDERS ||--|| RESERVATION : mencadangkan
  ORDERS o|--o{ REVIEW_CASE : diperiksa
  RECEIPT o|--o{ REVIEW_CASE : ditelusuri
```

Satu pembayaran dapat menerima beberapa penerimaan dana. Satu penerimaan boleh belum terhubung dengan pembayaran saat invoice belum dikenali. Buat kasus atas referensi itu, jangan membuat order fiktif. Satu order hanya memiliki satu pemenuhan. Gunakan satu catatan refund penuh per penerimaan pada MVP, dengan riwayat setiap percobaan pencatatan di audit.

| Data tambahan | Kunci atau indeks usulan | Perilaku |
|---|---|---|
| Akun supplier dan snapshot saldo | Akun unik, waktu observasi dan versi | Kunci baris akun untuk mengalokasikan cadangan. Catat debit yang belum tercermin. |
| Impor katalog | ID proses dan satu proses aktif per akun | Pisahkan data mentah dari pemetaan toko. Publikasikan hasil valid secara atomik. |
| Akses pemulihan | Hash kode unik, invoice, waktu berakhir dan waktu terpakai | Batalkan kode aktif sebelumnya saat menerbitkan pengganti. Batasi percobaan per sesi dan alamat sumber. |
| Kasus dan bukti | Indeks status, petugas dan waktu buka | Kaitkan ke order atau penerimaan atau event yang belum dikenali. Simpan alasan dan aktor penutupan. |
| Pekerjaan aktif | Indeks status dan waktu siap, identitas penyewa, versi sewa | Satu pekerjaan aktif untuk objek dan jenis yang sama. Pekerja lama tidak boleh menandai selesai setelah sewa berpindah. |
| Penyesuaian laporan | ID sumber unik, nilai bertanda, waktu efektif dan alasan | Tambahkan koreksi yang dapat ditelusuri. Jangan mengubah bukti asli. |

### Pembuatan order dan akhir masa berlaku

1. Bentuk upaya pembelian dengan satu kunci stabil. Simpan kunci dan identitas upaya nonrahasia di sisi klien selama proses. Jangan simpan tujuan atau token di URL. Dua permintaan dengan kunci yang sama menunggu hasil tunggal atau menerima status masih diproses.
2. Pada transaksi singkat, validasi sesi dan isi upaya. Periksa checkout global, kelayakan SKU, harga dan saldo efektif. Kunci sumber saldo sebelum alokasi. Simpan order, cadangan dan hasil idempotensi secara atomik. Jangan memanggil provider di dalam transaksi ini.
3. Untuk invoice yang sama, permintaan pembuatan sesi pembayaran memeriksa kembali status order. Catat identitas permintaan dan tandai sedang dibuat sebelum memanggil DOKU. Setelah menerima respons, simpan URL dan masa berlaku tanpa menurunkan status bila notifikasi sukses datang lebih dahulu.
4. Bila pelanggan pergi sebelum pembuatan sesi dimulai, tutup order setelah batas reservasi lokal yang dikonfigurasi. Lepaskan saldo hanya jika tidak pernah ada percobaan eksternal. Bila pembuatan mungkin sudah diterima provider, tahan dan rekonsiliasi. Waktu di browser tidak cukup untuk membuktikan transaksi gagal.
5. Bila sakelar toko ditutup, hentikan order baru dan sesi pembayaran yang belum dimulai. Hormati sesi pembayaran yang sudah terbit sesuai status DOKU. Tetap proses dana yang sah dan cocok. Bila gangguan memengaruhi pengiriman, tahan di antrean dan tampilkan pemeriksaan.

### Penerimaan pembayaran dan pekerjaan keluar

| Peristiwa | Perubahan dalam transaksi lokal | Yang tidak boleh terjadi |
|---|---|---|
| Notifikasi identik diputar ulang | Temukan event tersimpan, lanjutkan pekerjaan tertunda bila ada | Membuat penerimaan atau pengiriman kedua |
| SUCCESS pertama cocok | Kunci order, masukkan penerimaan, tetapkan PAID, buat satu tugas pengiriman bila layak | Mengakui sukses sebelum event tersimpan secara durabel |
| SUCCESS setelah kedaluwarsa final | Catat dana, pertahankan riwayat kedaluwarsa, buka kasus | Mengirim otomatis menggunakan cadangan lama |
| Penerimaan berbeda setelah produk sukses | Hubungkan penerimaan tambahan dan buka kasus khusus dana lebih | Menghapus SUCCESS, mengirim ulang atau mengembalikan penerimaan pertama |
| Cek pending bersamaan dengan webhook sukses | Terapkan hasil melalui fungsi transisi yang sama, simpan urutan versi | Menimpa SUCCESS dengan PROCESSING |
| Respons supplier tidak diketahui | Pertahankan referensi dan cadangan, jadwalkan pemeriksaan terbatas | Menganggap timeout sebagai FAILED atau langsung refund |
| Bukti produk wajib belum ada | Pertahankan hasil supplier, tandai bukti tertunda dan buat kasus | Mengirim ulang produk untuk mendapatkan bukti |
| Konfirmasi refund terulang | Kunci penerimaan, baca bukti terakhir dan kembalikan hasil yang sama | Membuat transfer atau entri finansial ganda |

**Peristiwa masuk.** Simpan event terverifikasi dan tugas pemrosesannya dalam satu commit sebelum respons sukses. Gunakan identitas transaksi finansial stabil dari kanal sebagai kunci penerimaan, terpisah dari ID pengiriman notifikasi. Jika identitas tidak cukup untuk membedakan pengiriman ulang dan dua pembayaran, tahan untuk rekonsiliasi. Kunci peristiwa dan nominal saja tidak membuktikan dua penerimaan yang berbeda.

**Pekerjaan keluar.** Setelah mengambil sewa dan memeriksa kelayakan, simpan niat pengiriman dengan satu referensi. Bila pekerja terhenti setelah permintaan mungkin terkirim, pekerja baru masuk jalur pemeriksaan dengan referensi lama. Simpan perubahan hasil dan jadwal tindak lanjut dalam satu transaksi. Setelah sewa kedaluwarsa, hasil pekerja lama tetap diperlakukan sebagai bukti yang perlu dicocokkan. Jangan menghapus hasil final yang sudah tercatat.

## 12. Kontrak keluaran dan operasi sensitif

### Contoh invoice pelanggan setelah dana masuk

```json
{
  "invoice": "INV-DEMO-001",
  "version": 6,
  "product": "Mobile Legends · 85 Diamonds",
  "destinationMasked": "••••4567 (1234)",
  "total": "24500",
  "currency": "IDR",
  "paymentStatus": "PAID",
  "fulfillmentStatus": "PROCESSING",
  "caseStatus": "NONE",
  "refunds": [],
  "resultAvailable": false,
  "actions": ["REFRESH", "CONTACT_SUPPORT"],
  "serverTime": "2026-12-26T07:35:00Z",
  "updatedAt": "2026-12-26T07:34:52Z"
}
```

Gunakan `expiresAt` ketika sesi memiliki tenggat. Sertakan ringkasan refund tersamarkan per penerimaan dan penanda dana tambahan agar UI tidak mengganti status produk utama. Jangan kembalikan URL pembayaran, token, kode pemulihan, catatan internal atau referensi finansial lengkap pada GET invoice. Sediakan URL lewat POST pembayaran yang memeriksa pemilik kembali. Setiap perubahan yang memengaruhi tampilan menaikkan versi invoice. UI mengabaikan data berversi lebih rendah.

| Kondisi | Respons usulan | Tindakan klien |
|---|---|---|
| Harga berubah | 409 PRICE_CHANGED dengan total dan versi baru | Konfirmasi ulang dan mulai upaya baru |
| Stok atau saldo tidak layak | 409 SKU_UNAVAILABLE | Muat ulang pilihan tanpa mengungkap saldo toko |
| Penjualan ditahan | 503 CHECKOUT_PAUSED | Pertahankan jalur invoice, hentikan aksi beli |
| Pembuatan sesi belum pasti | 202 PAYMENT_VERIFYING dengan invoice | Baca status lokal, jangan membuat pembayaran kedua |
| Konflik versi admin | 409 VERSION_CONFLICT | Muat ulang detail, tinjau perubahan sebelum mengirim kembali |
| Pengiriman belum final | 409 REFUND_NOT_ELIGIBLE untuk dana utama | Buka kasus dan tunggu bukti |
| Cek terlalu dini | 429 dengan Retry-After | Tampilkan waktu yang masih perlu ditunggu |
| Kode tidak sah, kedaluwarsa atau dipakai ulang | 400 RECOVERY_INVALID | Pesan generik dan akses bantuan |

### Pemulihan invoice dan bukti sensitif

- Setelah verifikasi manual, admin yang melakukan autentikasi ulang menerbitkan kode sekali pakai. Usulan masa berlaku 10 menit. Gunakan kanal resmi terverifikasi, simpan hanya hash dan jangan tampilkan kembali kode lama.
- Konsumsi kode, cek waktu, pindahkan izin invoice dan tulis audit dalam satu transaksi. Bila penerima memiliki sesi valid, pertahankan hak atas pesanan miliknya. Jika perlu rotasi, migrasikan izin sesi penerima secara aman. Jangan menyalin seluruh riwayat pemilik lama.
- Invalidasi akses lama pada order terkait, termasuk endpoint pengungkapan token. Jangan simpan hasil pengungkapan di cache, log, penyimpanan browser, analitik atau state SSR. Bersihkan tampilan saat tab ditinggalkan. Data yang sudah disalin pengguna tidak dapat ditarik kembali.
- Pencatatan refund memerlukan peran berwenang dan verifikasi ulang. Bukti cukup berupa referensi resmi yang terlindungi. Hindari menyimpan unggahan sensitif di bucket aset publik.

## 13. Laporan dan prosedur pemulihan

### Rekonsiliasi per tanggal WIB

Gunakan awal hari inklusif hingga awal hari berikutnya eksklusif dalam Asia/Jakarta, lalu konversi batas ke UTC. Pisahkan penerimaan menurut waktu pembayaran, produk menurut waktu pengiriman sukses, refund menurut waktu konfirmasi dan biaya menurut bukti settlement. Untuk laporan kontribusi per SKU, tautkan nilai ke order terkait, tandai apakah biaya sudah aktual dan simpan waktu perhitungan. Jangan menjumlahkan angka arus kas dan kontribusi sebagai dua sumber pendapatan.

| Data simulasi | Hasil laporan yang diharapkan |
|---|---|
| Dibayar 26 Des 23.59 WIB, terkirim 27 Des 00.01 WIB | Penerimaan masuk tanggal 26, pengiriman sukses masuk tanggal 27. Satu order saat dibuka dari kedua laporan. |
| Pembayaran Rp24.500, modal Rp22.000, biaya estimasi Rp500, aktual Rp600 | Kontribusi sementara Rp2.000 berubah menjadi Rp1.900 dengan jejak penyesuaian Rp100. |
| Dua penerimaan masing-masing Rp24.500, satu produk sukses, satu refund penuh | Penerimaan bruto Rp49.000, refund Rp24.500, satu produk. Hitung biaya tak terpulihkan dari kedua transaksi bila memang ada. |

### Prosedur saat insiden

1. Operator mencatat waktu awal, cakupan SKU dan penanggung jawab. Hentikan checkout baru. Bila ada risiko pengiriman ganda, hentikan pekerja pengiriman secara terpisah dan pertahankan penerimaan event selama penyimpanan masih aman.
2. Rekam batas waktu data terakhir yang konsisten. Pulihkan cadangan pada lingkungan terisolasi, tanpa kunci produksi aktif dan tanpa scheduler keluar. Verifikasi skema, jumlah order, penerimaan, refund dan pekerjaan terbuka.
3. Bandingkan periode yang terdampak dengan DOKU dan DigiFlazz menggunakan bukti provider yang tersedia. Pasangkan referensi lama. Masukkan ketidakpastian ke antrean kasus, termasuk order yang ada di provider tetapi hilang dari cadangan. Jangan mengeksekusi ulang seluruh antrean.
4. Periksa satu contoh sukses, satu pending, satu refund dan satu transaksi melintasi tengah malam. Pastikan tidak ada selisih tanpa pemilik. Catat lama pemulihan dan rentang data yang belum pulih.
5. Aktifkan pembacaan dan pemrosesan event, kemudian pekerjaan yang sudah diverifikasi, lalu checkout terbatas. Operator meninjau saldo, status provider dan antrean sebelum membuka seluruh produk.

**Keputusan tersisa sebelum produksi.** Tetapkan batas kehilangan data dan waktu pemulihan yang dapat diterima, masa sesi, retensi bukti, daftar pemegang akses, kuota provider serta format identitas transaksi per kanal. Validasi nilai tersebut di staging dan uji sandbox. Materi ini adalah rancangan kontrak internal, bukan hasil pengujian layanan aktif.
