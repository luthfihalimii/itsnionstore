const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { parseEnv } = require('node:util')

const config = {
  ...parseEnv(readFileSync('.env.example', 'utf8')),
  APP_ENV: 'production',
  NODE_ENV: 'production',
  LIVE_TRANSACTIONS: 'true',
  DATABASE_URL: 'postgresql://store_api@localhost/live_test',
  SUPPLIER: 'digiflazz',
  DIGIFLAZZ_TESTING: 'false',
  DIGIFLAZZ_USERNAME: randomUUID(),
  DIGIFLAZZ_KEY: randomUUID(),
  DIGIFLAZZ_WEBHOOK_SECRET: randomUUID(),
  DOKU_CLIENT_ID: randomUUID(),
  DOKU_SECRET: randomUUID(),
  MAYAR_ENABLED: 'true',
  MAYAR_SANDBOX: 'false',
  MAYAR_MERCHANT_ID: randomUUID(),
  MAYAR_CHECKOUT_HOST: 'shop.myr.id',
  MAYAR_API_KEY: randomUUID(),
  MAYAR_WEBHOOK_TOKEN: randomUUID(),
  WEB_ORIGIN: 'https://shop.example.test',
  TRUSTED_PROXY_IP: '192.0.2.1',
  TURNSTILE_SECRET_KEY: randomUUID(),
  UNPAID_CAP_RP: '100000',
  MFA_KEY: randomBytes(32).toString('hex'),
  DESTINATION_KEY: randomBytes(32).toString('hex'),
  PROVIDER_DATA_KEY: randomBytes(32).toString('hex'),
}
Object.assign(process.env, config)
const { validateEnvironment } = require('../dist/environment')
const { seal, key } = require('../dist/modules/auth/security')
const { adapterFor } = require('../dist/modules/fulfillment/adapters')
const doku = require('../dist/modules/payments/doku')
const mayar = require('../dist/modules/payments/mayar')
const order = {
  invoice: 'INV-TEST',
  supplierCode: 'SKU1',
  category: 'Game',
  destination: seal(
    JSON.stringify({ target: '000000' }),
    key('DESTINATION_KEY'),
  ),
  total: 24500n,
  maxCost: 22000n,
  expiresAt: new Date(Date.now() + 600000),
}

test('PR-06/07 produksi memerlukan persetujuan eksplisit dan akun terpisah', () => {
  const source = validateEnvironment().source
  assert.match(source, /^live:/)
  for (const [name, value] of Object.entries({
    APP_ENV: 'staging',
    NODE_ENV: 'development',
    LIVE_TRANSACTIONS: 'false',
    DIGIFLAZZ_TESTING: 'true',
    DOKU_SANDBOX: 'true',
    MAYAR_SANDBOX: 'true',
    SUPPLIER: 'fixture',
    TURNSTILE_SECRET_KEY: '',
    UNPAID_CAP_RP: '0',
    MAYAR_CHECKOUT_HOST: 'shop.myr.io',
    WEB_ORIGIN: 'http://localhost:3000',
    DIGIFLAZZ_WEBHOOK_SECRET: ' ',
    DOKU_SECRET: '',
    DELIVERY_PAUSED: '',
  })) {
    process.env[name] = value
    try {
      assert.throws(validateEnvironment, undefined, name)
    } finally {
      process.env[name] = config[name]
    }
  }
  for (const name of [
    'DIGIFLAZZ_USERNAME',
    'DOKU_CLIENT_ID',
    'MAYAR_MERCHANT_ID',
  ]) {
    process.env[name] = randomUUID()
    try {
      assert.notEqual(validateEnvironment().source, source)
    } finally {
      process.env[name] = config[name]
    }
  }
  assert.equal(adapterFor('nusademo'), null)
})

test('PR-06 pemeriksaan DigiFlazz mengulang referensi dan batas biaya yang sama', async (t) => {
  const ref = randomUUID(),
    calls = []
  t.mock.method(global, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.digiflazz.com/v1/transaction')
    calls.push(JSON.parse(options.body))
    return Response.json({ data: { status: 'Pending' } })
  })
  const adapter = adapterFor('digiflazz')
  await adapter.send(order, ref)
  await adapter.check(order, ref)
  assert.deepEqual(calls[0], calls[1])
  assert.equal(calls[0].testing, false)
  assert.equal(calls[0].ref_id, ref)
  assert.equal(calls[0].max_price, 22000)
  await assert.rejects(adapter.send({ ...order, maxCost: 0n }, ref))
  await assert.rejects(adapter.send({ ...order, category: 'E-wallet' }, ref))
  assert.equal(calls.length, 2)
})

