const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { Expiry } = require('../dist/modules/orders/expire')
const { open, key } = require('../dist/modules/auth/security')
module.exports = async function guestTests(t, db, root, sku, api) {
  const jar = {}
  async function call(path, status = 200, body, attempt, other = false) {
    const headers = {
      'content-type': 'application/json',
      origin: process.env.WEB_ORIGIN,
      cookie: other
        ? ''
        : Object.entries(jar)
            .map(([k, v]) => k + '=' + v)
            .join('; '),
    }
    if (jar['__Host-csrf']) headers['x-csrf-token'] = jar['__Host-csrf']
    if (attempt) headers['idempotency-key'] = attempt
    const res = await fetch(root.replace(/admin\/$/, '') + path, {
      method: body ? 'POST' : 'GET',
      body: JSON.stringify(body),
      headers,
    })
    for (const cookie of res.headers.getSetCookie()) {
      const [name, value] = cookie.split(';')[0].split('=')
      jar[name] = value
    }
    const data = await res.json()
    assert.ok(
      [status].flat().includes(res.status),
      path + ' ' + res.status + ' ' + JSON.stringify(data),
    )
    assert.equal(res.headers.get('cache-control'), 'private, no-store')
    return { status: res.status, ...data }
  }
  const input = {
    skuId: sku.id,
    priceVersion: 4,
    expectedTotal: '24500',
    destination: { playerId: '001234567', zoneId: '123' },
  }
  const attempt = randomUUID()
  await t.test('F07 F08 F10 P01 katalog, alias dan harga minimum', async () => {
    const result = await call('products?q=GaMe&category=Game')
    assert.equal(result.products[0].minimum, '24500')
    assert.equal((await call('products?q=xyz')).products.length, 0)
    const product = await call('products/arena')
    assert.equal(product.choices.length, 1)
    assert.deepEqual(Object.keys(product.choices[0]).sort(), [
      'available',
      'label',
      'priceVersion',
      'skuId',
      'total',
    ])
    assert.ok(!JSON.stringify(product).includes('GAME85'))
    const second = await db.sku.findUniqueOrThrow({
      where: { code: 'GAME170' },
    })
    await db.sku.update({
      where: { id: second.id },
      data: { active: true, markup: 2500 },
    })
    await db.sku.update({ where: { id: sku.id }, data: { active: false } })
    assert.equal((await call('products')).products[0].minimum, '35500')
    await db.sku.update({
      where: { id: second.id },
      data: { active: false, markup: 0 },
    })
    await db.sku.update({ where: { id: sku.id }, data: { active: true } })
  })
  await t.test('F09 F11 P02 P03 tujuan, harga dan CSRF', async () => {
    await call('guest-sessions', 403, {})
    await call('guest-sessions/csrf')
    await call('guest-sessions', 201, {})
    const old = jar['__Host-guest']
    await call('guest-sessions', 201, {})
    assert.equal(old, jar['__Host-guest'])
    for (const destination of [
      { playerId: '01' },
      { playerId: 123, zoneId: '123' },
      { ...input.destination, unknown: 'x' },
    ])
      await call('orders', 422, { ...input, destination }, randomUUID())
    process.env.CHECKOUT_PAUSED = 'true'
    assert.equal(
      (await call('orders', 503, input, randomUUID())).code,
      'CHECKOUT_PAUSED',
    )
    process.env.CHECKOUT_PAUSED = 'false'
    const changed = await call(
      'orders',
      409,
      { ...input, expectedTotal: '24000' },
      randomUUID(),
    )
    assert.equal(changed.code, 'PRICE_CHANGED')
    assert.deepEqual(changed.fields, { total: '24500', priceVersion: 4 })
    assert.equal(await db.reservation.count({ where: { releasedAt: null } }), 0)
  })
  let invoice
  await t.test('F12 P04 double submit bersamaan dan replay', async () => {
    const results = await Promise.all(
      [1, 2].map(() => call('orders', [200, 201], input, attempt)),
    )
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 201])
    invoice = results[0].invoice
    assert.equal(results[1].invoice, invoice)
    assert.equal(
      (await call('orders', 409, { ...input, expectedTotal: '1' }, attempt))
        .code,
      'IDEMPOTENCY_CONFLICT',
    )
    assert.equal(await db.reservation.count({ where: { releasedAt: null } }), 1)
    const stored = await db.order.findUniqueOrThrow({ where: { invoice } })
    assert.equal(
      JSON.parse(open(stored.destination, key('DESTINATION_KEY'))).target,
      '001234567123',
    )
    assert.equal(stored.maxCost, 22500n)
    assert.equal((await call('products')).products[0].minimum, null)
  })
  await t.test('F13 P06 akses tamu, pemulihan, kedaluwarsa', async () => {
    const latest = await call('orders/latest')
    assert.equal(latest.invoice, invoice)
    assert.equal(
      (await call('orders/latest', 200, undefined, attempt)).invoice,
      invoice,
    )
    assert.ok(!JSON.stringify(latest).includes('001234567'))
    await call('orders/latest', 404, undefined, randomUUID())
    await call('orders/' + invoice, 404, undefined, undefined, true)
    await call('orders/no-such-invoice', 404)
    const saved = jar['__Host-guest']
    delete jar['__Host-guest']
    await call('guest-sessions', 201, {})
    await call('orders/' + invoice, 404)
    await call('orders/latest', 404)
    jar['__Host-guest'] = saved
    await db.order.update({
      where: { invoice },
      data: { expiresAt: new Date(0), paymentStartedAt: new Date() },
    })
    await new Expiry().release()
    assert.equal(await db.reservation.count({ where: { releasedAt: null } }), 1)
    await db.order.update({
      where: { invoice },
      data: { paymentStartedAt: null },
    })
    await new Expiry().release()
    assert.equal((await call('orders/' + invoice)).paymentStatus, 'EXPIRED')
    assert.equal(await db.reservation.count({ where: { releasedAt: null } }), 0)
    assert.equal(
      (await call('orders', 200, input, attempt)).paymentStatus,
      'EXPIRED',
    )
  })
  await require('./payments.cjs')(t, db, root, call, input, api)
  return { call, jar, input }
}
