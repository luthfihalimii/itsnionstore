const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { Expiry } = require('../dist/modules/orders/expire')
const { open, key } = require('../dist/modules/auth/security')
module.exports = async function guestTests(t, db, root, sku, api, password) {
  const jar = {}
  async function call(
    path,
    status = 200,
    body,
    attempt,
    other = false,
    session = jar,
    clientIp = '192.0.2.1',
  ) {
    const headers = {
      'content-type': 'application/json',
      origin: process.env.WEB_ORIGIN,
      'x-forwarded-for': clientIp,
      cookie: other
        ? ''
        : Object.entries(session)
            .map(([k, v]) => k + '=' + v)
            .join('; '),
    }
    if (session['__Host-csrf']) headers['x-csrf-token'] = session['__Host-csrf']
    if (attempt) headers['idempotency-key'] = attempt
    const res = await fetch(root.replace(/admin\/$/, '') + path, {
      method: body ? 'POST' : 'GET',
      body: JSON.stringify(body),
      headers,
    })
    for (const cookie of res.headers.getSetCookie()) {
      const [name, value] = cookie.split(';')[0].split('=')
      session[name] = value
    }
    if (res.headers.get('content-type') === 'application/pdf') {
      assert.equal(res.status, status)
      assert.match(
        res.headers.get('content-disposition'),
        /^attachment; filename="INV-[A-F0-9]{20}\.pdf"$/,
      )
      assert.equal(res.headers.get('cache-control'), 'private, no-store')
      return Buffer.from(await res.arrayBuffer()).toString('latin1')
    }
    const data = await res.json()
    assert.ok(
      [status].flat().includes(res.status),
      path + ' ' + res.status + ' ' + JSON.stringify(data),
    )
    assert.equal(res.headers.get('cache-control'), 'private, no-store')
    return Array.isArray(data) ? data : { status: res.status, ...data }
  }
  const input = {
    skuId: sku.id,
    priceVersion: 4,
    expectedTotal: '24500',
    destination: { playerId: '001234567', zoneId: '123' },
  }
  const attempt = randomUUID()
  await t.test('F60 batas kunjungan per klien di belakang proxy', async () => {
    const client = {}
    await call('guest-sessions/csrf', 200, undefined, undefined, false, client)
    const visit = (ip, status) =>
      call(
        'campaign-visits',
        status,
        { id: randomUUID(), code: 'unregistered' },
        undefined,
        false,
        client,
        ip,
      )
    for (let i = 0; i < 60; i++) await visit('192.0.2.90', 201)
    await visit('192.0.2.92, 192.0.2.90', 429)
    await visit('192.0.2.91', 201)
  })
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
  await t.test(
    'F40 cek ID dan zona, bukti wajib dan gangguan provider',
    async () => {
      const target = { slug: 'arena', ...input.destination }
      await call('nickname', 404, target)
      const previous = process.env.NICKNAME_GAMES
      try {
        process.env.NICKNAME_GAMES = 'arena:demo:required'
        await call('nickname', 422, {
          slug: 'arena',
          playerId: target.playerId,
        })
        assert.equal(
          (await call('nickname', 201, { ...target, zoneId: '999' })).found,
          false,
        )
        await call('nickname', 503, { ...target, playerId: '503' })
        const { proof, simulation } = await call('nickname', 201, target)
        assert.equal(simulation, true)
        for (const b of [
          input,
          {
            ...input,
            nicknameProof: proof,
            destination: { ...input.destination, zoneId: '456' },
          },
        ]) {
          assert.equal(
            (await call('orders', 422, b, randomUUID())).code,
            'NICKNAME_REQUIRED',
          )
        }
        assert.equal(
          await db.reservation.count({ where: { releasedAt: null } }),
          0,
        )
        const key = randomUUID()
        const verified = { ...input, nicknameProof: proof }
        const visitor = {}
        await call(
          'guest-sessions/csrf',
          200,
          undefined,
          undefined,
          false,
          visitor,
        )
        await call('guest-sessions', 201, {}, undefined, false, visitor)
        const { invoice } = await call(
          'orders',
          201,
          verified,
          key,
          false,
          visitor,
        )
        assert.equal(
          (await call('orders', 200, verified, key, false, visitor)).invoice,
          invoice,
        )
        await db.order.update({
          where: { invoice },
          data: { expiresAt: new Date(0) },
        })
        await new Expiry().release()
        process.env.SUPPLIER = 'digiflazz'
        const { lookup } = require('../dist/modules/catalog/nickname')
        assert.equal(await lookup('demo', target.playerId, '123'), 'Nion')
        await assert.rejects(lookup('demo', '1', '123'), /terganggu/)
      } finally {
        process.env.SUPPLIER = 'fixture'
        process.env.NICKNAME_GAMES = previous
      }
    },
  )
  await t.test(
    'G.2 kategori, pemeliharaan, promo atomik dan riwayat privat',
    async () => {
      await api(
        'store/groups',
        { name: 'Pilihan', slugs: ['arena'], sort: 0, published: true },
        201,
      )
      assert.equal(
        (await call('products?category=Pilihan')).products[0].slug,
        'arena',
      )
      await api('store/groups/Pilihan/remove', {}, 201)
      assert.equal((await call('products?category=Pilihan')).products.length, 0)
      await api('store/maintenance', { active: true }, 200, 'PATCH')
      assert.equal((await call('store-status')).paused, true)
      await call('orders', 503, input, randomUUID())
      await api('store/maintenance', { active: false }, 200, 'PATCH')
      const promo = {
        code: 'TES500',
        skuId: sku.id,
        flash: true,
        discount: 500,
        minimum: 1000,
        quota: 1,
        perGuest: 1,
        starts: '2020-01-01T00:00',
        ends: '2099-01-01T00:00',
      }
      await api('store/promos', { ...promo, discount: 501 }, 400)
      await api('store/promos', promo, 201)
      assert.equal((await call('flash-sales')).items[0].remaining, 1)
      const quote = await call('promo-quote', 201, {
        skuId: sku.id,
        code: promo.code,
      })
      assert.equal(quote.total, '24000')
      const purchase = {
        ...input,
        promoCode: promo.code,
        expectedTotal: quote.total,
      }
      const account = await db.account.findUnique({ where: { id: 1 } })
      await db.account.update({ where: { id: 1 }, data: { balance: 200000 } })
      const visitors = [jar, {}]
      await call(
        'guest-sessions/csrf',
        200,
        undefined,
        undefined,
        false,
        visitors[1],
      )
      await call('guest-sessions', 201, {}, undefined, false, visitors[1])
      assert.notEqual(visitors[0]['__Host-guest'], visitors[1]['__Host-guest'])
      const attempts = [randomUUID(), randomUUID()]
      const orders = await Promise.all(
        attempts.map((key, i) =>
          call('orders', [201, 409], purchase, key, false, visitors[i]),
        ),
      )
      const index = orders.findIndex((o) => o.status === 201)
      const order = orders[index]
      assert.equal(orders[1 - index].code, 'PROMO_INVALID')
      assert.equal(
        (
          await call(
            'orders',
            200,
            purchase,
            attempts[index],
            false,
            visitors[index],
          )
        ).invoice,
        order.invoice,
      )
      assert.equal(order.discount, '500')
      assert.equal((await call('flash-sales')).items[0].remaining, 0)
      assert.equal(
        (
          await call(
            'orders/history',
            200,
            undefined,
            undefined,
            false,
            visitors[1 - index],
          )
        ).items.length,
        0,
      )
      const list = await call(
        'orders/history',
        200,
        undefined,
        undefined,
        false,
        visitors[index],
      )
      assert.equal(list.items[0].invoice, order.invoice)
      assert(!JSON.stringify(list).includes(input.destination.playerId))
      await call(
        'orders/' + order.invoice + '/repeat',
        404,
        undefined,
        undefined,
        false,
        visitors[index],
      )
      const saved = await db.order.update({
        where: { invoice: order.invoice },
        data: { expiresAt: new Date(0) },
      })
      assert.equal(saved.maxCost, 22000n)
      await new Expiry().release()
      assert.equal((await call('flash-sales')).items[0].remaining, 1)
      await api('store/promos/TES500', { active: false }, 200, 'PATCH')
      assert.equal((await call('flash-sales')).items.length, 0)
      await db.account.update({
        where: { id: 1 },
        data: { balance: account.balance },
      })
    },
  )
  await t.test(
    'F48 F49 pagu atomik, masa flash berakhir dan harga invoice terkunci',
    async () => {
      const promo = {
        code: 'PAGU',
        skuId: sku.id,
        flash: true,
        discount: 500,
        minimum: 0,
        quota: 5,
        perGuest: 2,
        budget: 999,
        starts: '2020-01-01T00:00',
        ends: '2099-01-01T00:00',
      }
      await api('store/promos', { ...promo, budget: 499 }, 400)
      await api('store/promos', promo, 201)
      const account = await db.account.findUniqueOrThrow({ where: { id: 1 } })
      await db.account.update({ where: { id: 1 }, data: { balance: 200000 } })
      try {
        const offer = await call('promo-quote', 201, {
          code: promo.code,
          skuId: sku.id,
        })
        assert(offer.flash && Date.parse(offer.ends) > Date.parse(offer.now))
        const purchase = {
          ...input,
          expectedTotal: offer.total,
          promoCode: promo.code,
        }
        const keys = [randomUUID(), randomUUID()]
        const results = await Promise.all(
          keys.map((key) => call('orders', [201, 409], purchase, key)),
        )
        const i = results.findIndex((r) => r.status === 201)
        assert.match(results[1 - i].message, /Pagu/)
        assert.equal((await call('flash-sales')).items[0].remaining, 0)
        await db.promotion.update({
          where: { code: promo.code },
          data: { ends: new Date(Date.now() - 1) },
        })
        assert.equal((await call('flash-sales')).items.length, 0)
        await call('orders', 409, purchase, randomUUID())
        const replay = await call('orders', 200, purchase, keys[i])
        assert.equal(replay.invoice, results[i].invoice)
        assert.equal(replay.total, '24000')
        await db.order.update({
          where: { invoice: replay.invoice },
          data: { expiresAt: new Date(0) },
        })
        await new Expiry().release()
        assert.equal(
          (await api('store')).promos.find((p) => p.code === promo.code).used,
          0,
        )
      } finally {
        await db.account.update({
          where: { id: 1 },
          data: { balance: account.balance },
        })
      }
    },
  )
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
    const account = await db.account.update({
      where: { id: 1 },
      data: { balance: { increment: 100000 } },
    })
    process.env.UNPAID_CAP_RP = '44999'
    try {
      assert.equal(
        (await call('orders', 503, input, randomUUID())).code,
        'UNPAID_CAP',
      )
      assert.equal((await call('orders', 200, input, attempt)).invoice, invoice)
      assert.equal(
        await db.reservation.count({ where: { releasedAt: null } }),
        1,
      )
    } finally {
      delete process.env.UNPAID_CAP_RP
      await db.account.update({
        where: { id: 1 },
        data: { balance: account.balance - 100000n },
      })
    }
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
  await require('./payments.cjs')(t, db, root, call, input, api, password)
  return { call, jar, input }
}
