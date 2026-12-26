const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { Worker } = require('../dist/jobs/worker')
const { target } = require('../dist/modules/fulfillment/digiflazz')
const doku = require('../dist/modules/payments/doku')
const { reconcile } = require('../dist/modules/payments/receipts')
module.exports = async (t, db, api, { call, jar }) => {
  const worker = new Worker()
  const phone = { phone: '081200000000' }
  const meter = { meter: '00123456789' }
  const { skus } = await api('skus')
  await db.account.update({ where: { id: 1 }, data: { balance: 500000 } })
  delete jar['__Host-guest']
  await call('guest-sessions', 201, {})
  const config = async (slug, category, source, label) => {
    const items = skus.filter((s) => s.category === source)
    await api(
      'products',
      {
        category,
        slug,
        name: category,
        aliases: [],
        icon: 'T',
        sort: 8,
        guide: 'Gunakan nomor uji',
        mapping: 'ID',
        example: source === 'PLN' ? meter.meter : phone.phone,
        zone: '',
        choices: items.map((s) => ({ id: s.id, label, version: s.version })),
      },
      201,
    )
    for (const s of items) {
      let version = s.version + 1
      const patch = (fields, status = 200) =>
        api('skus/' + s.id, { version, ...fields }, status, 'PATCH')
      await patch({ mode: 'RP', markup: '2500' })
      version++
      await patch({ active: true }, 409)
      const spec = {
        verified: true,
        ...(source === 'PLN'
          ? { destination: 'Nomor meter', digits: 11 }
          : { prefixes: s.brand === 'Seluler A' ? '0812' : '0813' }),
      }
      if (source === 'Data') {
        await patch({ spec }, 400)
        Object.assign(spec, {
          quota: '5 GB',
          days: s.code === 'DATA-7' ? 7 : 30,
          bonus: '1 GB malam',
          restrictions: 'Hanya area uji',
        })
      }
      await patch({ spec })
      version++
      await patch({ active: true })
    }
    return (await call('products/' + slug)).choices
  }
  const create = (c, destination, status = 201) =>
    call(
      'orders',
      status,
      {
        skuId: c.skuId,
        priceVersion: c.priceVersion,
        expectedTotal: c.total,
        destination,
      },
      randomUUID(),
    )
  const pay = (invoice) => call('payments', 200, { invoice }, randomUUID())
  const read = (invoice) => call('orders/' + invoice)
  const simulate = async (invoice) => {
    await call('payments/simulate', 200, { invoice })
    assert(await worker.run())
  }
  let lost
  await t.test('F29 P01–P03 pulsa, operator dan nol awal', async () => {
    const choices = await config('pulsa', 'Pulsa', 'Pulsa', '10000')
    const c = choices.find((c) => c.operator === 'Seluler A')
    assert.equal(c.total, '12500')
    assert.equal(c.label, 'Pulsa Rp10.000')
    for (const bad of [
      { phone: '081300000000' },
      { phone: '81200000000' },
      { playerId: phone.phone },
      { ...phone, zoneId: '1' },
    ])
      await create(c, bad, 422)
    const ticket = await create(c, phone)
    assert.match(ticket.product, /Seluler A · Pulsa Rp10.000/)
    assert.equal(
      target(
        await db.order.findUniqueOrThrow({
          where: { invoice: ticket.invoice },
        }),
      ),
      phone.phone,
    )
    await pay(ticket.invoice)
    lost = ticket.invoice
  })
  await t.test(
    'F30 P06 paket dan syarat tersimpan sampai invoice',
    async () => {
      const choices = await config('paket', 'Paket data', 'Data', 'Reguler')
      assert.equal(new Set(choices.map((c) => c.label)).size, 2)
      for (const c of choices) {
        assert.match(c.label, /5 GB · (7|30) hari/)
        assert(!c.label.includes('malam'))
        const { invoice } = await create(c, { phone: '081200000001' })
        await pay(invoice)
        await simulate(invoice)
        await worker.run()
        const ticket = await read(invoice)
        assert(
          ticket.product.includes(c.label) &&
            ticket.product.includes('1 GB malam'),
        )
        assert.equal(ticket.fulfillmentStatus, 'SUCCESS')
      }
    },
  )
  await t.test(
    'F31 F32 P06 P07 P12 token privat dan penghentian checkout',
    async () => {
      const [choice] = await config('pln', 'Token PLN', 'PLN', '20000')
      await create(choice, { meter: '12345' }, 422)
      const { invoice } = await create(choice, meter)
      const show = (status = 200) =>
        call('orders/' + invoice + '/reveal', status, {})
      await show(404)
      await pay(invoice)
      process.env.CHECKOUT_PAUSED = 'true'
      try {
        assert.equal((await call('store-status')).paused, true)
        assert.equal((await create(choice, meter, 503)).code, 'CHECKOUT_PAUSED')
        await simulate(invoice)
        await worker.run()
        const ticket = await read(invoice)
        assert(ticket.actions.includes('REVEAL_TOKEN'))
        const { token } = await show()
        assert.equal(token, '01234567890123456789')
        for (const result of [
          ticket,
          await api('orders/' + invoice),
          await api('orders'),
          await api('audit'),
        ])
          assert(!JSON.stringify(result).includes(token))
        const saved = jar['__Host-guest']
        delete jar['__Host-guest']
        await call('guest-sessions', 201, {})
        await show(404)
        jar['__Host-guest'] = saved
        await call('orders/' + lost + '/reveal', 404, {})
      } finally {
        process.env.CHECKOUT_PAUSED = 'false'
      }
      assert(!(await call('store-status')).paused)
      assert(
        !(await db.sku.findUniqueOrThrow({ where: { code: 'GAME85' } })).active,
      )
    },
  )
  await t.test(
    'F34 P05 P07–P11 callback hilang, crash dan restore terisolasi',
    async () => {
      const o = await db.order.update({
        where: { invoice: lost },
        data: { paymentStartedAt: new Date(Date.now() - 61000) },
      })
      const orig = doku.check
      doku.check = async () => ({
        order: { invoice_number: o.invoice, amount: String(o.total) },
        transaction: { status: 'SUCCESS' },
      })
      try {
        await reconcile(o.id)
      } finally {
        doku.check = orig
      }
      assert.equal((await read(lost)).caseStatus, 'OPEN')
      assert.equal(await db.delivery.count({ where: { orderId: o.id } }), 0)
      process.env.DELIVERY_PAUSED = 'true'
      try {
        await simulate(lost)
        await worker.run()
        assert.equal((await read(lost)).fulfillmentStatus, 'QUEUED')
        assert.equal(await db.delivery.count({ where: { orderId: o.id } }), 0)
      } finally {
        process.env.DELIVERY_PAUSED = 'false'
      }
      await require('./restore.cjs')(db, o)
      assert.equal((await read(lost)).fulfillmentStatus, 'SUCCESS')
    },
  )
}
