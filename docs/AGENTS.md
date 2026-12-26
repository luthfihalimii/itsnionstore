# AGENTS.md · Toko top-up digital

Toko top-up prabayar tanpa akun pembeli (game, pulsa, paket data, token PLN). Pembayaran lewat DOKU Checkout, pengiriman lewat DigiFlazz. Sistem ini memegang uang pelanggan, jadi **kebenaran transaksi lebih penting daripada kecepatan**: jangan sampai ada tagihan ganda, pengiriman ganda, atau dana yang tidak terlacak.

## Dokumen sumber

| File | Isi |
|---|---|
| [PRD.md](PRD.md) | Scope, pekerjaan F01–F34, "Uji selesai", syarat P01–P12, aturan bisnis |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Model data, kontrak HTTP, provider, status, batas transaksi, keamanan |
| [DESIGN.md](DESIGN.md) | Rute, layar, komponen, teks UI, aksesibilitas, design token |

Sebelum mengerjakan **Fxx**, baca PRD §3, ARCHITECTURE §10 dan DESIGN §8 untuk ID itu. Kalau menyentuh order, pembayaran, pengiriman atau refund, baca juga ARCHITECTURE §5, §6 dan §11.

File ini hanya ringkasan. Kalau dokumen saling bertentangan atau tidak menjawab, berhenti dan tanyakan. Jangan memilih diam-diam.

## Kondisi proyek

- Dokumen masih Draf 0.2 dan menjelaskan repo yang akan dibuat. Cek isi repo yang sebenarnya sebelum menganggap file atau script sudah ada.
- Belum diputuskan: test runner, linter, merek, domain, kontak resmi, biaya kanal, batas margin dan transaksi, masa sesi, retensi data. Jangan mengarang nilainya. Jadikan konfigurasi dengan placeholder yang jelas.
- DOKU Checkout Non-SNAP masih asumsi sampai merchant disetujui. Isolasi di balik adaptor.

## Stack dan struktur

- TypeScript, Bun Workspaces, satu `bun.lock`
- Web: Nuxt 4, Nuxt UI, Tailwind, Pinia bila perlu, di Cloudflare Workers
- API: NestJS di Node.js LTS, REST, Swagger, class-validator
- Data: PostgreSQL + Prisma. Pekerjaan latar: NestJS Schedule + tabel `jobs`
- Infra: Docker Compose (Caddy, API, DB) di VPS, GitHub Actions
- Jangan menambah Redis, message broker, orkestrator build atau microservice

```
apps/web                      halaman pelanggan + admin, klien API
apps/api/src/modules/catalog       kategori, tujuan, SKU, sinkron harga & saldo
apps/api/src/modules/orders        harga, invoice, akses tamu, reservasi
apps/api/src/modules/payments      adaptor DOKU, notifikasi, pencocokan dana
apps/api/src/modules/fulfillment   adaptor DigiFlazz, pengiriman, hasil
apps/api/src/modules/operations    kasus, refund, laporan, audit
apps/api/src/modules/auth          sesi admin, peran
apps/api/src/jobs                  klaim tugas, jadwal, rate limit, pemulihan
apps/api/prisma                    skema, migrasi, seed nonproduksi
packages/shared                    kontrak API publik, nama status, tipe
packages/config, infrastructure    TS config, lint, Docker, Caddy
```

Batasan:

- Bun hanya untuk paket dan script. API produksi jalan di Node, jadi jangan pakai API khusus Bun di `apps/api`.
- `packages/shared` tidak boleh mengekspor Prisma, rahasia atau kode khusus Node.
- Browser memanggil API langsung. Worker tidak memegang kunci provider.
- Dependensi internal memakai `workspace:*`.

## Perintah

```bash
bun install --frozen-lockfile   # dari root
bun run dev
bun run build:web
bun run build:api
bun run test
```

- Pakai `bun run test`, bukan `bun test`. Yang kedua menjalankan test runner bawaan Bun, bukan script proyek.
- `--if-present` pada script root melewati workspace tanpa test secara diam-diam. CI harus gagal kalau suite wajib tidak ada.
- CI juga wajib menjalankan validasi skema Prisma, lint, typecheck, unit dan integrasi PostgreSQL. Tambahkan script-nya saat scaffolding.
- Jangan menyatakan sesuatu lulus kalau belum benar-benar dijalankan.

## Invarian (tidak boleh dilanggar)

