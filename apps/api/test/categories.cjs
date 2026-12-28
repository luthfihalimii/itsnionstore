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
  const config = async (
    slug,
    category,
    source,
    label,
    status = 201,
    example = '',
  ) => {
    const items = skus.filter((s) =>
      Array.isArray(source) ? source.includes(s.code) : s.category === source,
    )
    const voucher = category.startsWith('Voucher ')
    assert(items.length)
    await api(
      'products',
      {
        category,
        slug,
        name: voucher ? items[0].brand : category,
        aliases: [],
        icon: 'T',
        sort: 8,
        guide: voucher ? 'Buka kode di invoice.' : 'Gunakan nomor uji',
        mapping: 'ID',
        example: voucher
          ? example
          : source === 'PLN'
            ? meter.meter
            : phone.phone,
        zone: '',
        choices: items.map((s) => ({
          id: s.id,
          label: label ?? s.voucher.nominal,
          version: s.version,
        })),
      },
      status,
    )
    if (status !== 201) return
    for (const s of items) {
      let version = s.version + 1
      const patch = (fields, status = 200) =>
        api('skus/' + s.id, { version, ...fields }, status, 'PATCH')
      await patch({ mode: 'RP', markup: '2500' })
      version++
      await patch({ active: true }, 409)
      const spec = {
        verified: true,
        ...(voucher
          ? {}
          : source === 'PLN'
            ? { destination: 'Nomor meter', digits: 11 }
            : { prefixes: s.brand === 'Seluler B' ? '0813' : '0812' }),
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
  await t.test(
    'F61 Dompet Demo, biaya, batas nominal dan satu referensi saat pending',
    async () => {
      const setup = (label, status) =>
        config('dompet', 'E-wallet', 'E-wallet', label, status)
      await setup('100000', 400)
      const [choice] = await setup('10000', 201)
      assert.equal(choice.operator, 'Dompet Demo')
      assert.equal(choice.label, 'Saldo Rp10.000')
      assert.equal(choice.walletFee, '2500')
      assert.equal(choice.total, '12500')
      await create(choice, { phone: '0812' }, 422)
      await create(choice, { phone: '081300000000' }, 422)
      await create({ ...choice, total: '10000' }, phone, 409)
      const ticket = await create(choice, phone)
      assert.match(ticket.product, /Dompet Demo · Saldo Rp10.000/)
      await pay(ticket.invoice)
      await simulate(ticket.invoice)
      const digi = require('../dist/modules/fulfillment/digiflazz')
      const { deliver } = require('../dist/modules/fulfillment/delivery')
      const send = digi.send,
        refs = []
      digi.send = async (o, ref) => {
        refs.push(ref)
        return refs.length === 1
          ? { ...(await send(o, ref)), status: 'Pending', rc: '03' }
          : send(o, ref)
      }
      try {
        await worker.run()
        const { id, fulfillmentStatus } = await db.order.findUniqueOrThrow({
          where: { invoice: ticket.invoice },
        })
        assert.equal(fulfillmentStatus, 'PROCESSING')
        await deliver(id)
        assert.equal(refs.length, 1)
        await db.delivery.update({
          where: { orderId: id },
          data: { lastSent: new Date(0) },
        })
        await deliver(id)
        await deliver(id)
        assert.deepEqual(refs, [refs[0], refs[0]])
        assert.equal((await read(ticket.invoice)).fulfillmentStatus, 'SUCCESS')
      } finally {
        digi.send = send
      }
    },
  )
  await t.test(
    'F61 blokir pengiriman di luar simulasi langsung masuk pemeriksaan',
    async (t) => {
      const [choice] = (await call('products/dompet')).choices
      const { invoice } = await create(choice, phone)
      await pay(invoice)
      await simulate(invoice)
      const provider = require('../dist/modules/catalog/provider')
      const digi = require('../dist/modules/fulfillment/digiflazz')
      t.mock.method(provider, 'fixture', () => false)
      const send = t.mock.method(digi, 'send', async () => assert.fail())
      await worker.run()
      const row = await db.order.findUniqueOrThrow({
        where: { invoice },
        include: { cases: true, delivery: true, reservation: true },
      })
      assert.equal(send.mock.callCount(), 0)
      assert.equal(row.delivery, null)
      assert.equal(row.reservation.releasedAt, null)
      assert.equal(row.cases[0].reason, 'WALLET_SIMULATION_ONLY')
      assert.equal(row.cases[0].blocks, true)
      const job = await db.job.findUniqueOrThrow({
        where: { kind: 'send:' + row.id },
      })
      assert.equal(job.state, 'DONE')
      const close = (status, item = row.cases[0]) =>
        api(
          'cases/' + item.id,
          {
            version: item.version,
            assignee: 'Admin',
            note: 'Verifikasi lingkungan uji',
            summary: 'Simulasi sudah dipulihkan',
            proof: 'Hasil pemeriksaan simulasi',
          },
          status,
          'PATCH',
        )
      await close(409)
      assert.equal((await read(invoice)).caseStatus, 'OPEN')
      t.mock.restoreAll()
      await close(200)
      t.mock.method(provider, 'fixture', () => false)
      assert(await worker.run())
      const reopened = await db.review.findFirstOrThrow({
        where: {
          orderId: row.id,
          reason: 'WALLET_SIMULATION_ONLY',
          resolved: null,
        },
      })
      assert.notEqual(reopened.id, row.cases[0].id)
      t.mock.restoreAll()
      await close(200, reopened)
      assert(await worker.run())
      assert.equal((await read(invoice)).fulfillmentStatus, 'SUCCESS')
    },
  )
  await t.test(
    'F62 voucher privat, tanpa tujuan dan tanpa pengiriman ulang saat kode kosong',
    async (t) => {
      const setup = (label, status, example) =>
        config(
          'voucher-demo',
          'Voucher game',
          ['VOUCHER-10'],
          label,
          status,
          example,
        )
      await setup('50000', 400)
      await setup('10000', 400, '12345')
      const [choice] = await setup('10000', 201)
      assert.match(choice.terms, /Indonesia.*PC.*30 hari/)
      await create(choice, phone, 422)
      const { invoice } = await create(choice, {})
      const path = 'orders/' + invoice
      const reveal = (status = 200, session = jar) =>
        call(path + '/reveal', status, {}, undefined, false, session)
      await reveal(404)
      await pay(invoice)
      await simulate(invoice)
      const digi = require('../dist/modules/fulfillment/digiflazz')
      const {
        result,
        deliver,
      } = require('../dist/modules/fulfillment/delivery')
      const send = digi.send
      let response
      const mock = t.mock.method(digi, 'send', async (...args) => {
        response = await send(...args)
        return { ...response, sn: '' }
      })
      assert(await worker.run())
      const missing = await read(invoice)
      assert.equal(missing.caseStatus, 'OPEN')
      assert(missing.proofUnderReview)
      assert(!missing.actions.includes('REVEAL_VOUCHER'))
      await reveal(404)
      const { id } = await db.order.findUniqueOrThrow({ where: { invoice } })
      await db.$transaction((tx) => result(tx, { ...response, sn: 'INVALID' }))
      const review = await db.review.findFirstOrThrow({
        where: { orderId: id, reason: 'MISSING_RESULT', resolved: null },
      })
      await api(
        'cases/' + review.id,
        {
          version: review.version,
          assignee: 'Admin',
          note: 'Periksa pengiriman voucher',
          summary: 'Supplier sudah sukses',
          proof: 'Hasil pemeriksaan simulasi',
        },
        409,
        'PATCH',
      )
      await deliver(id)
      assert.equal(mock.mock.callCount(), 1)
      await db.$transaction(async (tx) => {
        await result(tx, response)
        await result(tx, response)
      })
      const ticket = await read(invoice)
      assert(ticket.actions.includes('REVEAL_VOUCHER'))
      assert.equal(ticket.caseStatus, 'NONE')
      assert(ticket.product.includes(choice.terms))
      const { token } = await reveal()
      assert.match(token, /^DEMO-[0-9A-F]{12}$/)
      assert.equal((await reveal()).token, token)
      const stranger = {}
      await call(
        'guest-sessions/csrf',
        200,
        undefined,
        undefined,
        false,
        stranger,
      )
      await call('guest-sessions', 201, {}, undefined, false, stranger)
      await reveal(404, stranger)
      await call(path + '/repeat', 404)
      const { serial } = await db.delivery.findUniqueOrThrow({
        where: { orderId: id },
        select: { serial: true },
      })
      assert(serial && !serial.includes(token))
      for (const data of [
        ticket,
        await call('orders/history'),
        await call(path + '/pdf'),
        await api('orders/' + invoice),
        await api('audit'),
      ])
        assert(!JSON.stringify(data).includes(token))
    },
  )
  await t.test(
    'F63 wilayah dan mata uang Steam terkunci di invoice',
    async () => {
      const steam = ['STEAM-ID', 'STEAM-US']
      await config('steam-demo', 'Voucher game', steam, '10000', 400)
      const options = await config('steam-demo', 'Voucher game', steam)
      assert.equal(options.length, 2)
      for (const [region, currency] of [
        ['Indonesia', 'IDR'],
        ['Amerika Serikat', 'USD'],
      ]) {
        const option = options.find((c) => c.terms.includes(region))
        assert(option.label.includes(currency))
        assert(option.terms.includes(currency))
        const ticket = await create(option, {})
        assert(ticket.product.includes(option.label))
        assert(ticket.product.includes(option.terms))
        await pay(ticket.invoice)
        await simulate(ticket.invoice)
        assert(await worker.run())
        assert((await read(ticket.invoice)).actions.includes('REVEAL_VOUCHER'))
      }
    },
  )
  await t.test(
    'F64 bukti distribusi usang menghentikan penjualan, invoice lama tetap bisa dibuka',
    async () => {
      const [play] = await config('play-demo', 'Voucher aplikasi', ['PLAY-ID'])
      assert.match(play.terms, /Indonesia.*IDR.*30 hari/)
      const { invoice } = await create(play, {})
      await pay(invoice)
      await simulate(invoice)
      assert(await worker.run())
      const where = { id: play.skuId }
      const row = await db.sku.findUniqueOrThrow({ where })
      assert(row.spec.verifiedAt)
      const spec = {
        ...row.spec,
        verifiedAt: new Date(Date.now() - 86400001).toISOString(),
      }
      await db.sku.update({ where, data: { spec } })
      assert.equal(
        (await call('products/play-demo')).choices[0].available,
        false,
      )
      await create(play, {}, 409)
      const path = 'skus/' + play.skuId
      const off = await api(
        path,
        { version: row.version, active: false },
        200,
        'PATCH',
      )
      await api(path, { version: off.version, active: true }, 409, 'PATCH')
      assert((await read(invoice)).actions.includes('CONTACT_SUPPORT'))
      assert.match(
        (await call('orders/' + invoice + '/reveal', 200, {})).token,
        /^DEMO-/,
      )
      await api(
        path,
        {
          version: off.version,
          spec: { verified: true, verifiedAt: new Date().toISOString() },
        },
        400,
        'PATCH',
      )
      const renewed = await api(
        path,
        { version: off.version, spec: { verified: true } },
        200,
        'PATCH',
      )
      const active = await api(
        path,
        { version: renewed.version, active: true },
        200,
        'PATCH',
      )
      assert(active.available)
    },
  )
  await t.test(
    'F65 paket hiburan membedakan akun baru dan perpanjangan',
    async () => {
      const options = await config('film-demo', 'Voucher hiburan', [
        'FILM-TRIAL',
        'FILM-RENEW',
      ])
      const trial = options.find((c) => c.label.includes('Uji coba'))
      const renew = options.find((c) => c.label.includes('Perpanjangan'))
      assert.match(trial.terms, /Indonesia.*akun baru.*7 hari/)
      assert.match(renew.terms, /Indonesia.*akun aktif.*30 hari/)
      await create(trial, phone, 422)
      const ticket = await create(renew, {})
      assert(ticket.product.includes(renew.terms))
      await pay(ticket.invoice)
      await simulate(ticket.invoice)
      assert(await worker.run())
      assert.match(
        (await call('orders/' + ticket.invoice + '/reveal', 200, {})).token,
        /^DEMO-/,
      )
    },
  )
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
