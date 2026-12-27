# Kebijakan Keamanan

## Melaporkan celah keamanan

Jangan membuka issue publik untuk celah keamanan. Laporkan secara privat lewat
[GitHub Security Advisories](https://github.com/luthfihalimii/itsnionstore/security/advisories/new)
agar perbaikan bisa disiapkan sebelum detailnya tersebar.

Sertakan langkah reproduksi dan dampaknya. Jangan sertakan kata sandi, token,
kunci API, atau data pelanggan asli dalam laporan; gunakan data simulasi/sandbox.

## Ruang lingkup

Yang paling kritis di proyek ini:

- Pembayaran dan webhook (DOKU): pemalsuan status bayar, pemutaran ulang webhook.
- Supplier (DigiFlazz): pengiriman top-up tanpa pembayaran sah, pemotongan saldo ganda.
- Panel admin: autentikasi, TOTP, dan otorisasi server-side.
- Data pelanggan: nomor tujuan, invoice, dan bukti transaksi.

## Praktik keamanan proyek

- Rahasia hanya lewat variabel lingkungan dan tidak pernah masuk repo.
- Order dan webhook bersifat idempoten; harga dan margin dihitung di server.
- Dependensi dipantau Dependabot, kode dipindai CodeQL, dan rahasia yang ter-commit dicegah push protection.
- Mode simulasi ditolak saat `NODE_ENV=production`.