### Uang, waktu, harga
- Uang = rupiah utuh. `bigint` untuk akumulasi, di JSON berupa string (`"24500"`). Konversi di boundary karena `JSON.stringify` gagal pada BigInt.
- Waktu disimpan UTC. Laporan memakai hari Asia/Jakarta: awal inklusif, awal hari berikutnya eksklusif.
- ID tujuan selalu string. Nol di depan dipertahankan.
- Harga jual = modal saat penawaran + markup, dibulatkan ke atas ke rupiah.
- Server memvalidasi ulang harga, stok, tujuan dan saldo. Beda `expectedTotal`/`priceVersion` → `PRICE_CHANGED`, tanpa reservasi.
- Order menyimpan snapshot harga dan batas modal. Tagihan tidak pernah naik setelah konfirmasi.
- Checkout ditahan bila snapshot katalog > 30 menit, saldo > 10 menit, atau saldo tidak bisa diverifikasi.

### Transaksi dan konkurensi
- Order, reservasi saldo dan hasil idempotency dibuat dalam **satu commit**.
- `Idempotency-Key` unik per sesi + operasi. Kunci sama dengan payload berbeda → 409.
- **Jangan memanggil provider di dalam transaksi database.**
- Kunci baris saldo sebelum reservasi, kunci order sebelum mengubah status. Prisma tidak punya `FOR UPDATE` bawaan, pakai `$queryRaw` di dalam interactive transaction.
- Jobs diklaim dengan `FOR UPDATE SKIP LOCKED` + lease. Pekerja dengan lease lama tidak boleh menandai selesai.
- Satu order = maksimal satu sesi pembayaran (MVP) dan satu fulfillment (`order_id` dan `ref_id` unik).
- Respons sinkron, webhook dan job cek memakai satu fungsi transisi status yang sama. `SUCCESS` tidak pernah turun ke `PROCESSING`.

### Pembayaran (DOKU)
- Hanya notifikasi `SUCCESS` terverifikasi yang cocok (merchant, invoice, IDR, nominal) yang memulai pengiriman. Redirect, screenshot dan parameter URL tidak pernah.
- Verifikasi tanda tangan atas raw body (`rawBody: true` di NestJS).
- Simpan event + job dalam satu commit **sebelum** membalas sukses. DB gagal → balas kegagalan sementara.
- `FAILED` di satu kanal belum tentu final.
- Timeout saat membuat sesi → 202 `PAYMENT_VERIFYING`, rekonsiliasi dengan invoice/Request-Id lama. Jangan buat tagihan kedua.
- Cek status paling cepat 60 detik setelah penyelesaian pembayaran.

### Pengiriman (DigiFlazz)
- Simpan `ref_id` sebelum request. Kirim `max_price` dari order.
- Retry/cek selalu memakai **referensi dan parameter yang sama**. Jangan pernah membuat `ref_id` baru untuk order yang sama.
- Timeout atau hasil ambigu bukan `FAILED`.
- Jeda cek minimal 1 menit (1, 2, 4, 8). Lewat 15 menit → kasus admin. Lewat 24 jam → cek ulang diblokir, termasuk dari admin (cek transaksi lama berisiko membuat transaksi baru).
- Webhook: verifikasi `X-Hub-Signature` atas raw body, cocokkan referensi, SKU dan tujuan.

### Kasus dan refund
- Dana terlambat, selisih nominal atau pembayaran kedua → buka kasus, tanpa kirim otomatis.
- Refund manual saja, tanpa API transfer. Dana utama hanya boleh di-refund setelah gagal final terverifikasi.
- Maksimal satu refund aktif/selesai per penerimaan. Wajib autentikasi ulang, idempotency key, alasan dan bukti.
- Admin tidak bisa memaksa sukses atau kirim ulang dengan referensi baru.
- Audit log hanya ditambah. Koreksi tidak menimpa bukti asli.

### Keamanan dan privasi
- Nomor invoice bukan otorisasi. Filter kepemilikan di query; tidak ada atau bukan milik sesi → 404 yang sama.
- Cookie tamu: host-only API, `HttpOnly`, `Secure`, `SameSite=Lax`. CORS hanya origin toko. Mutasi browser wajib cek Origin + CSRF.
- Admin: sesi terpisah, MFA, cek peran di server.
- Enkripsi tujuan, token dan bukti sensitif. Samarkan di log.
- Token, tujuan, kode pemulihan dan URL bayar tidak boleh masuk URL halaman, log, analitik atau pesan bantuan.
- Hasil reveal token tidak boleh masuk cache, browser storage atau state SSR.
- Respons pribadi: `Cache-Control: private, no-store`. Alur transaksi: `Referrer-Policy: no-referrer`.
- Jangan pernah meminta password, OTP atau PIN game.
- Tidak ada rahasia di repo, build Nuxt (termasuk `runtimeConfig.public`) atau log.

## Status

