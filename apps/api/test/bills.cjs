const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { Worker } = require('../dist/jobs/worker')
const { deliver } = require('../dist/modules/fulfillment/delivery')
const { send } = require('../dist/modules/fulfillment/digiflazz')

module.exports = async (t, db, api, call, password, mail) => {
  const worker = new Worker()
  async function session(ip) {
    const jar = {}
    const visit = (path, status, body, key) =>
      call(path, status, body, key, false, jar, ip)
    await visit('guest-sessions/csrf')
    await visit('guest-sessions', 201, {})
    return visit
  }
  const visit = await session('192.0.2.67')
  const other = await session('192.0.2.68')
  const { skus } = await api('skus')
  const choices = {}
  for (const [category, slug] of Object.entries({
    'PLN Pascabayar': 'pln-tagihan',
    PDAM: 'air-demo',
    BPJS: 'bpjs-demo',
    Internet: 'net-demo',
    Angsuran: 'kredit-demo',
  })) {
    const rows = skus.filter((s) => s.category === category)
    await api(
      'products',
      {
        category,
        slug,
        name: category,
        aliases: [],
        icon: 'T',
        sort: 20,
        guide: 'Gunakan nomor uji',
        mapping: 'ID',
        example: '1234567890',
        zone: '',
        choices: rows.map((s) => ({
          id: s.id,
          version: s.version,
          label: s.brand,
        })),
      },
      201,
    )
    for (const s of rows) {
      let version = s.version + 1
      for (const patch of [
        { spec: { verified: true } },
        { mode: 'RP', markup: '2500' },
        { active: true },
      ])
        await api(
          'skus/' + s.id,
          { version: version++, ...patch },
          200,
          'PATCH',
        )
    }
    choices[category] = (await visit('products/' + slug)).choices
  }
  const [pln] = choices['PLN Pascabayar']
  const number = '1234567890'
  const inquire = (item, customerId = number, status = 201) =>
    visit('bills/inquiry', status, { skuId: item.skuId, customerId })
  const order = async (item, customerId = number) => {
    const q = await inquire(item, customerId)
    assert.equal(
      BigInt(q.principal) + BigInt(q.penalty) + BigInt(q.serviceFee),
      BigInt(q.total),
    )
    return {
      skuId: item.skuId,
      destination: { customerId },
      priceVersion: q.priceVersion,
      expectedTotal: q.total,
      billProof: q.proof,
    }
  }
  const create = (input, status = 201, key = randomUUID()) =>
    visit('orders', status, input, key)
  const drain = async () => {
    const deadline = AbortSignal.timeout(15000)
    while (await worker.run()) deadline.throwIfAborted()
  }
  const pay = async (invoice, owner = visit) => {
    await owner('payments', 200, { invoice }, randomUUID())
    await owner('payments/simulate', 200, { invoice })
    await drain()
    return owner('orders/' + invoice)
  }
  await t.test(
    'F66 hasil cek terikat nomor dan harga, replay, pelunasan tunggal dan bukti',
    async () => {
      const input = await order(pln)
      await create({ ...input, billProof: undefined }, 409)
      await create({ ...input, destination: { customerId: '1234567891' } }, 409)
      await create({ ...input, expectedTotal: '1' }, 409)
      await create(
        { ...input, billProof: '1000000000000' + input.billProof.slice(13) },
        409,
      )
      await visit('bills/inquiry', 409, {
        skuId: pln.skuId,
        customerId: number,
        billProof: '1000000000000' + input.billProof.slice(13),
      })
      const key = randomUUID()
      const first = await create(input, 201, key)
      assert.equal((await create(input, 200, key)).invoice, first.invoice)
      assert.equal(first.bill.receipt, null)
      const ticket = await pay(first.invoice)
      assert.match(ticket.bill.receipt, /^LUNAS-/)
      assert.match(ticket.bill.period, /^\d{4}-\d\d$/)
      assert.match((await inquire(pln, number, 409)).message, /sudah dibayar/)
      await create(input, 409)
      await other('orders/' + first.invoice, 404)
      await visit('orders/' + first.invoice + '/repeat', 404)
      const pdf = await visit('orders/' + first.invoice + '/pdf')
      assert(pdf.includes(ticket.bill.receipt))
      assert(!pdf.includes(number))
      const row = await db.order.findUniqueOrThrow({
        where: { invoice: first.invoice },
      })
      await assert.rejects(send(row, randomUUID()), /prabayar/)
      await deliver(row.id)
      assert.equal(
        await db.audit.count({
          where: { target: row.id, action: 'BILL_SUBMITTED' },
        }),
        1,
      )
    },
  )
  await t.test(
    'F66 pembayaran tepat waktu tetap dilunasi saat worker terlambat',
    async () => {
      const { invoice } = await create(await order(pln, '1234567898'))
      process.env.DELIVERY_PAUSED = 'true'
      try {
        const paid = await pay(invoice)
        assert.equal(paid.paymentStatus, 'PAID')
        assert.equal(paid.fulfillmentStatus, 'QUEUED')
      } finally {
        process.env.DELIVERY_PAUSED = 'false'
      }
      const deadline = new Date()
      await db.order.update({
        where: { invoice },
        data: { expiresAt: deadline, billExpiresAt: deadline },
      })
      await drain()
      const late = await visit('orders/' + invoice)
      assert.equal(late.caseStatus, 'NONE')
      assert.match(late.bill.receipt, /^LUNAS-/)
    },
  )
  await t.test(
    'F66 perubahan sebelum bayar diblokir, sesudah bayar ditahan sampai cek manual',
    async () => {
      const before = await create(await order(pln, '1234567005'))
      assert.equal(
        (
          await visit(
            'payments',
            409,
            { invoice: before.invoice },
            randomUUID(),
          )
        ).code,
        'BILL_CHANGED',
      )
      const { Expiry } = require('../dist/modules/orders/expire')
      await new Expiry().release()
      assert.equal(
        (await visit('orders/' + before.invoice)).paymentStatus,
        'EXPIRED',
      )
      const revised = await order(pln, '1234567005')
      assert.equal(revised.expectedTotal, '13500')
      const confirmed = await pay((await create(revised)).invoice)
      assert.equal(confirmed.bill.principal, '11000')
      assert(confirmed.bill.receipt)
      const after = await create(await order(pln, '1234567006'))
      const ticket = await pay(after.invoice)
      assert.equal(ticket.paymentStatus, 'PAID')
      assert.equal(ticket.caseStatus, 'OPEN')
      assert.equal(ticket.bill.receipt, null)
      const row = await db.order.findUniqueOrThrow({
        where: { invoice: after.invoice },
        include: { reservation: true },
      })
      assert.equal(row.reservation.releasedAt, null)
      assert.equal(
        await db.audit.count({
          where: { target: row.id, action: 'BILL_SUBMITTED' },
        }),
        0,
      )
      await db.delivery.update({
        where: { orderId: row.id },
        data: { lastSent: new Date(Date.now() - 61000) },
      })
      await api(
        'orders/' + after.invoice + '/check',
        { note: 'Cek status pelunasan' },
        202,
      )
      await drain()
      assert.equal(
        (await visit('orders/' + after.invoice)).fulfillmentStatus,
        'FAILED',
      )
      assert.match(
        (await inquire(pln, '1234567006', 409)).message,
        /pengembalian dana/,
      )
      const post = (path, fields = {}) =>
        api(path, { password, ...fields }, 201, 'POST', randomUUID())
      const receipt = await db.receipt.findFirstOrThrow({
        where: { orderId: row.id, primary: true },
      })
      const refund = await post('orders/' + after.invoice + '/refunds', {
        verified: true,
        reason: 'Tidak ada pelunasan',
        channel: 'DOKU',
        receiptId: receipt.id,
      })
      assert.equal(refund.amount, after.total)
      await post('refunds/' + refund.id + '/start')
      await post('refunds/' + refund.id + '/confirm', {
        returned: new Date().toISOString(),
        proof: 'Bukti simulasi',
      })
      const revisedAfter = await order(pln, '1234567006')
      assert.equal(revisedAfter.expectedTotal, '13500')
      assert((await pay((await create(revisedAfter)).invoice)).bill.receipt)
    },
  )
  await t.test(
    'F67 nomor sama di dua daerah, biaya dan penyedia sesuai bukti',
    async () => {
      const [a, b] = choices.PDAM
      const input = await order(a)
      await create({ ...input, skuId: b.skuId, expectedTotal: b.total }, 409)
      for (const item of [a, b]) {
        const ticket = await pay((await create(await order(item))).invoice)
        assert(ticket.product.includes(item.provider))
        assert(ticket.product.includes(item.group))
        assert(ticket.bill.receipt)
        assert.equal(ticket.bill.penalty, item === a ? '500' : '0')
      }
    },
  )
  await t.test(
    'F68 jenis BPJS, kegagalan berbeda dan privasi anggota',
    async () => {
      const [bpjs] = choices.BPJS
      for (const [i, reason] of [
        /tidak ditemukan/,
        /sudah dibayar/,
        /sibuk/,
      ].entries())
        assert.match(
          (await inquire(bpjs, '123456700' + (i + 1), 422)).message,
          reason,
        )
      const ticket = await pay((await create(await order(bpjs))).invoice)
      assert(ticket.bill.receipt)
      for (const value of [
        ticket,
        await visit('orders/history?category=BPJS'),
        await api('orders/' + ticket.invoice),
        await visit('orders/' + ticket.invoice + '/pdf'),
      ])
        assert(!JSON.stringify(value).includes(number))
    },
  )
  await t.test(
    'F69 kunci penyedia dan periode lintas sesi bersamaan',
    async () => {
      const [a, b] = choices.Internet
      const input = await order(a)
      await create({ ...input, skuId: b.skuId }, 409)
      const results = await Promise.all(
        [visit, other].map((v) => v('orders', [201, 409], input, randomUUID())),
      )
      assert.deepEqual(results.map((r) => r.status).sort(), [201, 409])
      const i = results.findIndex((r) => r.status === 201)
      const invoice = results[i].invoice
      const owner = [visit, other][i]
      assert((await pay(invoice, owner)).bill.receipt)
      assert((await inquire(b)).proof)
    },
  )
  await t.test(
    'F70 kontrak belum pasti ditolak, gangguan diperiksa sekali dengan referensi semula',
    async () => {
      const [item] = choices.Angsuran
      await inquire(item, '1234567004', 422)
      const ticket = await pay(
        (await create(await order(item, '1234567007'))).invoice,
      )
      assert.equal(ticket.caseStatus, 'OPEN')
      assert.equal(ticket.bill.receipt, null)
      const row = await db.order.findUniqueOrThrow({
        where: { invoice: ticket.invoice },
        include: { delivery: true },
      })
      const where = { orderId: row.id }
      await db.delivery.update({
        where,
        data: { lastSent: new Date(Date.now() - 61000) },
      })
      await deliver(row.id)
      assert.equal((await db.delivery.findUniqueOrThrow({ where })).checks, 0)
      await api(
        'orders/' + ticket.invoice + '/check',
        { note: 'Cek bukti supplier' },
        202,
      )
      await drain()
      const done = await visit('orders/' + ticket.invoice)
      assert.equal(done.caseStatus, 'NONE')
      assert.equal(done.bill.receipt, 'LUNAS-' + row.delivery.ref.toUpperCase())
      assert.equal(
        await db.audit.count({
          where: { target: row.id, action: 'BILL_SUBMITTED' },
        }),
        1,
      )
    },
  )
  await t.test(
    'F66 poin dan promo memakai nominal tagihan revisi saat reservasi',
    async () => {
      const { skuId } = pln
      await api(
        'skus/' + skuId,
        { version: pln.priceVersion, mode: 'PERCENT', markup: '2500' },
        200,
        'PATCH',
      )
      const billNumber = '1234568005'
      const first = await create(await order(pln, billNumber))
      await visit('payments', 409, { invoice: first.invoice }, randomUUID())
      const { Expiry } = require('../dist/modules/orders/expire')
      await new Expiry().release()
      const revised = await order(pln, billNumber)
      assert.equal(revised.expectedTotal, '13750')
      const member = await session('192.0.2.69')
      const email = 'bill@example.test'
      const secret = randomUUID()
      await member('customer/register', 201, { email })
      const code = mail.at(-1).content.match(/[a-f0-9]{32}/)[0]
      await member('customer/verify', 201, { code, password: secret })
      await member('customer/login', 201, { email, password: secret })
      const { id: accountId } = await member('customer')
      const { policy } = await api('loyalty')
      await api(
        'loyalty/policy',
        { ...policy, enabled: true, pointsBps: 400, redeemCap: 5000 },
        201,
      )
      const loyaltyVersion = policy.version + 1
      try {
        // Earn 500 points twice so the margin, not the balance, limits redemption.
        for (const id of ['1234568100', '1234568101']) {
          const input = await order(pln, id)
          const row = await member(
            'orders',
            201,
            { ...input, accountId, loyaltyVersion },
            randomUUID(),
          )
          assert.equal((await pay(row.invoice, member)).points, '500')
        }
        const context = { skuId, billNumber, billProof: revised.billProof }
        const path = 'customer/loyalty/quote'
        const q = await member(path, 201, { ...context, accountId })
        assert.equal(q.discounts.points, '750')
        await member(path, 409, { accountId, skuId })
        await member(path, 409, {
          ...context,
          accountId,
          billNumber: '1234568008',
        })
        await api(
          'store/promos',
          {
            code: 'AIR100',
            skuId,
            flash: false,
            discount: 100,
            minimum: 1000,
            quota: 1,
            perGuest: 1,
            starts: '2020-01-01T00:00',
            ends: '2099-01-01T00:00',
          },
          201,
        )
        const promo = { ...context, code: 'AIR100' }
        assert.equal((await visit('promo-quote', 201, promo)).total, '13650')
        await visit('promo-quote', 409, { ...promo, billProof: undefined })
        const redeem = {
          ...revised,
          accountId,
          loyaltyVersion: q.version,
          benefit: 'points',
        }
        const stale = await member(
          'orders',
          409,
          { ...redeem, expectedTotal: '13250' },
          randomUUID(),
        )
        assert.equal(stale.code, 'PRICE_CHANGED')
        const ticket = await member(
          'orders',
          201,
          { ...redeem, expectedTotal: '13000' },
          randomUUID(),
        )
        assert.equal(ticket.discount, q.discounts.points)
        assert.equal((await pay(ticket.invoice, member)).total, '13000')
      } finally {
        await api('loyalty/policy', { ...policy, version: loyaltyVersion }, 201)
      }
    },
  )
}
