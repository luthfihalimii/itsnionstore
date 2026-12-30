const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { execFileSync } = require('node:child_process')
const { generateSync } = require('otplib')
const { today } = require('../dist/modules/operations/reports')
const { Worker } = require('../dist/jobs/worker')
const digi = require('../dist/modules/fulfillment/digiflazz')
const { deliver, result } = require('../dist/modules/fulfillment/delivery')

module.exports = async (t, db, api, call, password) => {
  const email = 'bundle-admin@example.test'
  const secret = execFileSync(process.execPath, ['dist/admin.js'], {
    env: { ...process.env, ADMIN_EMAIL: email, ADMIN_PASSWORD: password },
  })
    .toString()
    .trim()
    .split(' ')
    .at(-1)
  await api('auth/login', { email, password, turnstileToken: 'valid' }, 201)
  await api('auth/mfa', { code: generateSync({ secret }) }, 201)
  const session = {}
  const visit = (path, status = 200, body, key) =>
    call(path, status, body, key, false, session, '192.0.2.2')
  await visit('guest-sessions/csrf')
  await visit('guest-sessions', 201, {})
  const worker = new Worker()
  const choices = await visit('products/bundle/options')
  const primary = choices.find((c) => c.operator === 'Seluler A' && !c.terms)
  const other = choices.find((c) => c.terms)
  const extra = {
    skuId: other.skuId,
    priceVersion: other.priceVersion,
    expectedTotal: other.total,
    phone: '081234561111',
  }
  const base = {
    skuId: primary.skuId,
    priceVersion: primary.priceVersion,
    expectedTotal: '25000',
    destination: { phone: '081200005555' },
    extra,
  }
  const create = (data, status = 201, key = randomUUID()) =>
    visit('orders', status, data, key)
  async function pay(invoice) {
    await visit('payments', 200, { invoice }, randomUUID())
    await visit('payments/simulate', 200, { invoice })
    await worker.run()
    await worker.run()
  }
  await t.test(
    'F57 alokasi, hasil ambigu, retry per referensi, refund parsial dan laporan',
    async () => {
      await api(
        'store/promos',
        {
          code: 'DUA101',
          skuId: primary.skuId,
          flash: false,
          discount: 101,
          minimum: 0,
          quota: 2,
          perGuest: 1,
          starts: '2020-01-01T00:00',
          ends: '2099-01-01T00:00',
        },
        201,
      )
      await create({ ...base, extra: { ...extra, phone: '081300000001' } }, 409)
      await create({ ...base, expectedTotal: '12500' }, 409)
      await create(
        { ...base, extra: { ...extra, priceVersion: extra.priceVersion + 1 } },
        409,
      )
      await create({ ...base, extra: { ...extra, total: 1 } }, 400)
      const input = { ...base, promoCode: 'DUA101', expectedTotal: '24899' }
      const attempt = randomUUID()
      const { invoice, lines } = await create(input, 201, attempt)
      assert.deepEqual(
        lines.map((l) => l.total),
        ['12399', '12500'],
      )
      assert.equal((await create(input, 200, attempt)).invoice, invoice)
      await create(
        { ...input, extra: { ...extra, phone: '081200001234' } },
        409,
        attempt,
      )
      const path = 'orders/' + invoice
      const order = await db.order.findUniqueOrThrow({
        where: { invoice },
        include: { lines: { orderBy: { position: 'asc' } }, reservation: true },
      })
      const [a, b] = order.lines
      assert.notEqual(a.ref, b.ref)
      assert.equal(a.fee + b.fee, order.fee)
      assert.equal(a.discount + b.discount, order.discount)
      assert.equal(a.maxCost + b.maxCost, order.reservation.amount)
      for (const line of order.lines)
        assert(line.total - line.maxCost - order.fee >= 1500n)
      assert.equal(digi.target(b), extra.phone)
      const send = digi.send,
        refs = []
      const success = await send(a, a.ref)
      const failure = { ...(await send(b, b.ref)), status: 'Gagal', rc: '02' }
      digi.send = async (_, ref) => {
        refs.push(ref)
        return ref === a.ref ? success : refs.length === 2 ? null : failure
      }
      const post = (url, body, status = 201, key = randomUUID()) =>
        api(url, body, status, 'POST', key)
      const debit = async () =>
        (await db.account.findUniqueOrThrow({ where: { id: 1 } })).debit
      const before = await debit()
      const resetEdition = () =>
        db.job.updateMany({
          where: { kind: 'edition:day:' + today() },
          data: { state: 'DONE' },
        })
      const checkEdition = async (at) => {
        const job = await db.job.findUniqueOrThrow({
          where: { kind: 'edition:day:' + today(at) },
        })
        assert.equal(job.state, 'QUEUED')
      }
      let request
      try {
        await pay(invoice)
        const pending = await api(path)
        assert.equal(pending.fulfillmentStatus, 'PROCESSING')
        assert.equal(
          (await db.reservation.findUnique({ where: { orderId: order.id } }))
            .amount,
          b.maxCost,
        )
        request = {
          receiptId: pending.receipts[0].id,
          verified: true,
          reason: 'Produk kedua gagal',
          channel: 'DOKU',
          password,
        }
        await post(path + '/refunds', request, 409)
        await db.delivery.update({
          where: { orderId: order.id },
          data: { lastSent: new Date(Date.now() - 61000) },
        })
        await db.job.update({
          where: { kind: 'send:' + order.id },
          data: { due: new Date(0) },
        })
        await resetEdition()
        await worker.run()
        const delivery = await db.delivery.findUniqueOrThrow({
          where: { orderId: order.id },
        })
        await checkEdition(delivery.finished)
        assert.deepEqual(refs, [a.ref, b.ref, b.ref])
        await deliver(order.id)
        assert.deepEqual(refs, [a.ref, b.ref, b.ref])
      } finally {
        digi.send = send
      }
      await db.$transaction(async (tx) => {
        await result(tx, success)
        await result(tx, failure)
      })
      assert.equal(await debit(), before + 10000n)
      const summary = await api(path)
      assert.equal(summary.fulfillmentStatus, 'PARTIAL')
      assert.equal(summary.receipts[0].refundable, '12500')
      assert.equal(summary.actualCost, '10000')
      const { paymentLabel } =
        await import('../../web/app/composables/store.ts')
      assert.equal(
        paymentLabel(await visit(path)),
        'Sebagian produk berhasil dikirim.',
      )
      const proof = await db.review.create({
        data: {
          identity: 'MISSING_RESULT:' + order.id + ':',
          reason: 'MISSING_RESULT',
          orderId: order.id,
          blocks: false,
          opened: new Date(),
        },
      })
      assert.match(
        paymentLabel(await visit(path)),
        /Sebagian.*Bukti masih diperiksa/,
      )
      assert(!JSON.stringify(summary).includes(extra.phone))
      assert.deepEqual(
        summary.lines.map((l) => l.status),
        ['SUCCESS', 'FAILED'],
      )
      assert.equal(
        summary.history.filter((h) => h.action === 'BUNDLE_SUCCESS').length,
        1,
      )
      const refund = await post(path + '/refunds', request)
      assert.equal(refund.amount, '12500')
      await post(path + '/refunds', request, 409)
      assert.equal(
        (await api('refunds')).find((r) => r.id === refund.id).amount,
        '12500',
      )
      await post('refunds/' + refund.id + '/start', { password })
      assert.match(
        paymentLabel(await visit(path)),
        /Refund sedang diproses.*Bukti masih diperiksa/,
      )
      const confirm = {
        password,
        returned: new Date().toISOString(),
        proof: 'bukti-komponen-uji',
      }
      const key = randomUUID()
      await resetEdition()
      for (let i = 0; i < 2; i++)
        assert.equal(
          (await post('refunds/' + refund.id + '/confirm', confirm, 201, key))
            .amount,
          '12500',
        )
      const refunded = await db.refund.findUniqueOrThrow({
        where: { id: refund.id },
      })
      await checkEdition(refunded.confirmed)
      const ticket = await visit(path)
      assert(!JSON.stringify(ticket).includes(extra.phone))
      assert.equal(ticket.refunds[0].amount, '12500')
      assert.equal(ticket.fulfillmentStatus, 'PARTIAL')
      assert.match(
        paymentLabel(ticket),
        /sudah dikembalikan.*Bukti masih diperiksa/,
      )
      await db.review.update({
        where: { id: proof.id },
        data: { resolved: new Date() },
      })
      assert.doesNotMatch(
        paymentLabel(await visit(path)),
        /Bukti masih diperiksa/,
      )
      assert.equal(
        await db.orderLine.count({ where: { refundId: refund.id } }),
        1,
      )
      assert((await visit(path + '/pdf')).includes('Terkirim sebagian'))
      const { totals } = await api('reports?category=Bundel')
      const stats = await api(
        'reports/contribution?detail=' + encodeURIComponent(a.supplierCode),
      )
      const delivered = stats.entries.filter((e) => e.invoice === invoice)
      assert.equal(delivered.length, 1)
      assert.equal(delivered[0].estimatedFee, '500')
      assert.equal(delivered[0].contribution, '1899')
      assert.deepEqual(
        [
          totals.receipts,
          totals.sales,
          totals.cost,
          totals.refunds,
          totals.contribution,
        ],
        ['24899', '12399', '10000', '12500', '1899'],
      )
    },
  )
  await t.test('F57 kedua komponen sukses hanya sekali', async () => {
    const ticket = await create(base)
    await pay(ticket.invoice)
    const path = 'orders/' + ticket.invoice
    const row = await visit(path)
    assert.equal(row.fulfillmentStatus, 'SUCCESS')
    assert.equal(row.resultAvailable, true)
    assert(row.lines.every((l) => l.status === 'SUCCESS'))
    await visit(path + '/repeat', 404)
    assert.equal((await api(path)).actualCost, '20000')
    assert.equal(await db.reservation.count({ where: { releasedAt: null } }), 0)
  })
  await t.test(
    'F57 biaya susulan hanya didebit sekali dan menghormati waktu sinkronisasi saldo',
    async () => {
      const { invoice } = await create(base)
      const {
        id,
        lines: [a, b],
      } = await db.order.findUniqueOrThrow({
        where: { invoice },
        include: { lines: { orderBy: { position: 'asc' } } },
      })
      const send = digi.send
      const first = await send(a, a.ref)
      const second = await send(b, b.ref)
      const account = () => db.account.findUniqueOrThrow({ where: { id: 1 } })
      const reservation = () =>
        db.reservation.findUniqueOrThrow({ where: { orderId: id } })
      const callback = (response) =>
        db.$transaction((tx) => result(tx, response))
      const before = await account()
      try {
        digi.send = async (...args) => ({
          ...(await send(...args)),
          price: undefined,
        })
        await pay(invoice)
      } finally {
        digi.send = send
      }
      const path = 'orders/' + invoice
      assert.equal((await api(path)).fulfillmentStatus, 'SUCCESS')
      assert.equal((await reservation()).amount, a.maxCost + b.maxCost)
      await callback({ ...first, price: 'invalid' })
      assert.equal((await account()).debit, before.debit)
      await Promise.all([callback(first), callback(first)])
      assert.equal((await account()).debit, before.debit + a.cost)
      assert.equal((await reservation()).amount, b.maxCost)
      assert.equal((await reservation()).releasedAt, null)
      assert.equal((await api(path)).actualCost, null)
      await db.account.update({
        where: { id: 1 },
        data: { observed: new Date() },
      })
      const { Editions } = require('../dist/modules/operations/editions')
      const editions = new Editions()
      await db.delivery.update({
        where: { orderId: id },
        data: { finished: new Date('2019-03-01T01:00:00Z') },
      })
      await callback(second)
      await callback(second)
      await editions.tick()
      const archive = await db.reportEdition.findMany({
        where: { startDay: '2019-03-01', endDay: '2019-03-01' },
      })
      assert.equal(archive.length, 1)
      assert.equal(archive[0].summary.cost, String(a.cost + b.cost))
      assert.equal((await account()).debit, before.debit + a.cost)
      assert.ok((await reservation()).releasedAt)
      const summary = await api(path)
      assert.equal(summary.actualCost, String(a.cost + b.cost))
      assert.equal(
        summary.history.filter((h) => h.action === 'BUNDLE_SUCCESS').length,
        2,
      )
      assert.equal(
        summary.history.filter((h) => h.action === 'DELIVERY_SUCCESS').length,
        1,
      )
      assert.equal(
        await db.orderLine.count({
          where: { orderId: id, debitPending: true },
        }),
        1,
      )
    },
  )
  await t.test(
    'F57 kedaluwarsa membatalkan kedua baris tanpa pengiriman',
    async () => {
      const { Expiry } = require('../dist/modules/orders/expire')
      const { invoice } = await create(base)
      const { id } = await db.order.update({
        where: { invoice },
        data: { expiresAt: new Date(Date.now() - 1000) },
      })
      await new Expiry().release()
      const order = await db.order.findUniqueOrThrow({
        where: { id },
        include: { lines: true, reservation: true, delivery: true },
      })
      assert.equal(order.paymentStatus, 'EXPIRED')
      assert.equal(order.lines.length, 2)
      assert(order.lines.every((line) => line.status === 'CANCELLED'))
      assert(order.reservation.releasedAt)
      assert.equal(order.delivery, null)
    },
  )
}
