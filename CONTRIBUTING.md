# Berkontribusi ke ItsNionStore

ItsNionStore adalah platform top-up produk digital (game, pulsa, paket data, token PLN) dengan supplier DigiFlazz dan pembayaran DOKU. Uang pelanggan dan saldo supplier adalah inti sistem ini: kebenaran transaksi lebih penting daripada kecepatan fitur.

## Menyiapkan lingkungan

Ikuti bagian "Menjalankan secara lokal" di `README.md`. Ringkasnya: Node.js 24, Bun 1.4.3, PostgreSQL lokal khusus pengembangan, lalu `bun install --frozen-lockfile` di root.

Gunakan mode simulasi (`SUPPLIER=fixture`) atau akun sandbox untuk pengembangan. Jangan menerima uang pelanggan dari lingkungan pengembangan, dan jangan memakai kredensial produksi di mesin lokal.

## Alur kerja

1. Buat branch dari `main` dengan nama yang jelas, misalnya `feat/...`, `fix/...`, atau `docs/...`.
2. Buat perubahan kecil dan terfokus: satu kepedulian per pull request.
3. Jalankan pemeriksaan sebelum membuka pull request:

   ```bash
   bun run lint
   bun run typecheck
   bun run test
   ```

4. Buka pull request ke `main` dan isi templatnya, termasuk hasil pengujian.
5. Pull request digabung dengan squash setelah CI hijau dan ditinjau.

## Aturan yang tidak bisa ditawar

- Harga, margin, biaya kanal, dan total order dihitung di server. Jangan pernah memercayai nilai dari klien.
- Pembuatan order dan pemrosesan webhook pembayaran/supplier harus idempoten: pengulangan dengan kunci yang sama tidak boleh membuat order ganda, memotong saldo dua kali, atau mengirim top-up dua kali.
- Uang disimpan sebagai bilangan bulat rupiah, bukan float.
- Rahasia (kunci API DigiFlazz/DOKU, kunci enkripsi, kata sandi) hanya lewat variabel lingkungan. Jangan commit `.env`, jangan mencatat rahasia atau data tujuan pelanggan ke log.
- Status pembayaran hanya berubah dari webhook/cek status resmi penyedia, bukan dari peristiwa di browser pelanggan.
- Migrasi database di `apps/api/prisma/` wajib ditinjau pemilik repo.

## Laporan bug dan keamanan

Gunakan templat issue untuk bug dan permintaan fitur. Celah keamanan dilaporkan secara privat lewat tab Security, bukan issue publik. Lihat `SECURITY.md`.
