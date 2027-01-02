# Phase 7 Batch 0 · Lingkungan aplikasi

**Status rilis** — Gunakan simulasi lokal atau staging privat. Produksi terkunci secara default. Baca [ketentuan pilot](LIVE.md). Jangan memasang kunci live atau membuka akses publik.

## Pilih lingkungan

| Tujuan | Berkas | Perilaku |
|---|---|---|
| Pengembangan tanpa Docker | `apps/api/.env.example`, `apps/web/.env.example` | Salin masing-masing ke `.env` di direktori yang sama. Swagger tersedia di development. |
| Docker lokal | `.env.docker.example` | Referensi untuk `sh deploy/init-env.sh`. Compose memakai PostgreSQL 18 dan port loopback. |
| Staging privat | `.env.staging.example` | Tambahkan isinya ke berkas baru hasil `sh deploy/init-env.sh .env.staging`. Ganti host dan batasi CIDR penguji. |
| Persiapan produksi | `.env.production.example` | Kontrak untuk API dengan PostgreSQL eksternal. Validasi struktur saja. |

Jangan menimpa instalasi yang sudah ada. Pisahkan proyek Compose, database, akun dan kunci setiap lingkungan. Rahasia disimpan di luar Git dengan izin terbatas. Jangan menyalin hasil lengkap `docker compose config` ke log. Variabel shell dapat mengalahkan nilai dari berkas.

## Pengembangan dan staging

Ikuti [langkah lokal](../README.md#menjalankan-secara-lokal) atau [panduan Docker](DOCKER.md). Sebelum upgrade, isi `CUSTOMER_SESSION_MINUTES` dan `CUSTOMER_CODE_MINUTES` bila belum ada. Contoh baru memakai 60 dan 10 menit. Nilai contoh finansial hanya untuk simulasi.

- `APP_ENV` membedakan `development` (default untuk instalasi lama) dan `staging`. Node memakai `NODE_ENV=development` atau `test`. Produksi memerlukan kedua variabel bernilai `production` dan izin eksplisit untuk transaksi live. Nilai yang tidak dikenal juga ditolak.
- API memeriksa URL PostgreSQL, port, origin, proxy, kunci, batas pesanan, sesi dan konfigurasi provider saat startup. Isi `DATABASE_URL` secara eksplisit. Buat tiga kunci berbeda dengan menjalankan `openssl rand -hex 32` tiga kali. Untuk menggunakan pagu otomatis, hapus variabel `UNPAID_CAP_RP`. Nilai kosong tidak valid dan nol menghentikan reservasi.
- Staging memerlukan origin HTTPS tanpa path atau garis miring akhir. Swagger dinonaktifkan. Tetapkan `PRIVATE_STAGING=true` saat build web privat agar browser mengakses API secara langsung. Batasi juga akses ke web. Biarkan `NUXT_PUBLIC_SITE_URL` kosong.
- Untuk Worker SSR, gunakan secret runtime Cloudflare `WORKER_VISITOR_KEY` dengan nilai acak 32 byte berbentuk heksadesimal yang sama di API dan Worker. Gunakan kunci tersendiri dan atur proxy langsung tepercaya. Jangan menaruh secret di `NUXT_PUBLIC_*`.
- `ADMIN_EMAIL` dan `ADMIN_PASSWORD` hanya untuk perintah pembuatan admin. Jangan menyimpannya di template.

Validasi berkas yang sudah diisi tanpa memulai layanan dari root repositori.

```sh
docker compose --env-file .env.docker -f compose.yaml -f compose.override.yaml config --quiet
docker compose --env-file .env.staging -f compose.yaml -f compose.vps.yaml config --quiet
```

## PostgreSQL 19

CI menjalankan migrasi Prisma, tes API, browser dan pemulihan pada 18.7 dan 19.0 dengan klien sesuai versi. PostgreSQL 18 tetap default Compose. Pengujian database baru tidak membuktikan bahwa data VPS lama bisa dipindahkan tanpa masalah.

Untuk uji mandiri, siapkan database lokal kosong dan terisolasi. Gunakan Node 24, Bun 1.4.3, Chromium Playwright serta `pg_dump` dan `psql` versi 19 di PATH. Periksa tujuan `DATABASE_URL` sebelum menjalankan dari root.

```sh
bun install --frozen-lockfile
bun run db
bun run build:web
bun run test:browser
```

Jangan memasang volume 17 atau 18 langsung ke server 19. Sebelum perpindahan, hentikan penulisan, cadangkan data dan kunci, lalu uji restore ke cluster 19 terpisah. Cocokkan invoice, pembayaran, saldo, reservasi, audit, hak akses dan status migrasi. Pertahankan cluster lama untuk rollback. Setelah ada penulisan baru, rekonsiliasi sebelum kembali ke cluster lama. Script `deploy/check-restore.sh` khusus stack Compose 18.

## Cloudflare untuk produksi

Compose hanya menjalankan API. Atur dua variabel publik di lingkungan Nuxt atau Worker secara terpisah. Entri `NUXT_PUBLIC_*` di `.env.production.example` hanya sebagai referensi. Jangan unggah berkas produksi API ke web.

| Fitur | API di VPS | Web Nuxt |
|---|---|---|
| Turnstile untuk login admin | `TURNSTILE_SECRET_KEY` | `NUXT_PUBLIC_TURNSTILE_SITE_KEY` |
| R2 untuk media admin | `CLOUDFLARE_ACCOUNT_ID`, `R2_BUCKET`, `CLOUDFLARE_R2_TOKEN` | `NUXT_PUBLIC_R2_URL` |

Gunakan pasangan kunci dari widget Turnstile yang sama. Daftarkan hostname `WEB_ORIGIN` di Cloudflare. API memeriksa hostname dan aksi `admin_login`.

R2 opsional. Gunakan API token Bearer Cloudflare dengan izin menulis objek pada bucket media. Isi URL publik bucket seperti `https://cdn.example.com`. Web menambahkan `/media/` dan nama berkas. Kosongkan URL untuk menonaktifkan unggahan di panel.

## Compose produksi

`compose.production.yaml` berdiri sendiri. Web dan terminasi TLS dikelola terpisah. API hanya di loopback host, memakai image lokal bertag yang ditinjau, filesystem read-only dan role runtime `store_api`. Tidak ada layanan database, migrasi otomatis, kredensial pemilik database atau fixture. Checkout dan pengiriman dijeda. Pagu awal nol.

Gunakan alamat PostgreSQL yang dapat dijangkau dari jaringan privat container. Loopback di dalam container mengarah ke container sendiri. Gunakan koneksi dengan verifikasi sertifikat untuk database jarak jauh. Jangan membuka port database ke internet. Role migrasi terpisah mengikuti [panduan hak akses](DOCKER.md#role-api).

```sh
sh deploy/test-production.sh
```

Tes menggunakan data sintetis dan memeriksa bahwa template kosong ditolak. Untuk memeriksa konfigurasi yang telah diisi gunakan `docker compose --env-file .env.production -f compose.production.yaml config --quiet`. Pemeriksaan ini hanya memvalidasi struktur dan keberadaan nilai wajib. API menolak startup produksi saat `LIVE_TRANSACTIONS=false`. Persetujuan rilis dan pengujian operasional harus selesai sebelum aktivasi.
