# Phase 5.5 · Docker untuk simulasi

Gunakan Docker Engine dengan Compose v2.30+ di Linux, OpenSSL dan Bun 1.4.3. Perintah dijalankan dari root repo. Stack memakai Prisma 7 dan PostgreSQL 18. Alur tanpa Docker tetap bisa dipakai. Jangan jalankan dua API pada database yang sama karena setiap API menjalankan scheduler.

## Lokal

```sh
sh deploy/init-env.sh
export COMPOSE_ENV_FILES=.env.docker
docker compose build api
docker compose up -d --wait --wait-timeout 120
curl -fsS http://127.0.0.1:3001/api/v1/health
bun run --cwd apps/web dev
```

Buat file rahasia hanya sekali. Ulangi export di terminal baru. Simpan salinan kunci enkripsi secara terpisah dari dump. File yang sudah ada tidak ditimpa. Jangan mengganti password lewat file setelah volume terbentuk. PostgreSQL hanya menjalankan inisialisasi pada volume kosong. Variabel shell mengalahkan file Compose, jadi gunakan terminal tanpa kredensial proyek lain. Hindari mencetak hasil lengkap `docker compose config`.

Web memakai http://localhost:3000. Isi `TURNSTILE_SECRET_KEY` di file Docker dan pasang site key pasangannya pada web untuk alur yang membutuhkan Turnstile. Tanpa kunci, autentikasi tersebut tetap tertutup. Tidak ada akun admin bawaan. API memakai harga dan batas simulasi dari compose.yaml. Tidak ada panggilan pembayaran atau pengiriman nyata.

### Role API

Untuk volume baru, `deploy/init-env.sh` membuat dua kata sandi berbeda. Role pemilik `store` memakai `STORE_PASSWORD` untuk migrasi dan pemulihan. API hanya menerima `API_DB_PASSWORD` untuk role `store_api`. Setelah migrasi, entrypoint memperbarui hak akses dan menolak perubahan audit lama oleh role API.

Untuk volume PostgreSQL 17, ikuti langkah migrasi ke volume baru di bawah. Untuk volume PostgreSQL 18 yang sudah ada, buat dan verifikasi cadangan sebelum upgrade. Hentikan API lama. Tambahkan `API_DB_PASSWORD` acak ke file rahasia masing-masing lingkungan satu kali. Simpan kredensial lain apa adanya. Jalankan langkah berikut hanya untuk volume yang belum memiliki role tersebut. Gunakan konteks Compose dan file rahasia yang sesuai.

```sh
docker compose up -d --wait db
docker compose exec -T db psql -U postgres -d store -v ON_ERROR_STOP=1 <<'SQL'
\getenv runtime API_DB_PASSWORD
CREATE ROLE store_api LOGIN PASSWORD :'runtime';
SQL
docker compose build api
docker compose up -d --wait --wait-timeout 120
```

Untuk API di host, PostgreSQL lokal tersedia di 127.0.0.1 port 55432, database `store`. Jalankan job migrasi Compose dahulu. Gunakan `store_api` dan `API_DB_PASSWORD` pada DATABASE_URL runtime. Entrypoint mengodekan kata sandi untuk URL Prisma. Gunakan pengodean persen jika menyusun URL sendiri. DB_PORT dan API_PORT mengubah port host.

Periksa `docker compose ps -a`. Job migrate harus keluar dengan kode 0 sebelum API berjalan. Endpoint GET /api/v1/health memberikan 200 jika kueri database berhasil dan 503 jika gagal. Gunakan `docker compose down` untuk berhenti sambil mempertahankan volume. Jangan tambahkan -v. Log dibatasi tiga file masing-masing 10 MiB per container.

## Staging privat di VPS

CI menguji konfigurasi VPS dengan tambahan `compose.ci.yaml` agar tidak memublikasikan port runner. Pengujian melewati Caddy HTTPS dan memeriksa penolakan akses dokumentasi. Konfigurasi lokal diuji terpisah.

Gunakan checkout dan rahasia tersendiri. Buat file baru dengan `sh deploy/init-env.sh .env.staging` dan tambahkan nilai berikut dengan domain serta IP publik penguji yang sebenarnya.

```dotenv
WEB_ORIGIN=https://toko.example.com
API_HOST=api.example.com
STAGING_CIDR=192.0.2.10/32
```

Arahkan DNS API langsung ke VPS. Gunakan IP klien langsung tanpa CDN atau proxy tambahan. Izinkan TCP 80 dan 443 untuk HTTPS otomatis. Pastikan subnet 172.29.55.0/24 bebas. API hanya memercayai Caddy pada 172.29.55.2. Caddy menolak alamat di luar daftar dan jalur di luar /api/v1/. Swagger tidak diteruskan. Web tetap di Cloudflare Workers dengan NUXT_PUBLIC_SITE_URL kosong.

```sh
export COMPOSE_ENV_FILES=.env.staging
export COMPOSE_FILE=compose.yaml:compose.vps.yaml
export API_TAG=$(git rev-parse --short HEAD)
docker compose config --quiet
docker compose build api
docker compose up -d --wait --wait-timeout 120
```

Pertahankan ketiga export untuk perintah operasional berikutnya. Konfigurasi VPS mengabaikan override lokal agar port API dan database tidak dipublikasikan. Uji HTTPS dari IP yang diizinkan dan pastikan IP lain menerima 403. Periksa bahwa IP terlihat benar sebelum mengandalkan pembatasan akses.

### Web staging

Gunakan build khusus staging dari root repo. Ganti hostname contoh dengan API staging yang sama. Pasang juga kedua variabel NUXT_PUBLIC di lingkungan runtime Worker. Pertahankan akhiran /admin/ dan garis miring terakhir.

