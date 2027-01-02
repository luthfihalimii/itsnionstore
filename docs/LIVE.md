# Phase 7 Batch 1 · DigiFlazz, pembayaran QRIS dan settlement

**Status** — Jalur live tersedia dalam kode dan terkunci secara default. Tes otomatis memakai respons tiruan. Belum ada verifikasi kredensial, webhook dari merchant, dana masuk atau pengiriman riil. Jangan aktifkan pilot tanpa persetujuan pemilik.

## Pemisahan akun dan pengaman

Gunakan [Compose produksi](ENVIRONMENT.md#compose-produksi) dengan database PostgreSQL terpisah, role runtime terbatas dan rahasia baru. Jangan menggunakan database simulasi, konfigurasi Caddy staging atau kunci sandbox. Pastikan pemulihan cadangan, pemantauan dan prosedur penghentian telah diuji.

| Pengaturan | Ketentuan |
|---|---|
| Lingkungan | API memerlukan `APP_ENV=production`, `NODE_ENV=production` dan `LIVE_TRANSACTIONS=true` bersamaan untuk mode live. Nilai bawaan terakhir adalah false sehingga startup produksi ditolak. |
| Jaringan | Origin toko HTTPS, IP proxy langsung tepercaya, Turnstile server dan site key web yang sesuai. Proxy harus menimpa header penerusan dan mempertahankan path serta body asli webhook. |
| Supplier | `SUPPLIER=digiflazz`, `DIGIFLAZZ_TESTING=false`, username, API key dan secret webhook prabayar. Periksa izin IP keluar, saldo, SKU dan format tujuan. |
| DOKU | `DOKU_SANDBOX=false`, Client ID dan secret Non-SNAP. Aktifkan QRIS dan verifikasi URL checkout merchant. |
| Mayar opsional | Tetapkan pilihan sebelum pengikatan awal. Jika aktif, gunakan `MAYAR_ENABLED=true`, `MAYAR_SANDBOX=false`, ID merchant, API key, token callback dan host toko yang persis sesuai tautan `*.myr.id`. Batasi QRIS dan pastikan nominal pembeli sama dengan invoice. |
| Batas operasi | Default `CHECKOUT_PAUSED=true`, `DELIVERY_PAUSED=true` dan `UNPAID_CAP_RP=0`. Tetapkan biaya, margin, buffer, pagu positif dan batas per invoice dari perjanjian merchant sebelum membuka checkout. |

API mengikat database ke kombinasi username DigiFlazz, Client ID DOKU dan ID merchant Mayar jika aktif. Mengganti identitas atau mengubah keikutsertaan Mayar setelah pengikatan membuat startup ditolak. Untuk menghentikan pilihan kanal baru, gunakan kebijakan tarif di panel dan pertahankan akses verifikasi untuk invoice lama. Jangan mereset kolom sumber akun.

## Verifikasi provider sebelum pilot

- [DigiFlazz prabayar](https://developer.digiflazz.com/api/buyer/topup/) memakai `POST /api/v1/webhooks/digiflazz` dengan pemeriksaan tanda tangan. Pengiriman live memakai batas modal snapshot dan referensi asli untuk cek ulang. Jangan membuat referensi baru saat hasil belum pasti. Nusa Demo, tagihan, voucher dan dompet simulasi tetap di luar jalur live.
- [DOKU Checkout](https://developers.doku.com/accept-payments/doku-checkout/integration-guide/backend-integration) memakai `api.doku.com` dan menerima tautan HTTPS `jokul.doku.com/checkout-link-v2/…`. Konfirmasi host dan format pada akun merchant. Daftarkan [notifikasi QRIS](https://developers.doku.com/get-started-with-doku-api/notification/http-notification-sample-non-snap) ke `POST /api/v1/webhooks/doku`. Pastikan kode persetujuan unik untuk merchant dan kanal. Status sukses tanpa webhook masuk pemeriksaan. Redirect browser tidak mengonfirmasi pembayaran.
- [Mayar V2](https://docs.mayar.id/api-reference-v2/introduction.md) memakai `api.mayar.id/hl/v2`. Daftarkan `payment.received` ke `POST /api/v1/webhooks/mayar`. Verifikasi dukungan token callback, tautan pembayaran, ID transaksi dan merchant. API memeriksa status transaksi ke Mayar sebelum mencatat penerimaan.
- Di sandbox, periksa alur sukses, kedaluwarsa, webhook ganda, respons terputus, nominal salah dan hasil ambigu. Pada pilot berizin, mulai dari satu SKU dan cocokkan invoice, satu penerimaan utama, satu pengiriman, perubahan deposit dan bukti settlement. Periksa biaya sebelum menambah volume.

## Rekonsiliasi per transaksi

Gunakan [impor laporan](../README.md#membandingkan-laporan-resmi) dari panel admin. Baris `doku,net,REF001,24000` berarti penerimaan Rp24.500 dikurangi biaya aktual Rp500, sebelum refund. Untuk Mayar gunakan ID transaksi sebagai referensi. Bandingkan refund dan debit supplier secara terpisah. Jangan memasukkan total pencairan gabungan sebagai nilai satu invoice.

Tanpa settlement atau referensi yang cocok, sistem membuka kasus tanpa pasangan. Selisih nominal menghasilkan kasus dengan nilai lokal dan laporan. Impor ulang baris net setelah koreksi biaya akan memakai settlement terbaru. Kasus lama tetap memerlukan penutupan dengan bukti. Impor tidak memindahkan dana atau mengubah saldo.

## Penghentian

Hentikan checkout baru terlebih dahulu. Jika supplier bermasalah, jeda pengiriman dan periksa pekerjaan yang sudah berjalan. Pertahankan webhook, pemantauan, dan pemeriksaan dana masuk untuk sesi yang sudah dibuat. Jangan mengganti konfigurasi produksi ke sandbox pada database yang sama. Mematikan izin live membuat API produksi gagal startup, sehingga tidak cocok untuk jeda operasional.