| Dimensi | Nilai |
|---|---|
| Pembayaran | `PENDING`, `PAID`, `EXPIRED` |
| Pengiriman | `WAITING_PAYMENT`, `QUEUED`, `PROCESSING`, `SUCCESS`, `FAILED`, `CANCELLED` |
| Kasus | `NONE`, `OPEN`, `RESOLVED` |
| Refund per penerimaan | `NONE`, `REQUESTED`, `IN_PROGRESS`, `REFUNDED` |

Keempatnya independen. Jangan digabung jadi satu kolom status. Pembayaran yang sudah di-refund tetap `PAID`.

## API

- Prefiks `/api/v1`. Error: `{code, message, traceId, fields?}`, tanpa payload provider.
- `POST /orders`: 201 baru, 200 sudah ada, 409 `PRICE_CHANGED`/`SKU_UNAVAILABLE`, 422 format tujuan, 429 rate limit.
- Lainnya: 503 `CHECKOUT_PAUSED`, 409 `VERSION_CONFLICT`, 409 `REFUND_NOT_ELIGIBLE`, 400 `RECOVERY_INVALID`.
- `/orders/latest` harus terdaftar sebelum `/orders/:invoice`.
- Katalog publik tidak membocorkan kode seller, modal atau biaya.
- `GET /orders/:invoice` tidak mengembalikan URL bayar, token, kode pemulihan, catatan internal atau referensi finansial lengkap.
- Server yang menentukan `actions`. Setiap perubahan tampilan menaikkan `version`.

## Web

- Mobile-first 360–430 px. Uji 320, 390, 768, 1280 px, zoom 200%, keyboard virtual.
- Beranda, kategori, bantuan: prerender. Produk: SSR bila CPU Workers cukup. Checkout, invoice, admin: CSR.
- Harga dan ketersediaan dari API. Cache hanya katalog publik (~60 detik).
- Teks UI Bahasa Indonesia, ikuti kalimat di DESIGN. Format `Rp24.500` dan `26 Des 2026, 14.35 WIB`.
- Jangan auto-pilih nominal. Tanpa carousel otomatis atau pop-up login.
- Sasaran sentuh ≥ 44×44 px, kontras ≥ 4,5:1, status = teks + ikon, `aria-live="polite"` hanya saat status berubah.
- Polling status lokal: 5 detik di menit pertama, 15 detik sampai menit ke-5. Berhenti saat tab tersembunyi atau status final.
- Invoice: urutan prioritas status di DESIGN §5 hanya untuk transaksi utama. Dana tambahan (dan kasusnya) tampil di panel terpisah dan tidak boleh menimpa "Top-up berhasil".

## Testing

- Konkurensi diuji dengan PostgreSQL asli, bukan mock Prisma.
- Provider memakai fixture tersamarkan. Sandbox DOKU dan mode uji DigiFlazz untuk staging. Jangan pakai kredensial produksi di dev, test atau preview.
- Data simulasi saja.
- Skenario wajib (lengkapnya di ARCHITECTURE §8): klik ganda, webhook ganda/bersamaan, dua pembeli berebut saldo terakhir, harga berubah, proses mati setelah kirim, callback mendahului respons, bayar setelah kedaluwarsa, akses invoice dari browser lain, konfirmasi refund berulang, transaksi melintasi tengah malam WIB.

## Definition of done

- [ ] Perilaku utama, kondisi gagal dan "Uji selesai" di PRD lulus
- [ ] ID F/P tercantum di tiket, test dan PR
- [ ] Untuk perubahan transaksi: invoice pelanggan, riwayat admin dan laporan sudah diperiksa
- [ ] Lint, typecheck, test dan build lulus
- [ ] Kontrak di `packages/shared` dan OpenAPI ikut diperbarui
- [ ] Checkbox PRD baru dicentang setelah semua di atas; fitur yang menunggu konfigurasi merchant dicatat terhambat

## Urutan kerja dan scope

`A (F01–F06)` produk → `B (F07–F13)` pembelian tamu → `C (F14–F20)` bayar & kirim → `D (F21–F28)` penanganan masalah → `E (F29–F34)` kategori & rilis.

Target pertama: satu SKU game dari aktivasi admin sampai hasil DigiFlazz di lingkungan uji. A–C hanya untuk uji. Pilot berbayar butuh A–D + F32–F34 + uji kategori yang dibuka. F29–F31 wajib sebelum kategorinya aktif.

**Di luar scope, jangan dibuat:** akun pembeli, riwayat lintas perangkat, beli ulang, validasi nickname, PPOB pascabayar, saldo internal, poin, promo, reseller, afiliasi, aplikasi native, multi-supplier/failover, refund otomatis.

## Tanya dulu sebelum

- Mengubah enum status, kontrak API, aturan uang atau idempotency
- Migrasi destruktif, atau migrasi ke database non-lokal
- Deploy, atau apa pun yang memakai kredensial produksi
- Menambah provider, layanan infra atau dependensi besar
