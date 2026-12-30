const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const mayar = require('../dist/modules/payments/mayar')
const { Webhooks } = require('../dist/modules/payments/webhooks')
const database = require('../dist/db')
test('F82 sandbox Mayar, verifikasi token dan transaksi, domain, isolasi data', async (t) => {
  Object.assign(process.env, {
    SUPPLIER: 'fixture',
    PROVIDER_DATA_KEY: randomBytes(32).toString('hex'),
    DOKU_SANDBOX: 'true',
    MAYAR_ENABLED: 'true',
    MAYAR_SANDBOX: 'true',
    MAYAR_API_KEY: randomUUID(),
    MAYAR_WEBHOOK_TOKEN: randomUUID(),
    MAYAR_MERCHANT_ID: randomUUID(),
    MAYAR_CHECKOUT_HOST: 'store.myr.id',
  })
  mayar.configureMayar()
  const order = {
    invoice: 'INV-TEST',
    total: 24500n,
    expiresAt: new Date(Date.now() + 600000),
    category: 'Game',
    supplierCode: 'GAME85',
  }
  const linkId = randomUUID(),
    transactionId = randomUUID(),
    link = 'https://store.myr.id/pl/demo'
  const detail = {
    id: transactionId,
    user: { id: process.env.MAYAR_MERCHANT_ID },
    paymentLink: { id: linkId },
    paymentMethod: 'QRIS',
    updatedAt: Date.now(),
    amount: 24500,
    status: 'paid',
  }
  const pending = randomUUID()
  const unavailable = randomUUID()
  const requestId = randomUUID()
  const paymentRequest = {
    id: linkId,
    type: 'payment_request',
    userId: detail.user.id,
    description: requestId,
    amount: 24500,
  }
  const fetchMock = t.mock.method(global, 'fetch', async (url, opts) => {
    assert.equal(opts.redirect, 'error')
    assert.equal(
      opts.headers.Authorization,
      'Bearer ' + process.env.MAYAR_API_KEY,
    )
    if (opts.method === 'POST') {
      assert.equal(url, 'https://api.mayar.io/hl/v2/payments/create')
      const body = JSON.parse(opts.body)
      assert.equal(body.amount, 24500)
      assert.equal(body.description, requestId)
      assert.equal(body.paymentMethod, 'qris')
      assert.equal(body.expiredAt, order.expiresAt.toISOString())
      return Response.json({
        statusCode: 200,
        data: { id: linkId, transactionId, link },
      })
    }
    if (url === 'https://api.mayar.io/hl/v2/payments/' + linkId)
      return Response.json({ statusCode: 200, data: paymentRequest })
    if (url === 'https://api.mayar.io/hl/v2/transactions/' + pending)
      return Response.json({
        statusCode: 200,
        data: { ...detail, id: pending, status: 'unpaid' },
      })
    if (url === 'https://api.mayar.io/hl/v2/transactions/' + unavailable)
      return new Response(null, { status: 503 })
    assert.equal(
      url,
      'https://api.mayar.io/hl/v2/transactions/' + transactionId,
    )
    return Response.json({ statusCode: 200, data: detail })
  })
  const session = await mayar.createSession(order, requestId)
  assert.equal(session.url, link)
  assert.throws(() =>
    mayar.safeUrl('https://store.myr.id.evil.test/pl/test', order.invoice),
  )
  await assert.rejects(
    mayar.createSession({ ...order, billId: randomUUID() }, randomUUID()),
  )
  await assert.rejects(mayar.check(order, randomUUID(), transactionId))
  const verified = await mayar.check(order, linkId, transactionId)
  assert.equal(verified.transaction.status, 'SUCCESS')
  assert.equal(verified.channel.id, 'QRIS_MAYAR')
  const hook = new Webhooks()
  const body = {
    event: 'payment.received',
    data: {
      merchantId: detail.user.id,
      id: randomUUID(),
      transactionId,
      amount: 1,
    },
  }
  await assert.rejects(
    hook.mayar({ body, get: () => randomUUID() }),
    /Forbidden/,
  )
  assert.equal(fetchMock.mock.callCount(), 3)
  const notify = (data) =>
    hook.mayar({
      body: { ...body, data },
      get: () => process.env.MAYAR_WEBHOOK_TOKEN,
    })
  const { transactionId: _, ...event } = body.data
  for (const invalid of [
    event,
    { ...event, productId: '../other' },
    { ...body.data, transactionId: 'https://example.test/' },
    { ...body.data, merchantId: randomUUID() },
  ]) {
    await assert.rejects(notify(invalid), (e) => e.getStatus() === 400)
  }
  assert.equal(fetchMock.mock.callCount(), 3)
  const captured = []
  const payment = {
    order,
    orderId: randomUUID(),
    gateway: 'mayar',
    linkId: null,
    transactionId: null,
  }
  t.mock.property(database, 'db', {
    $transaction: async (work) =>
      work({
        providerEvent: {
          createMany: async ({ data }) => ({ count: captured.push(...data) }),
        },
        job: { createMany: async () => ({ count: 1 }) },
      }),
    payment: {
      findUnique: async ({ where }) =>
        where.requestId === requestId || where.linkId === payment.linkId
          ? payment
          : null,
      updateMany: async ({ data }) => Object.assign(payment, data),
    },
  })
  detail.status = 'unpaid'
  await assert.rejects(
    hook.mayar({ body, get: () => process.env.MAYAR_WEBHOOK_TOKEN }),
    (e) => e.getStatus() === 503,
  )
  assert.equal(fetchMock.mock.callCount(), 4)
  assert.equal(captured.length, 0)
  detail.status = 'paid'
  paymentRequest.description = randomUUID()
  await assert.rejects(
    hook.mayar({ body, get: () => process.env.MAYAR_WEBHOOK_TOKEN }),
  )
  assert.equal(captured.length, 0)
  paymentRequest.description = requestId
  const byProduct = { ...event, productId: linkId }
  paymentRequest.transactions = []
  await assert.rejects(notify(byProduct), (e) => e.getStatus() === 503)
  paymentRequest.transactions = [{ id: 'invalid' }]
  await assert.rejects(notify(byProduct), {
    name: 'Mayar: Referensi transaksi Mayar tidak cocok',
  })
  paymentRequest.transactions = [{ id: transactionId }, { id: transactionId }]
  detail.paymentLink.id = randomUUID()
  await assert.rejects(notify(byProduct), /tidak cocok/)
  assert.equal(captured.length, 0)
  assert.equal(payment.transactionId, null)
  detail.paymentLink.id = linkId
  await notify(byProduct)
  assert.equal(payment.transactionId, transactionId)
  assert.equal(payment.linkId, linkId)
  assert.equal(captured.length, 1)
  assert.equal(captured[0].provider, 'mayar')
  const { reveal } = require('../dist/jobs/state')
  assert.deepEqual(JSON.parse(reveal(captured[0].body)), verified)
  await notify(body.data)
  assert.equal(captured[1].id, captured[0].id)
  paymentRequest.transactions = []
  await notify(byProduct)
  assert.equal(captured[2].id, captured[0].id)
  paymentRequest.transactions = [{ id: pending }]
  await notify(byProduct)
  assert.equal(captured[3].id, captured[0].id)
  for (const ids of [
    [transactionId, unavailable],
    [unavailable, transactionId],
  ]) {
    paymentRequest.transactions = ids.map((id) => ({ id }))
    const before = captured.length
    await assert.rejects(notify(byProduct), /Permintaan Mayar gagal/)
    assert.equal(captured.length, before + 1)
    assert.equal(captured[before].id, captured[0].id)
  }
  process.env.MAYAR_SANDBOX = 'false'
  assert.throws(() => mayar.configureMayar())
  await assert.rejects(mayar.createSession(order, randomUUID()))
})
