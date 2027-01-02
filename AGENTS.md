# AGENTS.md — ItsNionStore

Instruksi untuk agen pengkode AI yang bekerja di repo ini. Baca berkas ini dulu, lalu `README.md` dan dokumen tahap terbaru di `docs/` untuk konteks produk. Jika bertentangan, berhenti dan tanyakan; jangan menebak.

## Ringkasan proyek

ItsNionStore adalah platform top-up produk digital Indonesia: game, pulsa, paket data, dan token PLN. Pembeli tamu memesan tanpa akun, membayar lewat DOKU atau Mayar (QRIS), dan pengiriman dijalankan ke supplier DigiFlazz dari saldo deposit. Panel admin mengelola katalog, harga, promo, konten, kasus, dan refund manual.

Bar mutu inti: **order, pembayaran, dan saldo supplier harus tetap benar dan bisa dijelaskan.** Kebenaran transaksi mengalahkan fitur dan kecepatan. Gunakan mode simulasi atau sandbox; jangan menerima uang pelanggan sebelum kesiapan produksi dinyatakan pemilik.

## Stack

| Lapisan | Teknologi |
|---|---|
| Web | Nuxt (Vue 3 + TypeScript) di `apps/web` |
| API | NestJS + TypeScript di `apps/api`, prefiks `/api/v1` |
| Bersama | Paket bersama di `packages/shared` |
| Database | PostgreSQL 18 (default) dan 19 + Prisma 7 (`apps/api/prisma`) |
| Supplier | DigiFlazz (deposit, webhook prabayar) |
| Pembayaran | DOKU Checkout Non-SNAP dan Mayar V2 (QRIS, live terkunci secara default) |
| Manajer paket | Bun 1.4.3 (workspaces), Node.js 24 |

Jangan menambah framework, dependensi besar, atau layanan baru tanpa bertanya. Kunci versi dependensi; utamakan rilis stabil.

## Perintah

Docker opsional untuk simulasi. Ikuti [docs/DOCKER.md](docs/DOCKER.md). Pertahankan pemisahan volume, rahasia dan port lokal dari staging. Jalankan satu API per database. Uji migrasi, kesehatan dan pemulihan pada volume terisolasi sebelum mengubah rollout.

```bash
bun install --frozen-lockfile   # di root
bun run db                      # validasi, Prisma Client, migrasi lokal
bun run dev                     # web :3000, API :3001
bun run lint
bun run typecheck
bun run test                    # build API + tes API
bun run test:browser            # tes browser (Playwright)
bun run build:web
bun run build:api
```

Jalankan tes dan lint yang relevan untuk kode yang diubah sebelum menyatakan selesai. CI (`.github/workflows/check.yml`, job `verify`) adalah gerbang otoritatif.

## Aturan bisnis yang tidak bisa ditawar

1. **Uang:** bilangan bulat rupiah, tidak pernah float.
2. **Harga di server:** harga jual, markup/margin, biaya kanal, dan total dihitung server dari versi harga tersimpan. Jangan memercayai nilai dari klien.
3. **Idempotensi:** pembuatan order memakai `Idempotency-Key` UUID v4; pengulangan upaya yang sama mengembalikan order yang sama. Webhook DOKU, Mayar dan DigiFlazz bisa datang berkali-kali: verifikasi keaslian, proses idempoten, jangan potong saldo atau kirim top-up dua kali.
4. **Status bayar hanya dari penyedia:** jangan menandai order lunas dari peristiwa browser pelanggan; gunakan webhook terverifikasi atau cek status resmi.
5. **Hasil supplier ambigu** diperiksa dengan referensi yang sama, lalu diteruskan ke pemeriksaan manual. Jangan menebak sukses/gagal.
6. **Snapshot:** order menyimpan produk, nominal, harga, dan tujuan (tersamar di tampilan publik) saat transaksi; perubahan katalog tidak mengubah order lama.
7. **Refund** dicatat sebagai peristiwa tersendiri dengan bukti; jangan menghapus atau menimpa catatan transaksi asli.
8. **Reservasi saldo** dilepaskan lewat scheduler setelah tenggat/status final, bukan oleh klien.
9. **Bundel:** satu invoice dan satu pembayaran utama. Kunci harga dan alokasi per komponen. Gunakan referensi supplier yang sama saat memeriksa baris tanpa hasil final. Jangan kirim ulang baris sukses. Refund utama setelah seluruh hasil final hanya sebesar jumlah subtotal gagal. Pertahankan penerimaan asli dan bukti refund.
10. **Zona waktu:** jadwal dan laporan bisnis memakai `Asia/Jakarta`.
11. **Biaya bundel susulan:** lengkapi biaya kosong sekali per referensi tanpa mengulang pengiriman atau manfaat. Lepaskan reservasi komponen dan hindari debit ganda jika saldo supplier sudah diperbarui setelah komponen selesai.

