const { test } = require('node:test')
const assert = require('node:assert/strict')
const {
  randomUUID,
  randomBytes,
  createHash,
  createHmac,
} = require('node:crypto')
const { seal, key } = require('../dist/modules/auth/security')
const doku = require('../dist/modules/payments/doku')
const digi = require('../dist/modules/fulfillment/digiflazz')
Object.assign(process.env, {
  SUPPLIER: 'digiflazz',
  DOKU_SANDBOX: 'false',
  WEB_ORIGIN: 'https://shop.example.test',
  DOKU_SECRET: randomUUID(),
  DOKU_CLIENT_ID: randomUUID(),
  DIGIFLAZZ_USERNAME: randomUUID(),
  DIGIFLAZZ_KEY: randomUUID(),
  MFA_KEY: randomBytes(32).toString('hex'),
  PROVIDER_DATA_KEY: randomBytes(32).toString('hex'),
  DESTINATION_KEY: randomBytes(32).toString('hex'),
})
const order = {
  invoice: 'INV-DEMO',
  total: 24500n,
  maxCost: 22500n,
  supplierCode: 'GAME85',
  destination: seal(
    JSON.stringify({ target: '001234567123' }),
    key('DESTINATION_KEY'),
  ),
}
test('F14 F16 P04 sandbox DOKU, tanda tangan, waktu WIB dan domain', async (t) => {
  const url = 'https://sandbox.doku.com/checkout-link-v2/test'
  const id = randomUUID()
  let corrupt = false
  const sign = (path, stamp, data, response) => {
    const parts = [
      'Client-Id:' + process.env.DOKU_CLIENT_ID,
      'Request-Id:' + id,
      (response ? 'Response' : 'Request') + '-Timestamp:' + stamp,
      'Request-Target:' + path,
    ]
    if (data)
      parts.push('Digest:' + createHash('sha256').update(data).digest('base64'))
    return (
      'HMACSHA256=' +
      createHmac('sha256', process.env.DOKU_SECRET)
        .update(parts.join('\n'))
        .digest('base64')
    )
  }
  t.mock.method(global, 'fetch', async (target, { headers, body, method }) => {
    const path =
      method === 'POST' ? '/checkout/v1/payment' : '/orders/v1/status/INV-DEMO'
    assert.equal(target, 'https://api-sandbox.doku.com' + path)
    assert.equal(
      headers.Signature,
      sign(path, headers['Request-Timestamp'], body, false),
    )
    if (body) assert.equal(JSON.parse(body).order.amount, 24500)
    const raw = JSON.stringify({
      response: {
        order: {
          invoice_number: order.invoice,
          amount: '24500',
          currency: 'IDR',
        },
        payment: { url, expired_date: '20261226210000' },
      },
    })
    const date = new Date().toISOString()
    return new Response(raw, {
      headers: {
        'client-id': process.env.DOKU_CLIENT_ID,
        'request-id': id,
        'response-timestamp': date,
        signature: corrupt
          ? 'bad'
          : sign(path, date, body ? raw : undefined, true),
      },
    })
  })
  const create = () =>
    doku.createSession(
      { ...order, expiresAt: new Date(Date.now() + 900000) },
      id,
    )
  assert.equal(
    (await create()).expiresAt.toISOString(),
    '2026-12-26T14:00:00.000Z',
  )
  await doku.check(order, id)
  t.after(() => {
    delete process.env.FIXTURE_GAME85_FAILURE
    delete process.env.FIXTURE_GAME85_COST
    process.env.SUPPLIER = 'digiflazz'
    process.env.DOKU_SANDBOX = 'false'
  })
  process.env.SUPPLIER = 'fixture'
  const supplierSecret = doku.secret('digiflazz')
  assert.equal(
    (await create()).url,
    process.env.WEB_ORIGIN + '/simulasi/INV-DEMO',
  )
  process.env.FIXTURE_GAME85_FAILURE = 'true'
  process.env.FIXTURE_GAME85_COST = '25000'
  const failed = await digi.send(order, id)
  assert.deepEqual([failed.status, failed.rc], ['Gagal', '02'])
  assert.equal(
    (await digi.send({ ...order, supplierCode: 'GAME170' }, id)).status,
    'Sukses',
  )
  process.env.DOKU_SANDBOX = 'true'
  doku.configure()
  assert.equal((await create()).url, url)
  await doku.check(order, id)
  assert.deepEqual(doku.secret('digiflazz'), supplierSecret)
  assert.throws(() =>
    doku.safeUrl(process.env.WEB_ORIGIN + '/simulasi/INV-DEMO', order.invoice),
  )
  const { read } = require('../dist/modules/catalog/provider')
  const skus = await read('catalog')
  assert.equal(skus.find((s) => s.buyer_sku_code === 'GAME85').price, 22000)
  assert.ok(
    skus.every((s) => ['Games', 'Pulsa', 'Data', 'PLN'].includes(s.category)),
  )
  assert.equal((await digi.send(order, id)).status, 'Sukses')
  process.env.SUPPLIER = 'digiflazz'
  process.env.DOKU_SANDBOX = 'false'
  corrupt = true
  await assert.rejects(create(), /terverifikasi/)
  assert.throws(() =>
    doku.safeUrl(
      'https://sandbox.doku.com.invalid/checkout-link-v2/test',
      order.invoice,
    ),
  )
})
test('F61–F70 produk simulasi ditolak sebelum menghubungi DigiFlazz', async (t) => {
  const { category } = require('../dist/modules/catalog/categories')
  const outbound = t.mock.method(global, 'fetch', async () => assert.fail())
  for (const kind of [
    'PLN Pascabayar',
    'PDAM',
    'BPJS',
    'Internet',
    'Angsuran',
  ]) {
    assert.equal(category(kind), null)
    await assert.rejects(
      digi.send({ ...order, category: kind }, randomUUID()),
      /prabayar/,
    )
  }
  await assert.rejects(
    digi.send({ ...order, supplierCode: 'BILL-PLN' }, randomUUID()),
    /prabayar/,
  )
  const bill = { ...order, billId: 'demo' }
  await assert.rejects(doku.createSession(bill, randomUUID()), /simulasi/)
  await assert.rejects(doku.check(bill, randomUUID()), /simulasi/)
  assert.equal(category('E-wallet'), null)
  assert.equal(category('Voucher game'), null)
  assert.equal(category('Voucher aplikasi'), null)
  assert.equal(category('Voucher hiburan'), null)
  for (const supplierCode of [
    'STEAM-ID',
    'STEAM-US',
    'PLAY-ID',
    'FILM-TRIAL',
    'FILM-RENEW',
  ])
    await assert.rejects(
      digi.send({ ...order, category: 'Game', supplierCode }, randomUUID()),
      /hanya tersedia dalam simulasi/,
    )
  await assert.rejects(
    digi.send(
      { ...order, category: 'Voucher game', supplierCode: 'VOUCHER-10' },
      randomUUID(),
    ),
    /hanya tersedia dalam simulasi/,
  )
  await assert.rejects(
    digi.send(
      { ...order, category: 'E-wallet', supplierCode: 'WALLET-10' },
      randomUUID(),
    ),
    /hanya tersedia dalam simulasi/,
  )
  assert.equal(outbound.mock.callCount(), 0)
})
test('F17 F18 P05 DigiFlazz selalu testing, parameter tetap dan max_price terkunci', async (t) => {
  const ref = randomUUID()
  const calls = []
  t.mock.method(global, 'fetch', async (url, options) => {
    assert.equal(url, 'https://api.digiflazz.com/v1/transaction')
    calls.push(JSON.parse(options.body))
    return Response.json({ data: { status: 'Pending' } })
  })
  await digi.send(order, ref)
  await digi.send(order, ref)
  assert.deepEqual(calls[0], calls[1])
  assert.equal(calls[0].max_price, 22500)
  assert.equal(calls[0].testing, true)
  assert.equal(calls[0].customer_no, '001234567123')
  assert.equal(calls[0].ref_id, ref)
})
