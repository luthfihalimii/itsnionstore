# Tahap G · ItsNionStore

27 Desember 2026 · [Pratinjau desktop](tahap-g-desktop.webp) dan [ponsel](tahap-g-mobile.webp) menggunakan contoh produk dan harga. Katalog sebenarnya mengikuti API dan status SKU. Ilustrasi bawaan bersifat generik.

## G.1 · Panel toko

Pratinjau simulasi [produk](g1-produk.png), [checkout](g1-checkout.png), [invoice](g1-invoice.png) dan [dashboard](g1-admin.png).

1. Cadangkan database tujuan, pastikan `DATABASE_URL` benar, lalu jalankan `bun run db` dari root. Migrasi `202612270001_store_content` menambahkan tabel konten tanpa mengubah produk atau pesanan. Mulai ulang API dan web.
2. Buka `/admin/konten`. Sebelum penyimpanan pertama, panel menampilkan [konten bawaan](../apps/web/app/composables/blog.ts) dan pengaturan bantuan dari lingkungan web. Ubah nama, deskripsi, logo, favicon, kontak HTTPS, jam layanan serta tautan Instagram, TikTok dan Facebook. Kosongkan nama logo atau favicon untuk kembali ke ikon bawaan.
3. Tambah, urutkan, sunting atau hapus banner dan artikel. Centang **Terbitkan** untuk menampilkannya dan tekan **Simpan konten**. Artikel berupa teks biasa dengan paragraf terpisah baris. Slug harus unik. Tautan banner ke blog harus merujuk pada artikel terbit. Contoh tujuan lain adalah `#produk`, `/kategori/Game` dan `/kategori/Paket%20data`. Periksa perubahan di tab toko yang dimuat ulang.
4. Panel menyimpan seluruh formulir sekaligus dengan batas 12 banner, 50 artikel dan 94 KB konten. Jika versi berubah, salin suntingan yang belum tersimpan sebelum memuat ulang. API publik hanya mengirim entri terbit. Beranda dan bantuan membaca API saat halaman dimuat sehingga perubahan tidak memerlukan build ulang.

Halaman produk, konfirmasi dan invoice menampilkan tahapan pembelian. Dashboard admin menggunakan sidebar di desktop dan navigasi ringkas di ponsel. Animasi mengikuti preferensi pengurangan gerak. Font Plus Jakarta Sans tersedia lokal dengan [lisensi OFL](../apps/web/public/fonts/OFL.txt).

Setelah blog, beranda menampilkan enam keunggulan toko dalam dua kolom di desktop dan satu kolom di ponsel. Footer halaman publik menyediakan navigasi katalog, blog, bantuan, pemulihan invoice dan kebijakan toko.

## Login admin

1. Buat [widget Turnstile](https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/) untuk hostname frontend. Gunakan widget terpisah untuk pengembangan dan izinkan localhost hanya pada widget pengembangan.
2. Isi `NUXT_PUBLIC_TURNSTILE_SITE_KEY` di `apps/web/.env`. Simpan `TURNSTILE_SECRET_KEY` hanya di `apps/api/.env` atau secret runtime API. Setel `WEB_ORIGIN` ke origin frontend yang tepat. Mulai ulang kedua aplikasi. Untuk Workers, setel nilai publik saat build dan pada runtime.
3. Buka `/admin/login`. Server memeriksa [Siteverify](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/), hostname dan aksi `admin_login` sebelum memeriksa sandi. TOTP tetap diperlukan. Jika konfigurasi hilang atau verifikasi gagal, login ditolak. Belum ada login pelanggan.
4. Pengujian otomatis menggunakan simulasi lokal. Kunci dummy publik Cloudflare tidak cocok untuk verifikasi ketat ini karena [respons uji](https://developers.cloudflare.com/turnstile/troubleshooting/testing/) tidak memuat aksi aplikasi.

## Gambar Cloudflare R2

1. Siapkan bucket khusus gambar publik dan [hubungkan domain aset](https://developers.cloudflare.com/r2/buckets/public-buckets/). Jangan simpan bukti pembayaran atau data pembeli di bucket ini.
2. Dengan autentikasi Wrangler yang memiliki akses tulis ke bucket tujuan, jalankan dari root proyek setelah memeriksa nama objek. [Skrip unggah](../scripts/upload-media.sh) menulis berkas WebP dari `apps/web/public/media` ke prefiks `media/` dan menimpa objek bernama sama.

   ```sh
   R2_BUCKET=nama-bucket-gambar sh scripts/upload-media.sh
   ```

3. Setel `NUXT_PUBLIC_R2_URL` ke origin HTTPS aset, misalnya `https://media.example.com`, tanpa akhiran `/media`. Gunakan nilai yang sama saat build dan runtime. Periksa pemuatan `/media/hero.webp` dari domain tersebut. Jika URL kosong atau berkas gagal dimuat, aplikasi menggunakan gambar lokal.
4. Untuk sampul khusus, unggah misalnya `media/arena.webp` dan isi kolom ikon produk dengan `arena.webp`. Gunakan huruf, angka, garis bawah atau tanda hubung dan ekstensi webp, jpg, jpeg, png atau avif. Maksimum 40 karakter termasuk ekstensi. Nama baru membantu menghindari gambar lama dari cache.

5. Untuk unggahan dari panel, setel `CLOUDFLARE_ACCOUNT_ID`, `R2_BUCKET` dan `CLOUDFLARE_R2_TOKEN` hanya di lingkungan API. Gunakan token API dengan izin tulis objek untuk bucket tujuan sesuai [Cloudflare Upload Object](https://developers.cloudflare.com/api/r2/objects/methods/put/). API mengirim gambar ke R2 tanpa mengekspos token di browser.
6. Unggah PNG, JPEG atau WebP maksimal 2 MB di panel konten atau editor produk. Editor produk mengikuti aturan SKU yang sudah ada. Gambar langsung ditulis sebagai objek publik dengan nama acak walaupun konten masih draf. Menyimpan formulir mengaitkan nama itu dengan konten. Menghapus entri tidak menghapus objek karena berkas dapat dipakai ulang.

## Verifikasi lokal

Build API, Nuxt Node dan Workers, lint, typecheck, serta 35 tes termasuk Chromium lulus. Pengujian mencakup penyimpanan CMS, versi bersamaan, draf, publikasi, unggahan R2 simulasi, token hilang, tidak valid, hostname dan aksi salah, Siteverify tidak tersedia, login dengan MFA, gambar cadangan, navigasi banner, artikel, pencarian serta checkout. Skrip unggah diuji dengan pengganti Wrangler untuk 10 gambar. Belum ada unggahan atau pengujian akun Cloudflare langsung. Build Workers masih memperingatkan bahwa kompatibilitas Node.js belum aktif.