## Aturan keamanan

- Pertahankan pagu reservasi belum dibayar per supplier di bawah kunci saldo, kuota kode pelanggan lintas restart dan pembatasan baca publik. Hitung hanya upaya pengiriman yang layak dalam kuota email. Pertahankan jeda untuk semua alamat dan pisahkan respons pemulihan dari hasil pengiriman. Batasi baca bersamaan per IP dan proses. Pisahkan kapasitas pendaftaran dan pemulihan. Pastikan akun ada sebelum memakai slot antrean pemulihan. Hanya admin terverifikasi boleh membuka catatan tindakan terenkripsi dan setiap pembukaan harus diaudit. Teruskan IP SSR hanya melalui proxy tepercaya. Identitas Worker memerlukan tanda tangan khusus berumur pendek dan hanya berlaku untuk kuota baca publik. Simpan revisi kasus terenkripsi tanpa teks bebas asli dalam audit. Buka satu revisi per permintaan admin terverifikasi dan catat ID audit serta pilihan revisinya. Batasi pemuatan favorit hingga dua permintaan serentak lintas halaman, tampilkan hasil per produk dan pertahankan tautan saat API membatasi permintaan. Retensi wajib menjaga laporan WIB, akses invoice, transaksi dan kasus terbuka. Gunakan role Compose `store_api` saat menjalankan API dan `store` hanya untuk migrasi serta administrasi database.

- F89 hanya menampilkan kategori dan status yang diizinkan, waktu WIB serta riwayat publik. Tampilkan usia data saat sumber gagal. Publikasi manual dibatasi untuk admin terverifikasi dan tidak mengubah transaksi.
- F90 hanya untuk QRIS DOKU simulasi lokal penuh, awalnya mati. Admin terverifikasi mengatur batas per transaksi dan harian WIB. Hanya penolakan eksplisit GAME170 tunggal sebelum pengiriman dan debit dengan satu penerimaan utama yang cocok dapat memicu refund otomatis. Kunci pagu bersama transaksi, gunakan satu referensi, cek ulang bukti setelah timeout dan jangan mengizinkan konfirmasi manual pada refund otomatis. Jangan kirim refund ke jaringan.

- F84–F85 hanya untuk admin terverifikasi. Batasi perbandingan GAME170 ke simulasi lokal penuh dan penawaran setara dengan harga terverifikasi. Pisahkan kesalahan input dari gangguan terkonfirmasi. Monitoring pasif tidak boleh memicu pembelian, mengalihkan transaksi atau membuka penutupan manual. Pertahankan batas Telegram F79.

- F83 dan F86 hanya untuk GAME170 tunggal dalam simulasi lokal penuh, dengan pengaturan oleh admin terverifikasi. Simpan keputusan awal. Periksa ulang kesehatan, kesetaraan, saldo dan batas modal sebelum mengirim. Izinkan satu perpindahan reservasi sebelum percobaan pertama atau setelah penolakan eksplisit fixture tanpa pengiriman dan debit dengan failover aktif. Pertahankan kedua referensi. Jangan alihkan hasil ambigu, sengketa atau refund.

- F81 hanya dalam simulasi lokal penuh untuk pilihan supplier pada GAME170. Pisahkan deposit, reservasi, debit dan waktu verifikasi per supplier. Tombol ketersediaan berlaku untuk semua SKU supplier itu dan hanya untuk pesanan baru. Pengisian saldo demo harus terikat versi, diaudit dan hanya menyentuh akun Nusa Demo. Admin terverifikasi memilih penawaran yang setara untuk 170 koin Indonesia dengan ID pemain dan zona. Kunci versi dan modal saat reservasi. Gunakan supplier, kode penawaran dan referensi asal saat memeriksa pengiriman. Jangan mengalihkan transaksi manual, mencocokkan lintas supplier, mengirim Nusa Demo ke jaringan atau memakainya dalam bundel.

