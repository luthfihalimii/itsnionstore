# Tahap F · Audit dan perbaikan sebelum pilot

26 Desember 2026 · Pengujian lokal dengan PostgreSQL sementara, Chromium dan simulasi provider. **Transaksi nyata masih ditahan.**

## Temuan yang diperbaiki

| Area | Temuan dan tindakan | Bukti |
|---|---|---|
| F15–F17 · Pembayaran | Saat cek status menunjukkan sukses, admin bisa menutup kasus sebelum webhook masuk. Penutupan menghilangkan penghalang pembayaran. API sekarang mengembalikan 409 dan panel hanya menawarkan penyimpanan catatan. Notifikasi yang cocok menutup kasus otomatis. | [Tes pembayaran](../apps/api/test/payments.cjs) semula mendapat 200. Sekarang tombol lanjut bayar tetap hilang, POST pembayaran ditolak dan webhook mengantrekan pengiriman. |
| F15, F24 · Penerimaan | Spasi di ujung kode persetujuan membuat notifikasi kedua tercatat sebagai dana tambahan yang bisa diajukan untuk refund. Sistem menghapus spasi di kedua ujung sebelum membentuk identitas penerimaan. | Tes semula mencatat dua penerimaan. Sekarang satu, sedangkan kode berbeda tetap mencatat dana tambahan. |
| F01 · Admin dan browser | Akses tanpa sesi terverifikasi pada controller autentikasi dibatasi ke CSRF, login, MFA dan logout. Server memeriksa origin saat mulai. Nuxt mengirim kebijakan yang melarang halaman dimuat dalam frame. | [Tes konfigurasi dan sesi](../apps/api/test/stage-a.test.cjs) serta [pemeriksaan header admin](../apps/api/test/browser.cjs). |
| F04, F17 · Nominal | Server menolak MAX_TOTAL di atas batas bilangan bulat aman JavaScript sebelum nominal dikonversi untuk provider. | Pengujian konfigurasi, margin, pembulatan dan batas modal. |
| F28 · Rekonsiliasi | Pengecekan kasus biaya supplier kini memakai relasi dalam kueri awal. Pembacaan data pengiriman dan refund dibatasi ke kolom yang diperlukan. | Pengujian rekonsiliasi dan laporan lintas hari WIB. Performa pada volume produksi belum diukur. |

## Verifikasi

- Validasi Prisma, migrasi skema uji, lint, typecheck dan build API, Nuxt Node serta Cloudflare Workers berhasil.
- `bun run test:browser` meluluskan 34 tes termasuk duplikasi webhook, balapan saldo, pengiriman pending, privasi token PLN, refund bersamaan dan restore. Tidak ada tes yang dilewati.
- Pengukuran Node untuk JavaScript hasil kompilasi API yang dimuat oleh 33 tes tanpa browser mencakup 96,23% baris, 81,32% cabang dan 93,02% fungsi. Angka ini tidak mengukur cakupan UI.
- Pemeriksaan pola kredensial umum pada berkas terlacak tidak menemukan kecocokan. Git mengabaikan transkrip lokal `codex-session.md` agar keluaran terminal tidak ikut terunggah secara tidak sengaja.

## Audit dependensi

Audit awal melaporkan 23 temuan tinggi dan 3 sedang. Batas versi paket induk menghalangi perbaikan otomatis. Empat versi transitif dikunci melalui `overrides` di [package.json](../package.json). Audit ulang dengan `bun audit` pada 26 Desember 2026 melaporkan **0 temuan dari 847 paket** tanpa pengecualian.

| Jalur | Perubahan | Pemeriksaan |
|---|---|---|
| Prisma CLI → @prisma/config | deepmerge-ts 8.0.2 dan effect 3.22.1 | Konfigurasi, validasi, pembuatan client dan migrasi skema sementara |
| Nitro → archiver | readdir-glob 4.0.1 menggunakan minimatch 11.0.27 | Pemilihan berkas dalam arsip ZIP dan build Nuxt |
| Nitro → @vercel/nft → @mapbox/node-pre-gyp | tar 8.2.1 | Penelusuran berkas oleh NFT dan build Node serta Workers |

**Batas kompatibilitas.** Gunakan Node.js 24 sesuai README. Proyek memakai node-pre-gyp melalui penelusuran berkas NFT. Perintah instalasi biner node-pre-gyp 2.0.3 mengharapkan stream Node, sedangkan tar 8 mengembalikan Web Stream. Jalur instalasi biner itu tidak dipakai proyek. Sebelum menambah paket native yang memerlukannya, periksa ulang override tar. Saat memperbarui paket induk, coba lepas override satu per satu lalu ulangi instalasi dengan lockfile, audit, build dan tes.

## Risiko terbuka dan langkah sebelum pilot

1. **Pembayaran.** Konfirmasikan keunikan dan format approval_code pada sandbox merchant. Tinjau data uji lama yang mungkin memuat spasi sebelum memutar ulang event karena hash historis tidak diubah. Bila webhook sukses tidak datang, periksa bukti resmi dan minta pengiriman ulang notifikasi. Jangan membuka tagihan baru. Uji juga penggunaan ulang referensi DigiFlazz.
2. **Infrastruktur.** Build Workers memperingatkan bahwa kompatibilitas Node.js belum aktif. Uji runtime, header halaman privat dan konfigurasi proxy di staging. Pembatasan permintaan saat ini memakai memori tiap proses dan alamat sumber yang dilihat API. Periksa alamat klien di balik proxy sebelum membuka akses publik.
3. **Operasi.** Uji beban laporan dan rekonsiliasi menggunakan volume yang mewakili toko. Latihan restore lokal belum membuktikan pemulihan cadangan terenkripsi beserta kuncinya. Lanjutkan [pemeriksaan perangkat dan provider](TAHAP-E.md#batas-sebelum-pilot) sebelum transaksi nyata.