```sh
export NUXT_PUBLIC_API=https://api.example.com/api/v1/admin/
export NUXT_PUBLIC_SITE_URL=''
PRIVATE_STAGING=true bun run --cwd apps/web build:worker
```

Caddy hanya menerima IP penguji. Build ini menonaktifkan SSR sehingga permintaan konten dan katalog berasal dari browser penguji. JavaScript wajib aktif. Build biasa tetap memakai SSR. Setelah deploy privat, periksa dari browser penguji bahwa permintaan content dan products menuju host API staging, menghasilkan 200 dan halaman produk dapat dimuat ulang. Batasi juga akses ke Worker staging. Jangan memasukkan rahasia API ke Worker.

**Staging privat saja.** Untuk persiapan produksi, lihat [panduan pilot](LIVE.md). Template VPS memakai fixture dengan pembayaran lokal. Kode menolak fixture dan integrasi DOKU sandbox dalam NODE_ENV=production. Jangan membuka akses umum, memasang kunci live atau menerima uang. Pengujian webhook eksternal memerlukan rancangan akses terpisah.

## Cadangan dan pemulihan

### Pindah dari PostgreSQL 17 ke 18

Untuk pemasangan yang sudah memiliki data, uji pemulihan pada lingkungan terisolasi sebelum menjadwalkan cutover. PostgreSQL 18 menyimpan data di `/var/lib/postgresql/18/docker` dengan mount volume di `/var/lib/postgresql`. Gunakan dump dan volume baru untuk memindahkan data dari format PostgreSQL 17.

1. Di checkout dan konteks Compose lama, catat nama proyek aktif dari `docker compose ls`, beserta `COMPOSE_FILE`, `COMPOSE_ENV_FILES`, dan `API_TAG` (default `local`). Hentikan API dan Caddy untuk menghentikan penulisan. Buat dump final dengan `sh deploy/backup.sh "$dump"` selama database 17 masih berjalan. Simpan salinan dump dan ketiga kunci enkripsi secara terpisah. Setelah dump berhasil, jalankan `docker compose down` tanpa `-v` agar volume lama tetap tersedia.
2. Di checkout baru, pertahankan rahasia lama dan berkas Compose sesuai lingkungan. Tambahkan `API_DB_PASSWORD` acak untuk role runtime baru. Pilih nama proyek baru, misalnya `export COMPOSE_PROJECT_NAME=itsnion-staging-pg18` untuk VPS, dan tag API baru dengan `export API_TAG=$(git rev-parse --short HEAD)`. Simpan nama proyek dan tag baru bersama pengaturan Compose di server agar perintah berikutnya memakai volume 18 dan image API yang sama.
3. Verifikasi dump dengan `sh deploy/check-restore.sh "$dump"`. Jalankan hanya layanan `db` dan pulihkan dump ke database kosong menggunakan perintah di bawah. Cocokkan jumlah invoice, penerimaan, dan saldo supplier dengan data sumber sebelum menyalakan API.
4. Jalankan `docker compose build api` lalu `docker compose up -d --wait --wait-timeout 120`. Periksa keberhasilan job `migrate`, akses HTTPS, dan baca data transaksi lama dengan kunci yang sama. Proyek Compose baru memiliki volume Caddy tersendiri, jadi pastikan penerbitan sertifikat berhasil.

Jika cutover gagal sebelum ada penulisan baru, jalankan `docker compose down` tanpa `-v` dalam konteks proyek 18. Kembali ke checkout lama. Pulihkan `COMPOSE_FILE`, `COMPOSE_ENV_FILES`, dan `API_TAG` yang dicatat, lalu isi `old_project` dengan nama proyek PostgreSQL 17 yang dicatat. Jalankan `docker compose -p "${old_project:?Isi nama proyek PostgreSQL 17}" up -d --wait --wait-timeout 120` agar Compose memakai volume asal meski `COMPOSE_PROJECT_NAME` masih menunjuk proyek 18. Setelah ada penulisan pada 18, rekonsiliasi perubahan sebelum kembali ke 17 agar riwayat transaksi baru tidak hilang.

### Cadangan rutin dan restore

Sebelum memperbarui image atau menerapkan migrasi, gunakan konteks Compose yang aktif. Simpan dump di luar repo pada penyimpanan privat terenkripsi. Jadwalkan perintah berikut secara berkala dan simpan salinan di luar VPS.

```sh
mkdir -p "$HOME/itsnion-backups"
dump="$HOME/itsnion-backups/store-$(date -u +%Y%m%dT%H%M%SZ).dump"
sh deploy/backup.sh "$dump"
sh deploy/check-restore.sh "$dump"
```

Gunakan dump tepercaya saja. Pemeriksaan membuat server sementara tanpa jaringan, memulihkan arsip dan memeriksa baris Account. Pemeriksaan ini belum membuktikan kunci dapat membuka data lama. Uji pemulihan penuh pada host terpisah dengan volume baru, versi aplikasi dan tiga kunci enkripsi yang cocok. Jalankan hanya db, lalu pulihkan sebelum migrasi pertama.

```sh
docker compose up -d --wait db
docker compose exec -T db pg_restore -U store -d store --no-owner --no-privileges --single-transaction < "$dump"
```

Cocokkan jumlah invoice, saldo, riwayat pembayaran dan akses data terenkripsi sebelum mengaktifkan kembali scheduler. Jika migrasi gagal, hentikan peluncuran dan periksa log migrate. Kembali ke image lama hanya bila skema masih kompatibel. Pertahankan volume asal sampai pemulihan diverifikasi.