test('PR-07 checkout DOKU live memeriksa tanda tangan dan domain', async (t) => {
  const id = randomUUID(),
    url = 'https://jokul.doku.com/checkout-link-v2/test'
  let invalid = false
  t.mock.method(global, 'fetch', async (target, options) => {
    const path = options.body
      ? '/checkout/v1/payment'
      : '/orders/v1/status/INV-TEST'
    assert.equal(target, 'https://api.doku.com' + path)
    const date = doku.timestamp()
    const body = JSON.stringify({
      response: {
        order: {
          invoice_number: order.invoice,
          amount: 24500,
          currency: 'IDR',
        },
        payment: { url, expired_date: '20300101000000' },
      },
    })
    return new Response(body, {
      headers: {
        'client-id': config.DOKU_CLIENT_ID,
        'request-id': id,
        'response-timestamp': date,
        signature: invalid
          ? 'bad'
          : doku.signature(
              id,
              date,
              path,
              options.body ? Buffer.from(body) : undefined,
              true,
            ),
      },
    })
  })
  assert.equal((await doku.createSession(order, id)).url, url)
  await doku.check(order, id)
  invalid = true
  await assert.rejects(doku.createSession(order, id), /terverifikasi/)
  for (const host of ['sandbox.doku.com', 'jokul.doku.com.invalid'])
    assert.throws(() =>
      doku.safeUrl(url.replace('jokul.doku.com', host), order.invoice),
    )
})

test('PR-07 Mayar live hanya menerima transaksi merchant yang sesuai', async (t) => {
  const id = randomUUID(),
    transactionId = randomUUID()
  let merchant = config.MAYAR_MERCHANT_ID
  t.mock.method(global, 'fetch', async (url, options) => {
    assert.equal(
      options.headers.Authorization,
      'Bearer ' + config.MAYAR_API_KEY,
    )
    assert.equal(
      url,
      'https://api.mayar.id/hl/v2/' +
        (options.body ? 'payments/create' : 'transactions/' + transactionId),
    )
    return Response.json({
      statusCode: 200,
      data: options.body
        ? { id, transactionId, link: 'https://shop.myr.id/pl/test' }
        : {
            id: transactionId,
            user: { id: merchant },
            paymentLink: { id },
            paymentMethod: 'QRIS',
            updatedAt: Date.now(),
            amount: 24500,
            status: 'paid',
          },
    })
  })
  assert.equal((await mayar.createSession(order, randomUUID())).linkId, id)
  assert.equal(
    (await mayar.check(order, id, transactionId)).transaction.status,
    'SUCCESS',
  )
  merchant = randomUUID()
  await assert.rejects(mayar.check(order, id, transactionId), /tidak cocok/)
})

test('PR-06 tahan seluruh pengiriman sebelum menulis atau mengirim jika snapshot tidak valid', async (t) => {
  const database = require('../dist/db')
  const original = database.db
  t.after(() => {
    database.db = original
  })
  const { deliver } = require('../dist/modules/fulfillment/delivery')
  const reviews = []
  const snapshot = {
    ...order,
    id: randomUUID(),
    supplier: 'digiflazz',
    lines: [],
    paymentStatus: 'PAID',
    fulfillmentStatus: 'QUEUED',
    reservation: { releasedAt: null },
    cases: [],
    maxCost: 0n,
  }
  const tx = {
    $queryRaw: async () => [],
    order: { findUniqueOrThrow: async () => snapshot, update: async () => {} },
    receipt: { findFirst: async () => ({ id: randomUUID() }) },
    audit: { create: async () => {} },
    review: {
      createMany: async ({ data }) => {
        reviews.push(...data)
        return { count: 1 }
      },
    },
  }
  const fetch = t.mock.method(global, 'fetch', async () => assert.fail())
  database.db = { $transaction: async (fn) => fn(tx) }
  await deliver(snapshot.id)
  snapshot.maxCost = 22000n
  snapshot.lines = [
    { ref: randomUUID(), maxCost: 12000n },
    { ref: ' ', maxCost: 10000n },
  ]
  await deliver(snapshot.id)
  assert.equal(fetch.mock.callCount(), 0)
  assert.equal(reviews.length, 2)
  assert.ok(
    reviews.every((r) => r.blocks && r.reason === 'DELIVERY_INVALID_LIMIT'),
  )
})
