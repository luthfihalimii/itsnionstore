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
test('Tahap A–E dengan PostgreSQL', async (t) => {
  execFileSync('node_modules/.bin/prisma', ['migrate', 'deploy'])
  const app = await createApp(false)
  t.after(async () => {
    await app.close()
    await db.$executeRawUnsafe('DROP SCHEMA "' + schema + '" CASCADE')
    await db.$disconnect()
  })
  await app.listen(0, '127.0.0.1')
  const root = (await app.getUrl()) + '/api/v1/admin/'
  const cookies = {},
    headers = {
      origin: process.env.WEB_ORIGIN,
      'content-type': 'application/json',
    }
  async function api(
    path,
    body,
    status = 200,
    method = body ? 'POST' : 'GET',
    key,
  ) {
    const res = await fetch(root + path, {
      method,
      headers: {
        ...headers,
        ...(key ? { 'idempotency-key': key } : {}),
        cookie: Object.entries(cookies)
          .map(([k, v]) => k + '=' + v)
          .join('; '),
      },
      body: JSON.stringify(body),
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
    await api('auth/login', { email, password }, 201)
    await api('me', undefined, 401)
    await api('auth/mfa', { code: otp.generateSync({ secret }) }, 201)
    assert.equal((await api('me')).email, email)
  })
  await t.test('F02 P01 P09 sinkron berulang, atomik dan gagal', async () => {
    await worker.work('balance')
    const [a, b] = await Promise.all([
      api('catalog/sync', {}, 202),
      api('catalog/sync', {}, 202),
    ])
    assert.equal(a.id, b.id)
    await worker.work('catalog')
    assert.equal((await api('catalog/sync/' + a.id)).result.added, 7)
    await worker.tick()
    assert.equal((await api('catalog/sync/' + a.id)).result.added, 7)
    assert.equal(await db.audit.count({ where: { action: 'balance_OK' } }), 1)
    const original = provider.read
    provider.read = async () => [{}]
    await api('catalog/sync', {}, 202)
    await worker.work('catalog')
    provider.read = original
    const result = await api('skus')
    assert.equal(result.sync.state, 'FAILED')
    assert.equal(result.skus.length, 7)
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
  const guest = await require('./guest.cjs')(t, db, root, s, api)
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
    assert.equal(result.skus.length, 7)
    assert.equal(result.skus.find((item) => item.id === s.id).active, false)
    await assert.rejects(buy(), /SKU_UNAVAILABLE/)
  })
  await require('./categories.cjs')(t, db, api, guest)
  await t.test('F01 P10 sesi lama ditolak setelah logout', async () => {
    const old = cookies['__Host-admin']
    await api('auth/logout', {}, 201)
    cookies['__Host-admin'] = old
    await api('skus', undefined, 401)
  })
  if (process.env.BROWSER_TEST) {
    await db.sku.updateMany({
      where: { category: 'Games' },
      data: { productId: null, label: '' },
    })
    await t.test('F01–F34 browser', (ctx) =>
      require('./browser.cjs')(ctx, root),
    )
  }
})
