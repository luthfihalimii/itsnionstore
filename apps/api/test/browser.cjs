const { chromium } = require('playwright')
const { spawn, execFileSync } = require('node:child_process')
const { randomBytes } = require('node:crypto')
const { generateSync } = require('otplib')
const assert = require('node:assert/strict')
module.exports = async function browserTest(t, root, mail) {
  const email = 'browser@example.test',
    password = randomBytes(20).toString('hex')
  const secret = execFileSync(process.execPath, ['dist/admin.js'], {
    env: { ...process.env, ADMIN_EMAIL: email, ADMIN_PASSWORD: password },
  })
    .toString()
    .trim()
    .split(' ')
    .at(-1)
  const server = spawn(process.execPath, ['../web/.output/server/index.mjs'], {
    env: {
      PATH: process.env.PATH,
      HOST: '127.0.0.1',
      PORT: '3107',
      NUXT_PUBLIC_API: root,
      NUXT_PUBLIC_SITE_URL: process.env.WEB_ORIGIN,
      NUXT_PUBLIC_TURNSTILE_SITE_KEY: 'test-widget',
      NUXT_PUBLIC_R2_URL: 'https://media.example.test',
      NUXT_PUBLIC_SUPPORT_URL: 'https://support.example.test/',
      NUXT_PUBLIC_SUPPORT_HOURS: '08.00–16.00 WIB',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  t.after(() => server.kill())
  await new Promise((resolve, reject) => {
    server.stdout.once('data', resolve)
    server.once('exit', () => reject(Error('Nuxt gagal dimulai')))
  })
  const browser = await chromium.launch()
  t.after(() => browser.close())
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
  })
  const page = await context.newPage()
  await page.route('https://challenges.cloudflare.com/turnstile/**', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `window.turnstile = {
      render(el, opts) {
        if (opts.action !== 'admin_login' || opts.sitekey !== 'test-widget') throw Error()
        opts.callback('valid')
        return 'widget'
      }, remove() {}
    }`,
    }),
  )
  await page.route('https://media.example.test/**', (route) => route.abort())
  page.setDefaultTimeout(6000)
  page.on('pageerror', (e) => console.error(e.message))
  const click = (name) =>
    page.getByRole('button', { name, exact: true }).first().click()
  const fill = (label, value) =>
    page.getByLabel(label, { exact: true }).fill(value)
  const text = (value) =>
    page.getByText(value, { exact: true }).first().waitFor()
  async function widths() {
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 844 })
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
        'Overflow ' + width,
      )
    }
  }
  try {
    const admin = await page.goto(process.env.WEB_ORIGIN + '/admin/produk')
    assert.match(
      admin.headers()['content-security-policy'],
      /frame-ancestors 'none'/,
    )
    assert.match(admin.headers()['cache-control'], /no-store/)
    await fill('Email', email)
    await fill('Kata sandi', password)
    await click('Lanjut')
    await fill(
      'Kode 6 digit dari aplikasi autentikator',
      generateSync({ secret }),
    )
    await click('Verifikasi kode')
    await text('Produk dan nominal')
    await text('Deposit supplier · Simulasi')
    await click('Nonaktifkan Nusa Demo')
    await text('Nusa Demo dinonaktifkan untuk pesanan baru.')
    await click('Aktifkan Nusa Demo')
    await text('Nusa Demo aktif kembali.')
    await text('Supplier GAME170 · Simulasi')
    const nusa = page.getByRole('radio', { name: /Nusa Demo/ })
    await nusa.check()
    assert.ok(
      await page
        .getByRole('button', { name: 'Simpan pilihan supplier' })
        .isEnabled(),
    )
    await page.getByRole('radio', { name: /DigiFlazz/ }).check()
    const saveSupplier = page.getByRole('button', {
      name: 'Simpan pilihan supplier',
    })
    assert(await saveSupplier.isDisabled())
    await widths()
    const link = async (name) =>
      page.getByRole('link', { name, exact: true }).first().click()
    await link('Pantau supplier')
    await text('Kesehatan supplier')
    await text('Perbandingan GAME170')
    await text('Pemilihan supplier otomatis')
    await page.getByLabel('Prioritas layanan').selectOption('cost')
    await page.getByLabel('Izinkan satu failover').check()
    await text('Pratinjau belum disimpan')
    await click('Batalkan perubahan')
    await page.getByLabel('Prioritas layanan').selectOption('cost')
    await page.getByLabel('Izinkan satu failover').check()
    const overviewUrl = '**/admin/reports/supplier-overview'
    // Another admin saved exactly the same draft before the refresh.
    await page.route(
      overviewUrl,
      async (route) => {
        const response = await route.fetch()
        const json = await response.json()
        json.policy = {
          priority: 'cost',
          failover: true,
          version: json.policy.version + 1,
        }
        await route.fulfill({ response, json })
      },
      { times: 1 },
    )
    await click('Muat ulang')
    const policyConflict = page.getByText(
      'Pengaturan berubah. Batalkan perubahan lalu tinjau kembali.',
    )
    await policyConflict.waitFor()
    await click('Batalkan perubahan')
    await policyConflict.waitFor({ state: 'hidden' })
    await page.route(overviewUrl, () => {})
    await click('Muat ulang')
    await page
      .getByRole('alert')
      .filter({ hasText: 'Data usang' })
      .waitFor({ timeout: 15000 })
    await text('Rekomendasi ditunda sampai data diperbarui.')
    await page.unroute(overviewUrl)
    await click('Muat ulang')
    await page
      .getByText('Rekomendasi ditunda sampai data diperbarui.')
      .waitFor({ state: 'hidden' })
    await page.route(overviewUrl, (route) => route.abort())
    await click('Muat ulang')
    await page.getByRole('alert').filter({ hasText: 'Data usang' }).waitFor()
    await text('Kesehatan supplier')
    await text('Rekomendasi ditunda sampai data diperbarui.')
    await page.unroute(overviewUrl)
    await click('Muat ulang')
    await page
      .getByText('Rekomendasi ditunda sampai data diperbarui.')
      .waitFor({ state: 'hidden' })
    await widths()
    await page.route(
      '**/admin/skus',
      async (route) => {
        const response = await route.fetch()
        const json = await response.json()
        json.skus.find((s) => s.code === 'GAME170').routePriority = 'cost'
        await route.fulfill({ response, json })
      },
      { times: 1 },
    )
    await link('Kembali ke produk')
    await page
      .getByText(/Pesanan otomatis yang belum dikirim akan tertahan/)
      .waitFor()
    assert(await saveSupplier.isEnabled())
    await page.getByRole('link', { name: 'Susun produk' }).click()
    await fill('Nama produk', 'Tes Browser')
    await fill('Slug halaman', 'tes-browser')
    await fill('Ikon, inisial atau nama gambar R2 (.webp)', 'arena.webp')
    await fill('Petunjuk tujuan', 'Buka profil')
    await fill('Contoh ID pemain', '00123')
    await page
      .getByLabel('Tambah SKU')
      .selectOption({ label: 'GAME85 · Arena Demo 85 Koin' })
    await page.getByPlaceholder('Label nominal').fill('85 Koin')
    await widths()
    await click('Simpan dan atur harga')
    await text('Harga dan margin')
    await fill('Markup', '2500')
    await click('Simulasikan harga')
    await click('Simpan harga')
    await text('Harga tersimpan.')
    await page.getByText('Aturan otomatis · GAME85', { exact: true }).click()
    await fill('Kontribusi minimum (Rp)', '2101')
    await fill('Batas perubahan (Rp)', '1000')
    await fill('Pembulatan (Rp)', '500')
    await click('Simulasikan aturan')
    await text('Rp24.500 → Rp25.000')
    await widths()
    await fill('Ambang gagal (%)', '80')
    assert.equal(
      await page.getByRole('button', { name: 'Terapkan aturan' }).count(),
      0,
    )
    await click('Simulasikan aturan')
    await click('Terapkan aturan')
    await text('Harga dinamis · Rp25.000')
    await fill('Kontribusi minimum (Rp)', '0')
    await fill('Ambang gagal (%)', '0')
    await click('Simulasikan aturan')
    await text('Rp25.000 → Rp24.500')
    await click('Terapkan aturan')
    await text('Harga manual · Rp24.500')
    await page.getByRole('link', { name: 'Kembali ke produk' }).click()
    await page.getByRole('switch', { name: 'Aktif di toko GAME85' }).click()
    await text('✓ Bisa dibeli')
    await widths()
    if (process.env.UI_CAPTURE)
      await page.screenshot({ path: process.env.UI_CAPTURE })
    await page.getByRole('link', { name: 'Saldo' }).click()
    await text('Saldo efektif')
    await widths()
    if (process.env.UI_CAPTURE)
      await page.screenshot({
        animations: 'disabled',
        path: '/tmp/g1panel.png',
      })
    await text('Penjualan berhasil · 7 hari')
    await text('SKU tersedia')
    await text('Umur kasus terbuka terlama')
    const successCard = page
      .locator('.metrics div')
      .filter({ hasText: 'Sukses dari pengiriman hari ini' })
    await successCard
      .locator('small')
      .filter({ hasText: 'pengiriman' })
      .waitFor()
    const rate = await successCard.locator('dd').textContent()
    const supplierUrl = '**/admin/reports/suppliers?group=provider*'
    await page.route(supplierUrl, (route) => route.abort())
    await click('Perbarui tampilan')
    await successCard.getByText(/Data usang/).waitFor()
    assert.equal(await successCard.locator('dd').textContent(), rate)
    await page.unroute(supplierUrl)
    await widths()
    await link('Loyalitas')
    await text('Program member')
    await widths()
    await page.getByLabel('Aktifkan program').check()
    await fill('Cashback (bps)', '100')
    await fill('Batas tukar per invoice (Rp)', '200')
    await click('Simpan program')
    await text('Perubahan tersimpan.')
    await link('Pembayaran')
    await text('Simulasi biaya')
    await click('Bandingkan biaya')
    await text('DOKU dipilih')
    await page
      .getByRole('group', { name: 'Mayar' })
      .getByRole('checkbox')
      .check()
    await click('Bandingkan biaya')
    await text('Mayar dipilih')
    await widths()
    await page.route(
      '**/admin/gateways',
      async (route) => {
        const response = await route.fetch()
        const json = await response.json()
        json.available = false
        json.policy.mayarEnabled = true
        await route.fulfill({ response, json })
      },
      { times: 1 },
    )
    await click('Muat ulang')
    await text('Nonaktifkan Mayar sebelum menyimpan tarif.')
    const mayar = page
      .getByRole('group', { name: 'Mayar' })
      .getByRole('checkbox')
    await mayar.uncheck()
    assert.equal(await mayar.isDisabled(), true)
    await click('Simpan tarif')
    await text('Tarif disimpan untuk sesi pembayaran baru.')
    await link('Pengaturan toko')
    await text('Kategori etalase')
    await page.getByLabel('Flash sale publik').check()
    await fill('Kode promo', 'FLASH100')
    const option = page.locator('option').filter({ hasText: 'GAME85' }).first()
    await page
      .getByLabel('Produk dan nominal')
      .selectOption(await option.getAttribute('value'))
    await fill('Potongan (Rp)', '100')
    await fill('Kuota total', '3')
    await fill('Pagu promo (Rp, opsional)', '150')
    await fill('Mulai (WIB)', '2020-01-01T00:00')
    await fill('Berakhir (WIB)', '2099-01-01T00:00')
    await click('Buat promo')
    await text('Perubahan tersimpan.')
    await widths()
    await text('Pagu terpakai Rp0 dari Rp150 · Batas 1 per akun atau sesi tamu')
    await link('Laporan')
    await link('Analitik pelanggan')
    await text('Sesi tamu')
    await widths()
    await link('Kembali ke laporan')
    await link('Kebutuhan deposit')
    await page
      .getByText(/Saldo efektif ·/)
      .first()
      .waitFor()
    await widths()
    await link('Kembali ke laporan')
    await link('Arsip keuangan')
    const csvDownload = page.waitForEvent('download')
    await click('Unduh CSV')
    assert.match(
      (await csvDownload).suggestedFilename(),
      /^laporan-.*-r[0-9]+\.csv$/,
    )
    await widths()
    await link('Kembali ke laporan')
    await link('Analitik kampanye')
    await fill('Kode kampanye publik', 'uji-browser')
    await click('Daftarkan kampanye')
    await text('uji-browser')
    await widths()
    await link('Konten toko')
    await text('Identitas toko')
    await fill('Deskripsi singkat', 'Katalog uji G.1')
    await fill('Instagram', 'https://instagram.com/example')
    await click('Tambah banner')
    await click('Hapus banner')
    await click('Tambah artikel')
    const article = page.locator('details[open]').first()
    await article.getByLabel('Judul', { exact: true }).fill('Berita uji')
    await article.getByLabel('Slug artikel').fill('berita-uji')
    await article.getByLabel('Isi artikel').fill('Teks uji')
    await article.getByLabel('Produk terkait').selectOption('tes-browser')
    await article.getByText('Pratinjau artikel').click()
    await text('Teks uji')
    await article.getByText('Pratinjau artikel').click()
    await article.getByLabel('Arsipkan artikel').check()
    await article
      .locator('input[type=file]')
      .setInputFiles('../web/public/media/blog-1.webp')
    await article.locator('img').waitFor()
    assert.match(
      await article.getByLabel('Nama berkas gambar').inputValue(),
      /^[a-f0-9]{32}[.]webp$/,
    )
    const guide = page.locator('details').filter({
      has: page.locator('summary', {
        hasText: 'Cara top up game tanpa akun toko',
      }),
    })
    await guide.locator('summary').click()
    await guide.getByLabel('Produk terkait').selectOption('tes-browser')
    await guide.locator('summary').click()
    await page.locator('details summary').first().click()
    await page
      .locator('details')
      .first()
      .getByLabel('Deskripsi banner')
      .fill('Pilih produk uji.')
    const banner = page.locator('details').first()
    await banner.getByLabel('Teks alternatif gambar').fill('Promo dari toko')
    await banner.getByLabel('Kode kampanye (opsional)').fill('uji-browser')
    await banner.locator('.preview img[alt="Promo dari toko"]').waitFor()
    assert((await banner.locator('.preview').boundingBox()).width <= 390)
    await widths()
    await click('Simpan konten')
    await text('Perubahan tersimpan.')
    if (process.env.UI_CAPTURE)
      await page.screenshot({
        animations: 'disabled',
        path: '/tmp/g1cms.png',
        fullPage: true,
      })
    await page.route('**/sitemap-products', (route) => route.abort(), {
      times: 1,
    })
    await page.reload()
    await page.getByText('Daftar produk gagal dimuat.').waitFor()
    await guide.locator('summary').click()
    const related = guide.getByLabel('Produk terkait')
    assert.ok(await related.isDisabled())
    assert.equal(await related.inputValue(), 'tes-browser')
    assert.doesNotMatch(await related.innerText(), /nonaktif/)
    await fill('Deskripsi singkat', 'Suntingan belum disimpan')
    await click('Muat ulang produk')
    await related
      .locator('option:checked')
      .filter({ hasText: /^tes-browser$/ })
      .waitFor({ state: 'attached' })
    assert.ok(await related.isEnabled())
    assert.equal(
      await page.getByLabel('Deskripsi singkat').inputValue(),
      'Suntingan belum disimpan',
    )
    await page.route(
      '**/sitemap-products',
      (route) => route.fulfill({ json: [] }),
      { times: 1 },
    )
    await page.reload()
    await guide.locator('summary').click()
    await related
      .locator('option:checked')
      .filter({ hasText: 'tes-browser · nonaktif' })
      .waitFor({ state: 'attached' })
    await link('Pesanan')
    await text('Cari pesanan')
    await page.locator('select').nth(1).selectOption('FAILED')
    await click('Cari pesanan')
    await page.waitForURL(/delivery=FAILED/)
    await page.getByRole('link', { name: /^INV-/ }).first().click()
    await text('Kronologi tindakan')
    await widths()
    await click('Pulihkan akses')
    await text('Terbitkan kode')
    await widths()
    await fill('Alasan', 'Pembeli terverifikasi')
    await page.getByRole('checkbox').check()
    await fill('Kata sandi admin', password)
    await click('Terbitkan kode')
    const code = await page.locator('dialog strong').innerText()
    await click('Tutup')
    await link('Kembali ke pesanan')
    await text('Cari pesanan')
    assert.equal(await page.locator('select').nth(1).inputValue(), 'FAILED')
    await link('Kasus')
    await text('Tangani kasus')
    await click('Tangani kasus')
    await widths()
    await link('Laporan')
    await text('Penerimaan bruto')
    await widths()
    await link('Kinerja supplier')
    await page.locator('.record').first().waitFor()
    await page
      .getByText(/Pending terlama/)
      .first()
      .waitFor()
    await widths()
    const reportType = page.getByRole('combobox', { name: 'Laporan' })
    await reportType.selectOption('provider')
    await click('Tampilkan')
    await page.getByRole('heading', { name: 'Kinerja per supplier' }).waitFor()
    await reportType.selectOption('sku')
    await click('Tampilkan')
    await page
      .getByRole('link', { name: /^Rincian / })
      .first()
      .click()
    await page.locator('.notice a[href*="/admin/pesanan/"]').first().waitFor()
    await page
      .getByRole('rowheader', { name: 'Biaya aktual' })
      .first()
      .waitFor()
    await page
      .getByRole('rowheader', { name: 'Biaya estimasi' })
      .first()
      .waitFor()
    await widths()
    await link('Kembali ke laporan')
    await link('Rekonsiliasi')
    await text('Antrean pekerjaan')
    await page.getByText('Bandingkan laporan provider').click()
    await page.locator('#statement').fill('mayar,receipt,BROWSER001,25000')
    await click('Bandingkan')
    await page
      .getByText(/^Impor #\d+ · 0 cocok, 1 kasus baru, 0 duplikat\.$/)
      .waitFor()
    await text('Tanpa invoice')
    await widths()
    const summary = await page
      .getByText(/^Impor #\d+ · 0 cocok, 1 kasus baru, 0 duplikat\.$/)
      .innerText()
    await link(summary.split(' · ')[0])
    await text('Jejak tindakan')
    await text('STATEMENT_IMPORT')
    const correction = await require('../dist/db').db.audit.findFirstOrThrow({
      where: { action: 'CASE_CORRECTED' },
    })
    await page.goto(process.env.WEB_ORIGIN + '/admin/audit?target=' + correction.target)
    const corrected = page.locator('article').filter({ hasText: 'Koreksi hasil peninjauan' }).first()
    await corrected.getByRole('button', { name: 'Buka revisi sebelumnya' }).click()
    await corrected.getByText(/Keputusan: Aktivitas terkonfirmasi/).waitFor()
    await corrected.getByRole('button', { name: 'Buka revisi ini' }).click()
    await corrected.getByText(/Keputusan: Salah deteksi/).waitFor()
    assert.equal(await corrected.getByText(/Aktivitas terkonfirmasi/).count(), 0)
    await corrected.getByRole('button', { name: 'Tutup catatan' }).click()
    assert.equal(await corrected.getByText(/Salah deteksi/).count(), 0)
    const recovery = await require('../dist/db').db.audit.findFirstOrThrow({
      where: { action: 'RECOVERY_ISSUED' },
    })
    await page.goto(process.env.WEB_ORIGIN + '/admin/audit?target=' + recovery.target)
    const auditRow = page.locator('article').filter({ hasText: 'RECOVERY_ISSUED' }).first()
    const reason = auditRow.getByText('Bukti resmi diperiksa')
    const openNote = auditRow.getByRole('button', { name: 'Buka catatan' })
    const noteUrl = '**/admin/audit/*/note'
    const delayedNote = Promise.withResolvers()
    await page.route(noteUrl, async (route) => {
      await delayedNote.promise
      await route.fulfill({ json: { note: 'Balasan lama' } })
    }, { times: 1 })
    const [firstRequest] = await Promise.all([page.waitForRequest(noteUrl), openNote.click()])
    const cancelled = page.waitForEvent('requestfailed', req => req === firstRequest)
    await auditRow.getByRole('button', { name: 'Tutup catatan' }).click()
    delayedNote.resolve()
    await cancelled
    await openNote.click()
    await reason.waitFor()
    await page.route('**/api/v1/admin/audit*', route => route.abort(), { times: 1 })
    await link('Semua tindakan')
    await page.locator('.panel').getByText(/Hingga 200 tindakan terbaru · Semua objek/).waitFor()
    await page.getByRole('alert').filter({ hasText: 'Tidak dapat menghubungi server.' }).waitFor()
    assert.equal(await page.getByText('Bukti resmi diperiksa').count(), 0)
    assert.equal(await page.getByRole('button', { name: 'Buka catatan' }).count(), 0)
    await page.route('**/admin/auto-refund', (route) => route.abort())
    await link('Refund')
    await text('Muat ulang batas')
    await page.unroute('**/admin/auto-refund')
    await click('Muat ulang batas')
    await text('Refund otomatis · QRIS DOKU simulasi')
    await widths()
    await link('Status layanan')
    await text('Terbitkan pemberitahuan')
    await page.getByLabel('Kondisi').selectOption('down')
    await click('Terbitkan status')
    await text('Pemberitahuan diterbitkan.')
    await widths()
    await click('Keluar')
    await text('Masuk sebagai admin')
    await page.goBack()
    await text('Masuk sebagai admin')
    assert.equal(await page.getByText('Produk dan nominal').count(), 0)
    const { db } = require('../dist/db')
    const site = process.env.WEB_ORIGIN
    await page.goto(site + '/status')
    await text('Insiden dan pemeliharaan')
    await page
      .getByText(/^Gangguan · .*WIB/)
      .first()
      .waitFor()
    await widths()
    const live = await (await fetch(site + '/status-data')).json()
    assert.equal(live.stale, false)
    const { mock } = require('node:test')
    mock.timers.enable({
      apis: ['Date'],
      now: Date.parse(live.report.at) - 1000,
    })
    try {
      const older = await (await fetch(site + '/status-data')).json()
      assert.equal(older.stale, true)
      assert.deepEqual(older.report, live.report)
    } finally {
      mock.timers.reset()
    }
    const database = require('../dist/db')
    database.db = db.$extends({
      query: {
        serviceNotice: {
          async findMany() {
            throw Error('INTERNAL-TEST')
          },
        },
      },
    })
    try {
      const backup = await (await fetch(site + '/status-data')).json()
      assert.equal(backup.stale, true)
      assert.deepEqual(backup.report, live.report)
      // Another tab saved a newer report after this page mounted.
      const newer = {
        ...live.report,
        at: new Date(Date.parse(live.report.at) + 1).toISOString(),
      }
      await page.evaluate((report) => {
        localStorage.setItem('public-service-status-v1', JSON.stringify(report))
      }, newer)
      await click('Perbarui status')
      await text('Data terakhir tersimpan. Pembaruan belum tersedia.')
      assert.deepEqual(
        await page.evaluate(() =>
          JSON.parse(localStorage.getItem('public-service-status-v1')),
        ),
        newer,
      )
      assert(
        !(await page.locator('main').innerText()).includes('INTERNAL-TEST'),
      )
    } finally {
      database.db = db
    }
    const html = async (path) => {
      const response = await fetch(site + path)
      assert.equal(response.status, 200)
      return response.text()
    }
    const sitemap = await html('/sitemap.xml')
    assert(sitemap.includes('<loc>' + site + '/produk/tes-browser</loc>'))
    assert(!/admin|invoice|akun|checkout|[?]q=|utm_campaign/.test(sitemap))
    assert(
      (await html('/robots.txt')).includes('Sitemap: ' + site + '/sitemap.xml'),
    )
    // Two visitors share one Nuxt egress. Spoofed forwarding must not reset quota.
    const { limit } = require('../dist/modules/auth/auth')
    for (let i = 0; i < 120; i++) limit('public-read:Shop:127.0.0.2', 120)
    const render = (localAddress) => new Promise((resolve, reject) => {
      require('node:http').get(site + '/produk/tes-browser', {
        localAddress,
        headers: { 'x-forwarded-for': '192.0.2.199' },
      }, (response) => {
        response.resume()
        resolve(response.statusCode)
      }).on('error', reject)
    })
    assert.equal(await render('127.0.0.2'), 503)
    assert.equal(await render('127.0.0.3'), 200)
    const productHtml = (
      await html('/produk/tes-browser?utm_campaign=uji-browser&token=secret')
    ).split('</head>')
    assert(
      productHtml[0].includes(
        'rel="canonical" href="' + site + '/produk/tes-browser"',
      ),
    )
    assert(
      !productHtml[0].includes('noindex') && !productHtml[0].includes('secret'),
    )
    assert(
      productHtml[0].includes('Top up Tes Browser') &&
        productHtml[0].includes('Buka profil'),
    )
    assert(productHtml[1].split('<script')[0].includes('Buka profil'))
    assert((await html('/')).includes('href="/produk/tes-browser"'))
    assert.equal((await fetch(site + '/produk/tidak-ada')).status, 404)
    for (const path of ['/akun', '/admin/login', '/invoice/INV-TEST']) {
      const response = await fetch(site + path)
      assert.match(response.headers.get('x-robots-tag') || '', /noindex/)
    }
    const remote = page.waitForRequest(
      'https://media.example.test/media/arena.webp',
    )
    await page.goto(process.env.WEB_ORIGIN + '/')
    await remote
    await text('Katalog uji G.1')
    await text('Pilih produk uji.')
    const hero = page.locator('.hero')
    await hero
      .locator('img[alt="Promo dari toko"][src="/media/hero.webp"]')
      .waitFor()
    const visit = page.waitForResponse('**/campaign-visits')
    await hero.locator('.hero-action').click()
    assert((await (await visit).json()).accepted)
    await page.waitForFunction(() => !!sessionStorage.getItem('campaign-visit'))
    assert.equal(await page.getByText('Berita uji').count(), 0)
    assert.equal(
      await page.getByRole('link', { name: 'Instagram' }).getAttribute('href'),
      'https://instagram.com/example',
    )
    await page.locator('.tile img[src^="/media/"]').first().waitFor()
    await widths()
    if (process.env.UI_CAPTURE)
      await page.screenshot({ path: '/tmp/its-g-home.png', fullPage: true })
    await click('Mode terang')
    await page.locator('html[data-theme=light]').waitFor()
    await widths()
    if (process.env.UI_CAPTURE)
      await page.screenshot({ path: '/tmp/g2light.png', fullPage: true })
    await click('Mode gelap')
    await page.getByLabel('Tema toko').selectOption('system')
    await page.emulateMedia({ colorScheme: 'light' })
    await page.locator('html[data-theme=light]').waitFor()
    await page.reload()
    await page.locator('html[data-theme=light]').waitFor()
    assert.equal(await page.getByLabel('Tema toko').inputValue(), 'system')
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.locator('html[data-theme=dark]').waitFor()
    await page.waitForFunction(() => !!navigator.serviceWorker?.controller)
    assert.deepEqual(
      await page.evaluate(async () => {
        const manifest = await fetch(
          document.querySelector('link[rel=manifest]').href,
        ).then((r) => r.json())
        return Promise.all(
          manifest.icons.map(async (icon) => {
            const image = new Image()
            image.src = icon.src
            await image.decode()
            return image.naturalWidth
          }),
        )
      }),
      [192, 512],
    )
    const favorites = await browser.newPage()
    const firstPage = Promise.withResolvers()
    const slowCard = Promise.withResolvers()
    const bothStarted = Promise.withResolvers()
    try {
      await favorites.addInitScript(() => {
        Object.defineProperty(AbortSignal, 'any', { value: undefined })
        const previous = Array.from({ length: 12 }, (_, i) => 'fav-old-' + i)
        localStorage.setItem('favorite-products', JSON.stringify([...previous, 'fav-a', 'fav-b', 'fav-c', 'fav-d']))
      })
      const started = []
      let active = 0, peak = 0, attempts = 0
      await favorites.route('**/products/fav-*', async route => {
        const slug = route.request().url().split('/').pop()
        peak = Math.max(peak, ++active)
        started.push(slug)
        if (started.length === 2) bothStarted.resolve()
        if (slug.startsWith('fav-old-')) await firstPage.promise
        if (slug === 'fav-c') await slowCard.promise
        await new Promise(resolve => setTimeout(resolve, 60))
        active--
        if (slug === 'fav-d' && ++attempts <= 2)
          return route.fulfill({ status: 429, json: {} })
        await route.fulfill({ json: { slug, name: slug, category: 'Game', icon: '', minimum: '25000' } })
      })
      await favorites.goto(process.env.WEB_ORIGIN + '/favorit')
      await Promise.race([bothStarted.promise, favorites.waitForTimeout(4000)])
      assert.equal(started.length, 2)
      await favorites.getByRole('button', { name: 'Berikutnya', exact: true }).click()
      await favorites.waitForTimeout(150)
      assert.deepEqual([...started].sort(), ['fav-old-0', 'fav-old-1'])
      firstPage.resolve()
      await favorites.locator('a.tile[href="/produk/fav-a"]').waitFor({ timeout: 4000 })
      await favorites.locator('a[href="/produk/fav-d"]').waitFor({ timeout: 4000 })
      assert.equal(await favorites.locator('a.tile[href="/produk/fav-c"]').count(), 0)
      assert.equal(started.filter(slug => slug.startsWith('fav-old-')).length, 2)
      slowCard.resolve()
      const retry = favorites.getByRole('button', { name: 'Coba lagi', exact: true })
      await retry.waitFor({ timeout: 8000 })
      assert.equal(attempts, 2)
      assert.ok(peak <= 2)
      assert.equal(await favorites.getByText(/fav-d belum tersedia/).count(), 0)
      await favorites.locator('a[href="/produk/fav-d"]').waitFor()
      await retry.click()
      await favorites.locator('a.tile[href="/produk/fav-d"]').waitFor({ timeout: 8000 })
      assert.equal(await favorites.locator('a.tile[href^="/produk/fav-"]').count(), 4)
    } finally {
      firstPage.resolve()
      slowCard.resolve()
      await favorites.close()
    }
    await click('Favorit Tes Browser')
    await link('Favorit')
    await text('Hapus favorit')
    await link('Beranda')
    await click('Banner berikutnya')
    await page.getByRole('link', { name: 'Baca Panduan' }).waitFor()
    await click('Banner sebelumnya')
    await page.locator('#blog a').first().click()
    await text('Cara top up game tanpa akun toko')
    assert.equal(
      await page
        .getByRole('link', { name: 'Lihat produk terkait' })
        .getAttribute('href'),
      '/produk/tes-browser',
    )
    await page.getByText('Kembali ke blog', { exact: false }).click()
    await page.getByRole('searchbox').fill('TES BROWSER')
    await text('Mulai Rp24.500')
    await page.locator('.suggest a').first().waitFor()
    await page.keyboard.press('Escape')
    if (process.env.UI_CAPTURE)
      await page.screenshot({ path: '/tmp/its-home.png' })
    await widths()
    await page.getByRole('link', { name: 'Game', exact: true }).click()
    await page
      .locator('.tile-wrap')
      .getByRole('link', { name: /Tes Browser/ })
      .click()
    await fill('ID pemain', '001234567')
    let complete
    const delayed = new Promise((resolve) => {
      complete = resolve
    })
    await page.route(
      '**/api/v1/nickname',
      async (route) => {
        const result = await route.fetch()
        await delayed
        await route.fulfill({ response: result })
      },
      { times: 1 },
    )
    const sent = page.waitForRequest('**/api/v1/nickname')
    await click('Cek nickname')
    await sent
    await fill('ID pemain', '123456')
    const received = page.waitForResponse('**/api/v1/nickname')
    complete()
    await received
    await text('Cek nickname opsional. Pastikan tujuan benar.')
    await click('Cek nickname')
    await text('ID atau zona tidak ditemukan. Periksa kembali tujuan.')
    await fill('ID pemain', '503')
    await click('Cek nickname')
    await text('Layanan nickname sedang terganggu. Coba lagi.')
    await fill('ID pemain', '001234567')
    await click('Cek nickname')
    await text('Nion Demo')
    assert.ok(
      await page.getByRole('button', { name: 'Periksa pesanan' }).isDisabled(),
    )
    await page.getByRole('radio').check()
    if (process.env.UI_CAPTURE) {
      await page.setViewportSize({ width: 390, height: 844 })
      await page.screenshot({ path: '/tmp/its-shop.png' })
    }
    await widths()
    await click('Periksa pesanan')
    await text('001234567')
    await text('Nion Demo')
    await page.emulateMedia({ colorScheme: 'light' })
    await page.locator('html[data-theme=light]').waitFor()
    await widths()
    await page.emulateMedia({ colorScheme: 'dark' })
    await text('Buat invoice · Rp24.400')
    await click('Hapus promo')
    await fill('Kode promo', 'flash100')
    await click('Terapkan')
    await text('Buat invoice · Rp24.400')
    if (process.env.UI_CAPTURE)
      await page.screenshot({
        animations: 'disabled',
        path: '/tmp/g1checkout.png',
      })
    await page.getByText('Ubah tujuan atau nominal').click()
    assert.equal(await page.getByLabel('ID pemain').inputValue(), '001234567')
    assert.ok(await page.getByRole('radio').isChecked())
    await click('Periksa pesanan')
    await widths()
    await click('Hapus promo')
    const tab = await context.newPage()
    await tab.addInitScript(() => {
      Date.now = () => 4102444800000
    })
    await tab.goto(site + '/produk/tes-browser?flash=FLASH100')
    await tab.getByText(/^Flash sale ·/).waitFor({ timeout: 6000 })
    await db.promotion.update({
      where: { code: 'FLASH100' },
      data: { ends: new Date(Date.now() + 3200) },
    })
    await tab.reload()
    await tab.getByText(/^Flash sale ·/).waitFor({ timeout: 6000 })
    await fill('Kode promo', 'FLASH100')
    await click('Terapkan')
    await text('Buat invoice · Rp24.400')
    await text(
      'Promo berakhir. Periksa kembali harga normal sebelum membuat invoice.',
    )
    await tab
      .getByText(/^Flash sale ·/)
      .waitFor({ state: 'hidden', timeout: 6000 })
    await tab.close()
    await page.bringToFront()
    assert.equal(
      await page.getByRole('button', { name: /Buat invoice/ }).count(),
      0,
    )
    await click('Gunakan harga normal · Rp24.500')
    await db.sku.update({
      where: { code: 'GAME85' },
      data: { markup: 3000, version: { increment: 1 } },
    })
    await click('Buat invoice · Rp24.500')
    await text('Setujui Rp25.000')
    await page.setViewportSize({ width: 390, height: 760 })
    assert.equal(await db.reservation.count({ where: { releasedAt: null } }), 0)
    await page.route(
      '**/api/v1/orders',
      async (route) => {
        const response = await route.fetch()
        assert.equal(response.status(), 201)
        await route.abort()
      },
      { times: 1 },
    )
    await page
      .getByRole('button', { name: 'Setujui Rp25.000' })
      .evaluate((button) => {
        button.click()
        button.click()
      })
    await text(
      'Pesanan mungkin sudah dibuat. Periksa dulu sebelum mencoba lagi.',
    )
    await page.reload()
    await text('Belum dibayar')
    if (process.env.UI_CAPTURE)
      await page.screenshot({
        animations: 'disabled',
        path: '/tmp/g1invoice.png',
        fullPage: true,
      })
    await widths()
    const url = page.url()
    assert.match(url, /invoice\/INV-/)
    await page.emulateMedia({ colorScheme: 'light' })
    await page.locator('html[data-theme=light]').waitFor()
    await widths()
    await page.emulateMedia({ colorScheme: 'dark' })
    const download = page.waitForEvent('download')
    await link('Unduh invoice PDF')
    const file = await download
    assert.equal(file.suggestedFilename(), url.split('/').at(-1) + '.pdf')
    assert.equal(await file.failure(), null)
    await context.setOffline(true)
    await page.getByText('Anda sedang offline.', { exact: false }).waitFor()
    assert.equal(
      await page.getByRole('button', { name: /Lanjut ke DOKU/ }).count(),
      0,
    )
    await context.setOffline(false)
    await text('Lanjut ke DOKU · Rp25.000')
    assert.ok(!(await page.locator('body').innerText()).includes('001234567'))
    await page.reload()
    await text('Belum dibayar')
    await page.getByText('Kembali ke beranda').click()
    await text('Pesanan terakhir')
    await page.getByText('Buka invoice').click()
    await text('Belum dibayar')
    assert.equal(page.url(), url)
    const stranger = await browser.newPage()
    await stranger.goto(url)
    await stranger
      .getByText('Invoice tidak dapat dibuka')
      .waitFor({ timeout: 6000 })
    assert.equal(await db.reservation.count({ where: { releasedAt: null } }), 1)
    const second = await page.context().newPage()
    await second.goto(url)
    await second.getByText('Belum dibayar', { exact: true }).waitFor()
    await second.close()
    await page.bringToFront()
    await click('Lanjut ke DOKU · Rp25.000')
    await text('Simulasi pembayaran')
    await page.getByText('Kembali ke invoice').click()
    await click('Lanjutkan pembayaran · Rp25.000')
    await click('Simulasikan bayar Rp25.000')
    await text('Kami sedang memeriksa pembayaran. Jangan bayar ulang.')
    const { Worker } = require('../dist/jobs/worker')
    const worker = new Worker()
    // Scheduled checks for older invoices can be ahead of this payment.
    const runUntil = async (fulfillmentStatus) => {
      const invoice = new URL(page.url()).pathname.split('/').at(-1)
      const deadline = AbortSignal.timeout(15000)
      while (await worker.run()) {
        deadline.throwIfAborted()
        if (await db.order.count({ where: { invoice, fulfillmentStatus } }))
          return
      }
      const current = await db.order.findUniqueOrThrow({
        where: { invoice },
        select: { fulfillmentStatus: true },
      })
      assert.equal(current.fulfillmentStatus, fulfillmentStatus)
    }
    await runUntil('QUEUED')
    await click('Perbarui status')
    await text('Pembayaran diterima. Produk sedang dikirim.')
    await runUntil('SUCCESS')
    await click('Perbarui status')
    await text('Top-up berhasil.')
    await widths()
    assert.equal(await page.getByText('Salin referensi').count(), 1)
    assert.equal(await db.order.count({ where: { slug: 'tes-browser' } }), 1)
    const order = await db.order.findUniqueOrThrow({
      where: { invoice: url.split('/').at(-1) },
    })
    assert.equal(order.campaign, 'uji-browser')
    const visits = await db.campaignVisit.findMany({
      where: { code: 'uji-browser' },
    })
    assert.equal(visits.length, 1)
    assert(visits[0].skuId)
    for (const table of ['reservation', 'payment', 'receipt', 'delivery'])
      assert.equal(await db[table].count({ where: { orderId: order.id } }), 1)
    await db.sku.update({
      where: { code: 'GAME85' },
      data: { markup: 4000, version: { increment: 1 } },
    })
    await click('Beli lagi')
    await text('Buat invoice · Rp26.000')
    assert(!(await page.locator('body').innerText()).includes('001234567'))
    await page.goto(url)
    await page.route('**/orders/*/repeat', (route) => route.abort(), {
      times: 1,
    })
    await click('Beli lagi')
    await text('Harga terbaru belum bisa dimuat. Coba lagi.')
    await db.sku.update({
      where: { code: 'GAME85' },
      data: { active: false, version: { increment: 1 } },
    })
    assert(!(await html('/sitemap.xml')).includes('/produk/tes-browser'))
    await click('Beli lagi')
    await link('Pilih produk lain')
    await page.locator('#produk').waitFor()
    assert.equal(await db.order.count({ where: { slug: 'tes-browser' } }), 1)
    await link('Riwayat')
    await link(order.invoice)
    await link('Hubungi bantuan')
    await text('Hubungi bantuan resmi')
    await text(url.split('/').at(-1) + ' · Pembayaran belum tercatat')
    assert.equal(
      await page
        .getByRole('link', { name: 'Buka kontak resmi' })
        .getAttribute('href'),
      'https://support.example.test/',
    )
    await widths()
    await link('Pulihkan akses invoice')
    await text('Buka invoice saya')
    await fill('Kode sekali pakai', code)
    await click('Buka invoice saya')
    await text('Dana sudah dikembalikan.')
    assert(!page.url().includes(code))
    await widths()
    assert.equal(await db.reservation.count({ where: { releasedAt: null } }), 0)
    await page.setViewportSize({ width: 320, height: 660 })
    const beforeMount = await browser.newPage({ javaScriptEnabled: false })
    await beforeMount.route('https://media.example.test/**', (route) =>
      route.abort(),
    )
    await beforeMount.goto(process.env.WEB_ORIGIN + '/produk/pulsa')
    assert(
      await beforeMount.getByLabel('Nomor HP', { exact: true }).isDisabled(),
    )
    assert(await beforeMount.getByLabel('Operator').isDisabled())
    await beforeMount.close()
    const product = (slug) =>
      page.goto(process.env.WEB_ORIGIN + '/produk/' + slug)
    await product('dompet')
    await page.getByLabel('Penyedia e-wallet').selectOption('Dompet Demo')
    await fill('Nomor HP', '081200001234')
    await page.getByRole('radio').check()
    await text('Biaya layanan Rp2.500')
    await page.getByLabel('Penyedia e-wallet').selectOption('')
    assert.equal(await page.getByRole('radio').count(), 0)
    await page.getByLabel('Penyedia e-wallet').selectOption('Dompet Demo')
    assert.equal(await page.getByRole('radio').isChecked(), false)
    await page.getByRole('radio').check()
    await click('Periksa pesanan')
    await text('Biaya layanan sebelum diskon')
    await text('Dompet Demo')
    await text('Saldo Rp10.000')
    await page
      .getByRole('button', { name: 'Buat invoice · Rp12.500' })
      .waitFor()
    assert.equal(
      await page.getByText('Tambah pulsa atau paket data').count(),
      0,
    )
    await widths()
    await product('pulsa')
    await fill('Nomor HP', '+62 812-0000-0000')
    await text('Saran operator · Seluler A')
    assert.equal(await page.getByLabel('Operator').inputValue(), 'Seluler A')
    await fill('Nomor HP', '081200000000')
    await text('Saran operator · Seluler A')
    await page.keyboard.press('Tab')
    await page.keyboard.press('Space')
    assert(await page.getByRole('radio').isChecked())
    await fill('Nomor HP', '089900000000')
    await text('Pilih operator secara manual.')
    assert.equal(await page.getByLabel('Operator').inputValue(), '')
    assert.equal(await page.getByRole('radio').count(), 0)
    await page.getByLabel('Operator').selectOption('Seluler A')
    assert(!(await page.getByRole('radio').isChecked()))
    await page.getByRole('radio').check()
    assert(
      await page.getByRole('button', { name: 'Periksa pesanan' }).isDisabled(),
    )
    await fill('Nomor HP', '089900000001')
    assert.equal(await page.getByLabel('Operator').inputValue(), '')
    assert.equal(await page.getByRole('radio').count(), 0)
    await fill('Nomor HP', '081200000000')
    await page.getByRole('radio').check()
    await page.getByLabel('Operator').selectOption('Seluler B')
    assert(!(await page.getByRole('radio').isChecked()))
    assert.equal(
      await page.getByLabel('Nomor HP', { exact: true }).inputValue(),
      '081200000000',
    )
    await page.getByRole('radio').check()
    assert(
      await page.getByRole('button', { name: 'Periksa pesanan' }).isDisabled(),
    )
    await fill('Nomor HP', '081300000000')
    await click('Periksa pesanan')
    await text('081300000000')
    await text('Seluler B')
    await text('Pulsa Rp10.000')
    await text('Rp12.500')
    const beforeOffline = await db.order.count()
    const createInvoice = page.getByRole('button', {
      name: 'Buat invoice · Rp12.500',
    })
    await context.setOffline(true)
    await page.getByText('Anda sedang offline.', { exact: false }).waitFor()
    assert(await createInvoice.isDisabled())
    const refreshPrice = page.waitForResponse('**/products/pulsa')
    await context.setOffline(false)
    assert((await refreshPrice).ok())
    await createInvoice.waitFor()
    assert(await createInvoice.isEnabled())
    assert.equal(await db.order.count(), beforeOffline)
    await page.goBack()
    await text('1. Masukkan tujuan')
    await product('paket')
    await page.getByLabel('Operator').selectOption('Seluler A')
    await text('5 GB · 7 hari · Reguler')
    await text('5 GB · 30 hari · Reguler')
    await fill('Nomor HP', '081200000000')
    await page.getByRole('radio').first().check()
    await click('Periksa pesanan')
    await text('081200000000')
    await text('Bonus: 1 GB malam · Syarat: Hanya area uji')
    await page.setViewportSize({ width: 640, height: 800 })
    await page.evaluate(() => (document.body.style.zoom = '200%'))
    assert(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          [...document.querySelectorAll('dd')].every(
            (n) => n.scrollWidth <= n.clientWidth + 1,
          ),
      ),
    )
    await page.evaluate(() => (document.body.style.zoom = ''))
    await widths()
    process.env.CHECKOUT_PAUSED = 'true'
    try {
      await click('Buat invoice · Rp12.500')
      await text('Pembelian baru sedang dihentikan sementara.')
      await page.goto(process.env.WEB_ORIGIN + '/')
      await text('Pembelian baru dihentikan sementara.')
      await text('Pesanan terakhir')
    } finally {
      process.env.CHECKOUT_PAUSED = 'false'
    }
    for (const [slug, label, terms] of [
      ['steam-demo', /USD 1/, /Amerika Serikat.*dompet USD/],
      ['play-demo', /IDR 10.000/, /Indonesia.*saldo IDR/],
      ['film-demo', /Perpanjangan/, /akun aktif.*Tambah 30 hari/],
    ]) {
      await product(slug)
      await page.getByRole('radio', { name: label }).check()
      assert.equal(await page.locator('input[type="password"]').count(), 0)
      if (slug === 'film-demo') {
        await page.getByRole('radio', { name: /Uji coba.*akun baru/ }).waitFor()
        await widths()
      }
      await click('Periksa pesanan')
      await text('Ketentuan penukaran')
      await page.getByText(terms).waitFor()
    }
    await product('air-demo')
    const area = page.getByRole('combobox', { name: 'Daerah', exact: true })
    const provider = page.getByRole('combobox', {
      name: 'Penyedia',
      exact: true,
    })
    await area.selectOption('Kota Utara')
    await provider.selectOption({ label: 'Air Utara Demo' })
    await fill('Nomor pelanggan', '1234567899')
    await click('Cek tagihan')
    await text('Denda')
    await widths()
    await area.selectOption('Kota Selatan')
    assert.equal(await page.getByText('Denda').count(), 0)
    assert(await page.getByLabel('Nomor pelanggan').isDisabled())
    await provider.selectOption({ label: 'Air Selatan Demo' })
    await fill('Nomor pelanggan', '1234567899')
    await click('Cek tagihan')
    await click('Periksa pesanan')
    await text('Kota Selatan · Air Selatan Demo')
    await text('••••7899')
    await click('Buat invoice · Rp12.500')
    await click('Lanjut ke DOKU · Rp12.500')
    await click('Simulasikan bayar Rp12.500')
    await text('Kami sedang memeriksa pembayaran. Jangan bayar ulang.')
    await runUntil('SUCCESS')
    await click('Perbarui status')
    await text('Tagihan lunas.')
    await text('Bukti pelunasan')
    await widths()
    const checkWaterBill = async (number) => {
      await product('air-demo')
      await area.selectOption('Kota Selatan')
      await provider.selectOption({ label: 'Air Selatan Demo' })
      await fill('Nomor pelanggan', number)
      await click('Cek tagihan')
      await click('Periksa pesanan')
    }
    await checkWaterBill('1234569005')
    await click('Buat invoice · Rp12.500')
    await click('Lanjut ke DOKU · Rp12.500')
    await text(
      'Tagihan berubah. Jangan bayar. Cek ulang setelah invoice kedaluwarsa.',
    )
    const { Expiry } = require('../dist/modules/orders/expire')
    await new Expiry().release()
    await checkWaterBill('1234569005')
    await text('Buat invoice · Rp13.500')
    await context.setOffline(true)
    await page.getByText('Anda sedang offline.', { exact: false }).waitFor()
    const recheck = page.waitForResponse('**/bills/inquiry')
    await context.setOffline(false)
    const result = await recheck
    assert(result.ok())
    assert.equal(
      (await result.json()).proof,
      result.request().postDataJSON().billProof,
    )
    await click('Buat invoice · Rp13.500')
    await click('Lanjut ke DOKU · Rp13.500')
    await click('Simulasikan bayar Rp13.500')
    await text('Kami sedang memeriksa pembayaran. Jangan bayar ulang.')
    await runUntil('SUCCESS')
    await click('Perbarui status')
    await text('Tagihan lunas.')
    await product('voucher-demo')
    await page.getByRole('radio').check()
    assert.equal(await page.getByLabel('ID pemain').count(), 0)
    await page.getByText(/Indonesia · PC .*30 hari/).waitFor()
    await click('Periksa pesanan')
    await text('Ketentuan penukaran')
    assert.equal(
      await page
        .getByRole('button', { name: 'Tambah pulsa atau paket data' })
        .count(),
      0,
    )
    await click('Buat invoice · Rp12.500')
    await click('Lanjut ke DOKU · Rp12.500')
    await click('Simulasikan bayar Rp12.500')
    await text('Kami sedang memeriksa pembayaran. Jangan bayar ulang.')
    await runUntil('SUCCESS')
    await click('Perbarui status')
    await text('Voucher siap dibuka.')
    const codePattern = /^DEMO-[0-9A-F]{12}$/
    assert.equal(await page.getByText(codePattern).count(), 0)
    await click('Lihat kode voucher')
    await page.getByText(codePattern).waitFor()
    await page.evaluate(() => {
      navigator.clipboard.writeText = async (value) => {
        window.copiedCorrectly =
          value === document.querySelector('.digits').textContent
      }
    })
    await widths()
    await click('Salin kode')
    await text('Kode voucher disalin.')
    assert(await page.evaluate(() => window.copiedCorrectly))
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
    await text('Lihat kode voucher')
    assert.equal(await page.getByText(codePattern).count(), 0)
    await product('pln')
    await page.getByRole('radio').check()
    await fill('Nomor meter', '00123456789')
    await click('Periksa pesanan')
    await text('00123456789')
    await click('Buat invoice · Rp22.500')
    await click('Lanjut ke DOKU · Rp22.500')
    await click('Simulasikan bayar Rp22.500')
    await text('Kami sedang memeriksa pembayaran. Jangan bayar ulang.')
    await runUntil('SUCCESS')
    await click('Perbarui status')
    await text('Lihat token')
    await page.evaluate(() => {
      navigator.clipboard.writeText = async (text) => {
        window.copiedCorrectly = text === '01234567890123456789'
      }
    })
    await click('Lihat token')
    await text('0123 4567 8901 2345 6789')
    await widths()
    await click('Salin token')
    await text('Token disalin.')
    assert(await page.evaluate(() => window.copiedCorrectly))
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
    await text('Lihat token')
    assert(!(await page.locator('body').innerText()).includes('0123 4567'))
    await link('Hubungi bantuan')
    await text('Isi pesan')
    assert(
      !(await page.locator('body').innerText()).includes(
        '01234567890123456789',
      ),
    )
    await page.goto(url)
    await link('Daftar setelah pembelian')
    await fill('Email pelanggan', 'browser-buyer@example.test')
    await click('Kirim kode verifikasi')
    await text('Verifikasi email')
    await fill('Kode email', mail.at(-1).content.match(/[a-f0-9]{32}/)[0])
    await fill('Kata sandi baru', password)
    await click('Aktifkan akun')
    await fill('Kata sandi pelanggan', password)
    await click('Masuk')
    await text('browser-buyer@example.test')
    await click('Aktifkan notifikasi email')
    await text('Matikan notifikasi email')
    await click('Matikan notifikasi email')
    await text('Aktifkan notifikasi email')
    await widths()
    await link('Riwayat')
    await text('Belum ada pesanan di akun ini.')
    await link('Akun')
    await link('Manfaat member dan undangan')
    await text('Saldo diskon')
    await text('Kode Anda')
    await widths()
    const retryQuote = 'Coba lagi memuat manfaat akun'
    const conflict = 'Tagihan sedang diproses. Jangan bayar ulang.'
    const unavailable = 'Layanan sibuk. Coba lagi nanti.'
    const failQuote = (status, message) =>
      page.route(
        '**/customer/loyalty/quote',
        (route) => route.fulfill({ status, json: { message } }),
        { times: 1 },
      )
    await failQuote(409, conflict)
    await checkWaterBill('1234569100')
    await text(conflict)
    assert(await createInvoice.isDisabled())
    await failQuote(422, unavailable)
    await click(retryQuote)
    await text(unavailable)
    assert(await createInvoice.isDisabled())
    await click(retryQuote)
    await page.getByRole('heading', { name: /^Manfaat / }).waitFor()
    assert.equal(await page.getByText(unavailable).count(), 0)
    assert(await createInvoice.isEnabled())
    await link('Riwayat')
    await click('Pesanan tamu')
    await link(order.invoice)
    await page.getByLabel('Simpan hanya invoice ini ke akun saya').check()
    await click('Klaim invoice')
    await text('Tersimpan di akun Anda.')
    await link('Riwayat')
    await page.getByRole('combobox', { name: 'Status' }).selectOption('SUCCESS')
    await widths()
    await click('Beli lagi')
    await page.getByRole('link', { name: 'Pilih produk lain' }).waitFor()
    await link('Beranda')
    await click('Favorit Pulsa')
    await page
      .getByRole('button', { name: 'Favorit Pulsa', exact: true })
      .and(page.locator('[aria-pressed=true]'))
      .waitFor()
    await link('Favorit')
    await text('Tersimpan di akun Anda.')
    await page.locator('a[href="/produk/pulsa"]').waitFor()
    const pulsa = { code: { in: ['PULSA-A', 'PULSA-B'] } }
    await db.sku.updateMany({ where: pulsa, data: { active: false } })
    try {
      await page.reload()
      await text('pulsa belum tersedia.')
      assert.equal(await page.locator('a[href="/produk/pulsa"]').count(), 0)
    } finally {
      await db.sku.updateMany({ where: pulsa, data: { active: true } })
    }
    await click('Hapus favorit')
    await text(
      'Pilih ikon hati pada produk di katalog untuk menyimpannya di sini.',
    )
    await product('pulsa')
    await fill('Nomor HP', '081200000000')
    await fill('Alias tujuan', 'Rumah')
    await click('Simpan tujuan')
    await text('Tujuan tersimpan.')
    await page.reload()
    await page.getByLabel('Pilih tujuan tersimpan').selectOption({ index: 1 })
    await click('Gunakan tujuan')
    await page.waitForFunction(
      () =>
        document.querySelector('[aria-label="Nomor HP"]')?.value ===
        '081200000000',
    )
    await link('Akun')
    await click('Keluar dari akun')
    await text('Masuk ke akun')
    await page.goto(url)
    await text('Invoice tidak dapat dibuka')
    await link('Akun')
    await click('Lupa kata sandi')
    await fill('Email pelanggan', 'browser-buyer@example.test')
    const recipient = require('../dist/modules/auth/security').hash('browser-buyer@example.test')
    await require('../dist/db').db.codeRequest.updateMany({
      where: { recipient },
      data: { sent: new Date(0) },
    })
    await click('Kirim kode pemulihan')
    await text('Atur ulang kata sandi')
    await fill('Kode email', mail.at(-1).content.match(/[a-f0-9]{32}/)[0])
    await fill('Kata sandi baru', password + '2')
    await click('Simpan kata sandi')
    await text('Kata sandi diubah. Silakan masuk kembali.')
    await fill('Email pelanggan', 'browser-buyer@example.test')
    await fill('Kata sandi pelanggan', password + '2')
    await click('Masuk')
    await text('browser-buyer@example.test')
    await product('pulsa')
    await fill('Nomor HP', '081200000000')
    await page.getByRole('radio').check()
    await context.clearCookies({ name: '__Host-customer' })
    await click('Periksa pesanan')
    await text('Sesi akun berakhir. Periksa harga tamu sebelum melanjutkan.')
    await click('Gunakan harga normal · Rp12.500')
    await page
      .getByRole('button', { name: 'Buat invoice · Rp12.500' })
      .waitFor()
    await link('Akun')
    await fill('Email pelanggan', 'browser-buyer@example.test')
    await fill('Kata sandi pelanggan', password + '2')
    await click('Masuk')
    await text('browser-buyer@example.test')
    const affiliates = await db.campaign.findMany({ where: { approved: true } })
    for (const partner of affiliates) {
      const visit = page.waitForResponse('**/campaign-visits')
      await product('pulsa?utm_campaign=' + partner.code)
      assert((await (await visit).json()).accepted)
      await page.waitForFunction(
        (code) =>
          JSON.parse(sessionStorage.getItem('campaign-visit'))?.code === code,
        partner.code,
      )
    }
    await fill('Nomor HP', '081200000000')
    await page.getByRole('radio').check()
    await click('Periksa pesanan')
    await page.getByText(/cashback Rp125 sebagai kredit diskon/).waitFor()
    await click('Pakai Harga member · hemat Rp100')
    await text('Rp12.400')
    await widths()
    await context.clearCookies({ name: '__Host-customer' })
    await click('Buat invoice · Rp12.400')
    await text('Sesi akun berakhir. Periksa harga tamu sebelum melanjutkan.')
    await click('Gunakan harga normal · Rp12.500')
    await page
      .getByRole('button', { name: 'Buat invoice · Rp12.500' })
      .waitFor()
    const options = page.waitForResponse('**/products/bundle/options')
    await click('Tambah pulsa atau paket data')
    assert((await (await options).json()).length > 1)
    const extra = page.getByLabel('Produk tambahan')
    await extra.selectOption({ index: 1 })
    await fill('Nomor HP tambahan', '081200001234')
    await text('Subtotal utama')
    await widths()
    await db.sku.update({
      where: { code: 'PULSA-A' },
      data: { markup: 3000, version: { increment: 1 } },
    })
    await click('Buat invoice · Rp25.000')
    await click('Gunakan harga normal · Rp13.000')
    assert.equal(await extra.count(), 0)
    await click('Tambah pulsa atau paket data')
    await extra.selectOption({ index: 1 })
    await fill('Nomor HP tambahan', '081200001234')
    await click('Buat invoice · Rp25.500')
    await text('Rincian bundel')
    await widths()
    assert(!(await page.locator('body').innerText()).includes('081200001234'))
    await context.setOffline(true)
    await page.goto(url)
    await text('Anda sedang offline')
    assert(!(await page.locator('body').innerText()).includes(order.invoice))
    assert.deepEqual(
      await page.evaluate(async () => {
        const cache = await caches.open('itsnion-offline-v1')
        return (await cache.keys()).map(
          (request) => new URL(request.url).pathname,
        )
      }),
      ['/offline.html'],
    )
    await context.setOffline(false)
    await link('Coba lagi')
    await text('Invoice tidak dapat dibuka')
  } catch (e) {
    console.error('Halaman uji', await page.locator('h1').allTextContents())
    throw e
  }
}