- F87–F88 hanya untuk admin terverifikasi. Batasi tugas per provider dan periksa referensi lama setelah lease berakhir. Jangan memutar ulang karantina tanpa pemeriksaan. Impor laporan hanya untuk pencocokan berdasarkan provider dan referensi, tanpa perubahan keuangan. Jangan simpan baris mentah atau data pelanggan.

- F82 memakai simulasi atau sandbox di luar produksi dan Mayar V2 live hanya setelah aktivasi produksi. Pisahkan skema per pasangan akun, simpan rahasia hanya di API, jangan kirim produk demo ke gateway eksternal. Tarif hanya diubah admin terverifikasi. Kunci pilihan dan estimasi di sesi pertama dalam batas biaya invoice. Jangan beralih saat hasil belum pasti. Verifikasi token webhook Mayar dan cek transaksi resmi sebelum mencatat penerimaan. Jangan gunakan ID webhook sebagai ID transaksi. Jika ID transaksi absen, verifikasi tautan pembayaran dan referensi terkait melalui API Mayar sesuai lingkungan (api.mayar.io untuk sandbox, api.mayar.id untuk live). Refund memakai kanal penerimaan asal.

- F75–F78 dan F80 hanya untuk admin terverifikasi. Pisahkan sesi tamu dari akun dalam agregat. Prediksi deposit tidak memindahkan dana. Kasus aktivitas tidak wajar tidak memblokir transaksi dan koreksi harus diaudit. Pertahankan setiap revisi laporan WIB. Jangan sertakan identitas atau tujuan dalam CSV. Tampilkan status usang ketika sumber dashboard gagal.

- F71–F72 hanya untuk admin terverifikasi dan simulasi lokal penuh. Pratinjau berlaku lima menit dan terikat ke admin, versi SKU, parameter serta hasil. Batasi skenario uji GAME85 pada simulasi lokal penuh. Pertahankan markup manual, margin setelah potongan, status aktif manual dan snapshot invoice. Satu referensi final dihitung sekali. Hanya gangguan terkonfirmasi yang boleh memicu penahanan. Data usang tidak boleh memicu perubahan harga atau pemulihan.
- F73 dan F74 hanya untuk admin terverifikasi. Hitung pengiriman per referensi awal dan alokasikan biaya invoice sekali ke komponen sukses. F79 memakai satu kanal admin dari lingkungan API. Jangan kirim identitas, invoice, tujuan, kode atau tautan pembayaran ke Telegram. Matikan pengiriman saat simulasi dan pisahkan kegagalan notifikasi dari pemrosesan order.
- Otorisasi panel admin ditegakkan server-side, termasuk TOTP; menyembunyikan UI bukan kontrol akses.
- Rahasia hanya dari variabel lingkungan. Jangan commit `.env`, jangan mencatat kunci API, kata sandi, URL pembayaran, isi webhook, atau tujuan pelanggan lengkap ke log/catatan kasus.
- Kunci enkripsi (`MFA_KEY`, `DESTINATION_KEY`, `PROVIDER_DATA_KEY`) terpisah dari cadangan database; menggantinya tanpa migrasi membuat data lama tidak terbaca.
- Mode simulasi (`SUPPLIER=fixture`) ditolak saat `NODE_ENV=production`.
- Dengan `SUPPLIER=fixture`, `DOKU_SANDBOX=true` memakai skema terpisah per Client ID sandbox, menutup pembayaran simulasi lokal dan mempertahankan pengiriman simulasi. Jangan kirim e-wallet, voucher atau tagihan demo ke DOKU. Di luar produksi, DigiFlazz selalu memakai testing dan DOKU eksternal selalu sandbox.
- F66–F70 hanya untuk simulasi tagihan. Ikat hasil cek ke penyedia, tujuan, periode, nominal dan tenggat. Cegah duplikat lintas sesi. Pisahkan penerimaan dari bukti pelunasan. Setelah dana masuk, tahan perubahan atau gangguan untuk pemeriksaan dengan referensi lama. Jangan kirim ke jalur prabayar, masukkan ke bundel atau sertakan nomor lengkap dalam bukti.
- F61 hanya untuk simulasi Dompet Demo Rp10.000. Jangan kirim pesanan e-wallet ke supplier nyata atau masukkan ke bundel.
- F62–F65 hanya untuk simulasi voucher Arena Demo, Steam Wallet Demo, Google Play Demo dan Sinema Demo. Jangan minta tujuan pemain atau kata sandi layanan, kirim ke supplier nyata atau masukkan ke bundel. Simpan kode terenkripsi dan buka hanya untuk pemilik invoice. Jangan sertakan kode dalam log, daftar, analitik, notifikasi, PDF atau cache PWA. Sukses tanpa kode valid memerlukan pemeriksaan dengan referensi yang sama.
- Verifikasi ketentuan per SKU. Waktu verifikasi distribusi Google Play Demo ditetapkan server dan berlaku 24 jam. Perubahan katalog atau penghentian penjualan tidak boleh mencabut akses invoice lama.
- Percayai header penerusan hanya dari IP proxy yang ditetapkan di `TRUSTED_PROXY_IP`. Klaim invoice milik mitra melalui kampanyenya sendiri membatalkan komisi atau mencatat koreksi jika sudah dibayar.
- Batasi laju endpoint autentikasi, checkout, dan pencarian invoice. Invoice tamu memerlukan sesi asal atau sesi pemulihan. Invoice akun memerlukan sesi pelanggan aktif, termasuk saat replay, pembayaran dan pembukaan token. Klaim memerlukan bukti akses tamu dan persetujuan satu invoice.
- Pisahkan cookie admin, pelanggan dan tamu. Simpan kredensial Mailketing dan Google hanya di API. Gunakan simulasi pada tes.
- Cek nickname GGapi hanya untuk game yang dipetakan di server. Jangan simpan URL lookup, ID pemain atau kunci GGapi di log. Mode wajib memerlukan bukti server yang masih berlaku untuk tujuan tersebut.
- Kirim email transaksi hanya atas persetujuan akun terverifikasi. Kegagalan email tidak mengubah pesanan. PDF mengikuti hak akses invoice. Jangan masukkan tujuan lengkap, token atau URL pembayaran ke PDF, notifikasi atau cache PWA.
- Analitik hanya menerima kode kampanye terdaftar. Jangan menyimpan URL lengkap, parameter lain, identitas atau tujuan pelanggan pada data kunjungan. Sitemap hanya untuk beranda dan produk publik. Biarkan `NUXT_PUBLIC_SITE_URL` kosong di staging.
- F51–F56 hanya mengizinkan satu potongan per invoice. Kunci saldo dan periksa harga dalam transaksi reservasi. Simpan perolehan, penukaran, kedaluwarsa dan koreksi sebagai peristiwa terpisah. Hanya refund utama yang membalik manfaat. Jangan kirim detail pesanan kepada mitra atau mencairkan saldo diskon.
- Periksa kuota, pagu dan batas promo per akun serta sesi dalam transaksi reservasi. Perubahan kampanye tidak boleh mengubah harga invoice atau menggandakan konversi.

