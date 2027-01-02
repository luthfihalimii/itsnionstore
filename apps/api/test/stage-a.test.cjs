const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomBytes, randomUUID } = require('node:crypto')
const { execFileSync } = require('node:child_process')
const otp = require('otplib')
const url = new URL(process.env.DATABASE_URL)
assert.ok(
  ['localhost', '127.0.0.1'].includes(url.hostname) &&
    process.env.NODE_ENV !== 'production',
)
const schema = 'test_' + randomBytes(10).toString('hex')
url.searchParams.set('schema', schema)
Object.assign(process.env, {
  DATABASE_URL: url.href,
  WEB_ORIGIN: 'http://127.0.0.1:3107',
  SUPPLIER: 'fixture',
  FIXTURE_GAME170_REJECT: '',
  FIXTURE_GAME85_COST: '',
  FIXTURE_GAME85_FAILURE: 'false',
  DOKU_SANDBOX: 'false',
  MAYAR_ENABLED: 'false',
  DOKU_CLIENT_ID: randomUUID(),
  DOKU_SECRET: randomUUID(),
  TRUSTED_PROXY_IP: '127.0.0.1',
  WORKER_VISITOR_KEY: randomBytes(32).toString('hex'),
  NICKNAME_GAMES: 'tes-browser:demo:optional',
  GGAPI_KEY: randomUUID(),
  CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
  R2_BUCKET: 'test-media',
  CLOUDFLARE_R2_TOKEN: randomUUID(),
  TURNSTILE_SECRET_KEY: randomUUID(),
  PROVIDER_DATA_KEY: randomBytes(32).toString('hex'),
  MFA_KEY: randomBytes(32).toString('hex'),
  DESTINATION_KEY: randomBytes(32).toString('hex'),
  GUEST_MINUTES: '60',
  RESERVATION_MINUTES: '15',
  OPEN_PER_GUEST: '3',
  OPEN_PER_DESTINATION: '2',
  MAX_TOTAL: '500000',
  CHECKOUT_PAUSED: 'false',
  DELIVERY_PAUSED: 'false',
  MIN_MARGIN: '1500',
  CHANNEL_FEE: '500',
  SESSION_MINUTES: '10',
  CHALLENGE_MINUTES: '3',
  BALANCE_BUFFER: '0',
  BALANCE_WARNING: '30000',
})
const { db } = require('../dist/db')
const { createApp } = require('../dist/main')
const { checkOrderSettings } = require('../dist/modules/orders/orders')
const { Scheduler } = require('../dist/modules/catalog/sync')
const { reserve } = require('../dist/modules/orders/reserve')
const { price } = require('../dist/modules/catalog/rules')
const provider = require('../dist/modules/catalog/provider')
test('F04 P03 persen dalam basis poin dibulatkan ke atas', () => {
  assert.equal(
    price({ cost: 10001n, mode: 'PERCENT', markup: 100n }).total,
    10102n,
  )
})
test('Tahap F menolak origin tidak aman dan batas rupiah yang kehilangan presisi', async () => {
  const { WEB_ORIGIN, MAX_TOTAL } = process.env
  try {
    for (const origin of [
      'http://shop.example.test',
      'https://shop.example.test/path',
    ]) {
      process.env.WEB_ORIGIN = origin
      await assert.rejects(createApp(false), /WEB_ORIGIN/)
    }
    process.env.MAX_TOTAL = '9007199254740993'
    assert.throws(checkOrderSettings, /konfigurasi pesanan/)
  } finally {
    Object.assign(process.env, { WEB_ORIGIN, MAX_TOTAL })
  }
})
test('Tahap A–E dengan PostgreSQL', async (t) => {
  let r2Online = true
  const request = global.fetch
  const mail = []
  Object.assign(process.env, {
    MAILKETING_API_TOKEN: randomUUID(),
    MAILKETING_FROM_EMAIL: 'test@example.test',
    MAILKETING_FROM_NAME: 'Store',
    CUSTOMER_SESSION_MINUTES: '60',
    CUSTOMER_CODE_MINUTES: '15',
    GOOGLE_CLIENT_ID: 'test',
    GOOGLE_CLIENT_SECRET: randomUUID(),
  })
  t.mock.method(global, 'fetch', async (url, options) => {
    if (String(url).startsWith('https://use.ggapi.co.id/')) {
      assert.equal(options.headers['x-ggapi-co-id'], process.env.GGAPI_KEY)
      const query = new URL(url).searchParams
      assert.equal(query.get('game'), 'demo')
      assert.equal(query.get('zone_id'), '123')
      return Response.json(
        query.get('user_id') === '001234567'
          ? { found: true, nickname: 'Nion' }
          : { found: true },
      )
    }
    if (String(url) === 'https://oauth2.googleapis.com/token') {
      assert.ok(options.body.get('code_verifier'))
      return Response.json({ access_token: options.body.get('code') })
    }
    if (String(url) === 'https://openidconnect.googleapis.com/v1/userinfo') {
      const sub = options.headers.Authorization.split(' ')[1]
      return Response.json({
        sub,
        email_verified: true,
        email: sub === 'new' ? 'new@gmail.com' : 'buyer@example.test',
      })
    }
    if (String(url) === 'https://api.mailketing.co.id/api/v2/send') {
      assert.equal(
        options.headers['X-Api-Token'],
        process.env.MAILKETING_API_TOKEN,
      )
      mail.push(JSON.parse(options.body))
      if (mail.hold) {
        mail.hold.started.resolve()
        await mail.hold.release.promise
      }
      if (mail.reject || mail.at(-1).recipient === 'reject@example.test')
        return Response.json({ success: false })
      return Response.json({ success: true })
    }
    if (String(url).startsWith('https://api.cloudflare.com/')) {
      assert.match(
        url,
        /\/r2\/buckets\/test-media\/objects\/media\/[a-f0-9]{32}\.webp$/,
      )
      assert.equal(options.method, 'PUT')
      assert.equal(
        options.headers.Authorization,
        'Bearer ' + process.env.CLOUDFLARE_R2_TOKEN,
      )
      assert.equal(options.headers['Content-Type'], 'image/webp')
      return Response.json({ success: r2Online })
    }
    if (url !== 'https://challenges.cloudflare.com/turnstile/v0/siteverify')
      return request(url, options)
    assert.equal(options.body.get('secret'), process.env.TURNSTILE_SECRET_KEY)
    const token = options.body.get('response')
    if (token === 'offline') throw Error('offline')
    return Response.json({
      success: token !== 'invalid',
      action: token === 'wrong-action' ? 'other' : 'admin_login',
      hostname: token === 'wrong-host' ? 'other.test' : '127.0.0.1',
    })
  })
  execFileSync('node_modules/.bin/prisma', ['migrate', 'deploy'])
  const app = await createApp(false)
  t.after(async () => {
    await app.close()
    await db.$executeRawUnsafe('DROP SCHEMA "' + schema + '" CASCADE')
    await db.$disconnect()
  })
  await t.test(
    'DOKU Sandbox menolak skema simulasi lokal dan rahasia kosong',
    async () => {
      const secret = process.env.DOKU_SECRET
      try {
        process.env.DOKU_SANDBOX = 'true'
        process.env.DOKU_SECRET = ''
        assert.throws(
          require('../dist/modules/payments/doku').configure,
          /DOKU_SECRET/,
        )
        process.env.DOKU_SECRET = secret
        await assert.rejects(createApp(false), /database terpisah/)
      } finally {
        process.env.DOKU_SECRET = secret
        process.env.DOKU_SANDBOX = 'false'
      }
    },
  )
  const trusts = app.getHttpAdapter().getInstance().get('trust proxy fn')
  assert.ok(trusts('127.0.0.1'))
  assert.ok(!trusts('192.0.2.1'))
  await app.listen(0, '127.0.0.1')
  await t.test(
    'Kesiapan API mengikuti koneksi database tanpa membuka detail',
    async (t) => {
      const url = (await app.getUrl()) + '/api/v1/health'
      const ready = await fetch(url)
      assert.equal(ready.status, 200)
      assert.deepEqual(await ready.json(), { ok: true })
      const query = db.$queryRaw
      t.after(() => {
        db.$queryRaw = query
      })
      db.$queryRaw = async () => {
        throw Error('private-db-detail')
      }
      const down = await fetch(url)
      assert.equal(down.status, 503)
      assert.doesNotMatch(await down.text(), /private-db-detail/)
    },
  )
  const root = (await app.getUrl()) + '/api/v1/admin/'
  const cookies = {},
    headers = {
      'content-type': 'application/json',
    }
  async function api(
    path,
    body,
    status = 200,
    method = body ? 'POST' : 'GET',
    key,
  ) {
    const requestHeaders = { ...headers, origin: process.env.WEB_ORIGIN }
    if (body instanceof FormData) delete requestHeaders['content-type']
    const res = await fetch(root + path, {
      method,
      headers: {
        ...requestHeaders,
        ...(key ? { 'idempotency-key': key } : {}),
        cookie: Object.entries(cookies)
          .map(([k, v]) => k + '=' + v)
          .join('; '),
      },
      body: body instanceof FormData ? body : JSON.stringify(body),
    })
    for (const cookie of res.headers.getSetCookie()) {
      const [name, value] = cookie.split(';')[0].split('=')
      cookies[name] = value
    }
    const value = await res.json()
    assert.equal(
      res.status,
      status,
      path + ' ' + JSON.stringify(value).slice(0, 200),
    )
    return value
  }
  const password = randomBytes(16).toString('hex')
  const worker = new Scheduler()
  await t.test('F01 P10 login, CSRF, MFA dan sesi', async () => {
    await api('gateways', undefined, 401)
    await api('skus', undefined, 401)
    await api('auth/login', {}, 403)
    headers['x-csrf-token'] = (await api('auth/csrf')).token
    const email = 'admin@example.test'
    const secret = execFileSync(process.execPath, ['dist/admin.js'], {
      env: { ...process.env, ADMIN_EMAIL: email, ADMIN_PASSWORD: password },
    })
      .toString()
      .trim()
      .split(' ')
      .at(-1)
    await api('auth/login', { email, password }, 400)
    for (const turnstileToken of [
      'invalid',
      'wrong-host',
      'wrong-action',
      'offline',
    ])
      await api(
        'auth/login',
        { email, password, turnstileToken },
        turnstileToken === 'offline' ? 503 : 403,
      )
    assert.equal(await db.session.count(), 0)
    await api('auth/login', { email, password, turnstileToken: 'valid' }, 201)
    await api('me', undefined, 401)
    await api('content', undefined, 401)
    await api('content/media', {}, 401)
    await api('loyalty', undefined, 401)
    await api('loyalty/policy', {}, 401)
    for (const path of ['customers', 'deposit', 'editions', 'editions/1'])
      await api('reports/' + path, undefined, 401)
    await api('reports/campaigns', undefined, 401)
    await api('reports/suppliers', undefined, 401)
    await api('service-status', {}, 401)
    await api('auto-refund', {}, 401)
    await api('auto-refund/' + randomUUID() + '/check', {}, 401)
    await api('reports/supplier-overview', undefined, 401)
    await api(
      'catalog/routing',
      { version: 1, priority: 'cost', failover: true },
      401,
    )
    await api('skus/' + randomUUID() + '/automation', {}, 401)
    await api('reports/contribution', undefined, 401)
    await api('reconciliation/queue', undefined, 401)
    await api(
      'catalog/supplier',
      { provider: 'nusademo', enableOther: false, version: 1 },
      401,
    )
    await api('catalog/demo-credit', { version: 1 }, 401)
    await api(
      'catalog/availability',
      { provider: 'nusademo', version: 1, enabled: false },
      401,
      'PATCH',
    )
    await api('reconciliation/import', { rows: 'doku,fee,TEST,500' }, 401)
    await api('store/campaigns', { code: 'promo-uji' }, 401)
    await api('audit/1/note', {}, 401)
    await api('audit/1/note?snapshot=previous', {}, 401)
    await api('auth/mfa', { code: otp.generateSync({ secret }) }, 201)
    assert.equal((await api('me')).email, email)
  })
  await require('./analytics.cjs').alerts(t, db)
  await t.test('G.1 konten, versi, draf dan unggah R2', async () => {
    const article = {
      slug: 'contoh',
      title: 'Judul',
      body: 'Rahasia',
      file: 'blog-1.webp',
      tag: 'Tips',
      published: false,
    }
    const slide = {
      file: 'hero.webp',
      title: 'Promo',
      text: 'Coba',
      accent: '',
      to: '/blog/contoh',
      action: 'Baca',
      published: false,
    }
    const data = {
      name: 'Tes',
      tagline: '',
      supportHours: '',
      supportUrl: '',
      instagram: '',
      facebook: '',
      tiktok: '',
      logo: '',
      favicon: '',
      articles: [article],
      slides: [slide],
    }
    const save = (changes, status) =>
      api(
        'content',
        { version: 0, data: { ...data, ...changes } },
        status,
        'PATCH',
      )
    await save({ logo: '../x.png' }, 400)
    await save({ instagram: 'javascript:alert(1)' }, 400)
    await save({ slides: [{ ...slide, to: '//invalid.test' }] }, 400)
    await save({ slides: [{ ...slide, campaign: 'belum-ada' }] }, 400)
    await save({ slides: [{ ...slide, alt: 'a'.repeat(141) }] }, 400)
    await save({ slides: [{ ...slide, published: true }] }, 400)
    await save({ articles: [{ ...article, productSlug: '../admin' }] }, 400)
    await save({ articles: [article, article] }, 400)
    await save({}, 200)
    await save({}, 409)
    assert.equal((await api('content')).data.articles[0].body, 'Rahasia')
    const publicData = (await api('../content')).data
    assert.deepEqual(publicData.articles, [])
    assert.deepEqual(publicData.slides, [])
    await api(
      'content',
      {
        version: 1,
        data: {
          ...data,
          articles: [{ ...article, published: true, productSlug: 'tutup' }],
          slides: [
            { ...slide, published: true, alt: 'Panduan toko' },
            { ...slide, published: true, to: '/produk/tutup' },
            {
              ...slide,
              published: true,
              to: '#produk',
              ends: '2020-01-01T00:00',
            },
          ],
        },
      },
      200,
      'PATCH',
    )
    const published = (await api('../content')).data
    assert.equal(published.articles[0].slug, article.slug)
    assert.equal(published.articles[0].productSlug, undefined)
    assert.equal(published.slides[0].to, slide.to)
    assert.equal(published.slides.length, 1)
    assert.equal(published.slides[0].alt, 'Panduan toko')
    await api(
      'content',
      {
        version: 2,
        data: {
          ...data,
          articles: [
            { ...article, published: true, starts: '2099-01-01T00:00' },
          ],
          slides: [{ ...slide, published: true }],
        },
      },
      200,
      'PATCH',
    )
    const scheduled = (await api('../content')).data
    assert.deepEqual(scheduled.articles, [])
    assert.deepEqual(scheduled.slides, [])
    await api(
      'content',
      {
        version: 3,
        data: {
          ...data,
          articles: [{ ...article, archived: true, published: true }],
          slides: [{ ...slide, published: true }],
        },
      },
      200,
      'PATCH',
    )
    const archived = (await api('../content')).data
    assert.deepEqual(archived.articles, [])
    assert.deepEqual(archived.slides, [])
    assert.equal((await api('content')).data.articles[0].body, 'Rahasia')
    const upload = (bytes, status) => {
      const body = new FormData()
      body.append(
        'file',
        new Blob([bytes], { type: 'image/webp' }),
        'test.webp',
      )
      return api('content/media', body, status)
    }
    await upload('<svg></svg>', 400)
    await upload(Buffer.alloc(2097153), 413)
    const image = require('node:fs').readFileSync(
      '../web/public/media/blog-1.webp',
    )
    r2Online = false
    try {
      await upload(image, 503)
    } finally {
      r2Online = true
    }
    const result = await upload(image, 201)
    assert.match(result.file, /^[a-f0-9]{32}\.webp$/)
    await db.storeContent.update({
      where: { id: 1 },
      data: { data: require('@prisma/client').Prisma.DbNull },
    })
  })
  await t.test('F02 P01 P09 sinkron berulang, atomik dan gagal', async () => {
    await worker.work('balance')
    const [a, b] = await Promise.all([
      api('catalog/sync', {}, 202),
      api('catalog/sync', {}, 202),
    ])
    assert.equal(a.id, b.id)
    await worker.work('catalog')
    assert.equal((await api('catalog/sync/' + a.id)).result.added, 21)
    await worker.tick()
    assert.equal((await api('catalog/sync/' + a.id)).result.added, 21)
    assert.equal(await db.audit.count({ where: { action: 'balance_OK' } }), 1)
    const original = provider.read
    provider.read = async () => [{}]
    await api('catalog/sync', {}, 202)
    await worker.work('catalog')
    provider.read = original
    const result = await api('skus')
    assert.equal(result.sync.state, 'FAILED')
    assert.equal(result.skus.length, 21)
    assert.ok(result.skus.every((s) => !s.active))
  })
  const skus = (await api('skus')).skus,
    s = skus.find((item) => item.code === 'GAME85'),
    path = 'skus/' + s.id
  const patch = (body, status = 200) => api(path, body, status, 'PATCH')
  await t.test(
    'F03 P02 P09 dua nominal, aturan wajib, pemetaan unik',
    async () => {
      await patch({ version: 1, active: true }, 409)
      const product = {
        name: 'Arena',
        slug: 'arena',
        category: 'Game',
        icon: 'A',
        aliases: ['game'],
        sort: 1,
        guide: 'Lihat profil',
        example: '00123',
        zone: '123',
        mapping: 'ID_ZONE',
        choices: skus
          .filter((s) => s.category === 'Games')
          .map((item) => ({
            id: item.id,
            version: item.version,
            label: item.name,
          })),
      }
      await api('products', { ...product, mapping: '' }, 400)
      const saved = await api('products', product, 201)
      assert.equal((await api('products/' + saved.id)).skus.length, 2)
      await api('products', { ...product, slug: 'lain' }, 409)
    },
  )
  await t.test('F04 P03 P09 biaya, margin dan versi', async () => {
    const input = { version: 2, mode: 'RP', markup: '2500' }
    const preview = await api(path + '/preview', input)
    assert.equal(preview.total, '24500')
    assert.equal(preview.contribution, '2000')
    assert.equal(preview.maxCost, '22500')
    await patch(input)
    await patch(input, 409)
    process.env.MIN_MARGIN = '2100'
    await patch({ version: 3, active: true }, 409)
    process.env.MIN_MARGIN = '1500'
    await patch({ version: 3, active: true })
  })
  const guest = await require('./guest.cjs')(t, db, root, s, api, password)
  await t.test('F89 publikasi, privasi dan pemeliharaan', (ctx) =>
    require('./batch6.cjs').status(api, guest.call, ctx),
  )
  await require('./operations.cjs')(t, db, api, password, guest)
  const buy = () =>
    db.$transaction((tx) => reserve(tx, randomUUID(), s.id, 4, 24500n))
  await t.test(
    'F05 P09 dua permintaan memperebutkan saldo terakhir',
    async () => {
      const results = await Promise.allSettled([buy(), buy()])
      assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
      assert.match(
        results.find((r) => r.status === 'rejected').reason.message,
        /SKU_UNAVAILABLE/,
      )
      const b = await api('balance')
      assert.equal(b.effective, '17500')
      assert.ok(b.low)
      await db.reservation.updateMany({ data: { releasedAt: new Date() } })
    },
  )
  await t.test(
    'F05 P09 saldo usang atau gagal diverifikasi menahan penjualan',
    async () => {
      await db.account.update({
        where: { id: 1 },
        data: { observed: new Date(0) },
      })
      await assert.rejects(buy(), /SKU_UNAVAILABLE/)
      await db.account.update({
        where: { id: 1 },
        data: { observed: new Date(), verified: false },
      })
      await assert.rejects(buy(), /SKU_UNAVAILABLE/)
      await db.account.update({ where: { id: 1 }, data: { verified: true } })
    },
  )
  await t.test('F06 P01 P09 snapshot usang, SKU mati tetap mati', async () => {
    await db.account.update({
      where: { id: 1 },
      data: { catalogAt: new Date(0) },
    })
    await assert.rejects(buy(), /SKU_UNAVAILABLE/)
    await patch({ version: 4, active: false })
    await api('catalog/sync', {}, 202)
    await worker.work('catalog')
    const result = await api('skus')
    assert.equal(result.skus.length, 21)
    assert.equal(result.skus.find((item) => item.id === s.id).active, false)
    await assert.rejects(buy(), /SKU_UNAVAILABLE/)
  })
  await require('./categories.cjs')(t, db, api, guest)
  await require('./customers.cjs')(t, db, guest, mail, api)
  await t.test('F01 P10 sesi lama ditolak setelah logout', async () => {
    const old = cookies['__Host-admin']
    await api('auth/logout', {}, 201)
    cookies['__Host-admin'] = old
    await api('skus', undefined, 401)
  })
  await require('./bundles.cjs')(t, db, api, guest.call, password)
  await require('./bills.cjs')(t, db, api, guest.call, password, mail)
  await require('./analytics.cjs')(t, db, api)
  await require('./automation.cjs')(t, db, api, worker)
  await require('./insights.cjs')(t, db, api, password)
  await t.test('SA-03 identitas Worker terverifikasi hanya untuk kuota baca', async () => {
    const { limit } = require('../dist/modules/auth/auth')
    const { createHmac } = require('node:crypto')
    const sign = (ip, time = Date.now(), path = 'service-status') => {
      const data = [time, ip, randomUUID()].join('/')
      return data + '/' + createHmac('sha256', process.env.WORKER_VISITOR_KEY)
        .update(data + '/GET/api/v1/' + path).digest('base64')
    }
    const read = async (header) => {
      const response = await fetch(root.replace(/admin\/$/, 'service-status'), {
        headers: { 'x-forwarded-for': '192.0.2.201', 'x-store-visitor': header },
      })
      await response.text()
      return response.status
    }
    for (const ip of ['192.0.2.201', '192.0.2.202'])
      for (let i = 0; i < 120; i++) limit('public-read:PublicStatus:' + ip, 120)
    assert.equal(await read(sign('192.0.2.202')), 429)
    const visitor = sign('2001:db8::1')
    assert.equal(await read(visitor), 200)
    assert.equal(await read(visitor), 429)
    assert.equal(await read(sign('192.0.2.203', Date.now(), 'products')), 429)
    assert.equal(await read(sign('192.0.2.202').replace('.202/', '.203/')), 429)
    assert.equal(await read(sign('192.0.2.203', Date.now() - 60000)), 429)
  })
  await t.test('SA-03 satu IP tidak menghabiskan semua slot baca', async () => {
    const ip = '192.0.2.191'
    const read = (status) => guest.call('products', status, undefined, undefined, false, {}, ip)
    const { limit } = require('../dist/modules/auth/auth')
    for (let i = 0; i < 116; i++) limit('public-read:Shop:' + ip, 120)
    const gate = Promise.withResolvers()
    const transaction = db.$transaction
    let blocked = 0
    db.$transaction = async (...args) => {
      if (++blocked <= 3) await gate.promise
      return transaction.apply(db, args)
    }
    const pending = Promise.all([read(200), read(200), read(200)])
    try {
      for (let i = 0; blocked < 3 && i < 100; i++)
        await new Promise(resolve => setTimeout(resolve, 20))
      assert.equal(blocked, 3)
      await read(429)
      await guest.call('service-status', 200, undefined, undefined, false, {}, '192.0.2.190')
    } finally {
      db.$transaction = transaction
      gate.resolve()
      await pending
    }
    await read(200)
    await read(429)
  })
  await t.test('SA-03 kuota aktif tetap berlaku saat pembersihan banyak IP', (t) => {
    const { limit } = require('../dist/modules/auth/auth')
    let now = Date.now()
    t.mock.method(Date, 'now', () => now)
    limit('recent', 2)
    for (let i = 0; i < 1100; i++) limit('old:' + i, 1)
    now += 30000
    limit('recent', 2)
    now += 30000
    for (let i = 0; i < 1100; i++) limit('old:' + i, 1)
    limit('recent', 2)
    assert.throws(() => limit('recent', 2), e => e.status === 429)
  })
  await t.test('SA-03 batas baca terpisah per IP', async () => {
    const read = (ip, status) =>
      guest.call('service-status', status, undefined, undefined, false, {}, ip)
    for (let i = 0; i < 120; i++) await read('192.0.2.192', 200)
    await read('192.0.2.192', 429)
    await guest.call('products', 200, undefined, undefined, false, {}, '192.0.2.192')
    await read('192.0.2.193', 200)
  })
  await t.test('SA-04 retensi menjaga invoice dan laporan WIB', async () => {
    const { Expiry } = require('../dist/modules/orders/expire')
    const expired = new Date('2020-05-01T17:01:00Z')
    const empty = await db.guest.create({
      data: { hash: randomUUID(), expires: expired },
    })
    const order = await db.order.findFirstOrThrow({
      where: { paymentStatus: 'EXPIRED' },
    })
    await db.order.update({
      where: { id: order.id },
      data: { updatedAt: expired },
    })
    const attempt = randomUUID()
    await db.paymentAttempt.create({
      data: {
        guestId: order.guestId,
        orderId: order.id,
        attempt,
        createdAt: expired,
      },
    })
    const review = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "Guest" WHERE id=${empty.id} FOR UPDATE`
      const row = await tx.review.create({
        data: { identity: randomUUID(), orderId: order.id, reason: 'MANUAL', blocks: false, opened: new Date() },
      })
      await new Expiry().cleanup()
      assert.equal(await db.guest.count({ where: { id: empty.id } }), 1)
      assert.equal(await db.paymentAttempt.count({ where: { attempt } }), 1)
      return row
    })
    await new Expiry().cleanup()
    assert.equal(await db.paymentAttempt.count({ where: { attempt } }), 1)
    await db.review.update({ where: { id: review.id }, data: { resolved: new Date() } })
    const code = 'retensi'
    await db.campaign.create({ data: { code } })
    await db.campaignVisit.create({
      data: { id: randomUUID(), code, skuId: s.id, createdAt: expired },
    })
    const report = () => api('reports/campaigns?from=2020-05-02')
    const before = await report()
    assert.equal(before.find((r) => r.code === code).selected, 1)
    await new Expiry().cleanup()
    assert.deepEqual(await report(), before)
    assert.equal(await db.campaignVisit.count({ where: { code } }), 0)
    assert.equal(await db.paymentAttempt.count({ where: { attempt } }), 0)
    assert.equal(await db.guest.count({ where: { id: empty.id } }), 0)
    assert.equal(await db.guest.count({ where: { id: order.guestId } }), 1)
  })
  await api('auth/logout', {}, 201)
  if (process.env.BROWSER_TEST) {
    await db.sku.updateMany({
      where: { category: 'Games' },
      data: { productId: null, label: '' },
    })
    await t.test('Browser MVP dan akun pelanggan Phase 2', (ctx) =>
      require('./browser.cjs')(ctx, root, mail),
    )
  }
})