## Pengujian

- Setiap fitur menyertakan tes jalur sukses dan gagal.
- Cakupan wajib: total dan margin checkout, pengulangan idempoten, pemutaran ulang webhook, otorisasi admin, reservasi/pelepasan saldo, hasil supplier ambigu, refund.
- Jangan melemahkan, melewati, atau menghapus tes yang gagal untuk membuat perubahan lulus. Perbaiki penyebabnya atau tanyakan.

## Konfigurasi lingkungan

- Compose produksi hanya menjalankan API. Teruskan secret Turnstile dan kredensial R2 ke API saja. Atur site key dan URL media publik secara terpisah di web.

- Ikuti `docs/ENVIRONMENT.md`. Pertahankan validasi startup di `apps/api/src/environment.ts` sebelum pengikatan database. Perbarui template dan tes saat mengubah variabel.
- Pisahkan Compose produksi dari overlay lokal dan staging. Pertahankan `LIVE_TRANSACTIONS=false` sebagai default. Ikuti `docs/LIVE.md` dan gunakan mock untuk tes jalur live. Jangan mengaktifkan transaksi nyata tanpa persetujuan rilis dari pemilik. Uji migrasi dan pemulihan pada PostgreSQL 18 dan 19 terisolasi.

## Cara kerja

- Perubahan kecil dan terfokus; satu kepedulian per commit/PR. PR ke `main` digabung squash setelah CI hijau dan ditinjau.
- Ikuti konvensi kode di sekitarnya sebelum memperkenalkan pola baru.
- Perbarui `README.md`/`docs/` dan berkas ini bila perilaku atau konvensi berubah.
- Jangan menjalankan perintah destruktif terhadap database bersama/produksi.
