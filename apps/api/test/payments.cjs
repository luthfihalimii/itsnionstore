const assert = require('node:assert/strict')
const { randomUUID, createHmac, createHash } = require('node:crypto')
const { Worker } = require('../dist/jobs/worker')
const doku = require('../dist/modules/payments/doku')
const digi = require('../dist/modules/fulfillment/digiflazz')
const { deliver } = require('../dist/modules/fulfillment/delivery')
const { reconcile } = require('../dist/modules/payments/receipts')
module.exports = async function payments(
  t,
  db,
  root,
  call,
  input,
  api,
  password,
) {
  const worker = new Worker()
  const make = () => call('orders', 201, input, randomUUID())
  const pay = (invoice, key = randomUUID(), status = 200) =>
    call('payments', status, { invoice }, key)
  async function hook(provider, payload, bad = false) {
    const path = '/api/v1/webhooks/' + provider
    const body = JSON.stringify(payload, null, 1)
    const headers = { 'content-type': 'application/json' }
    if (provider === 'doku') {
      const id = randomUUID(),
        date = new Date().toISOString()
      const digest = createHash('sha256').update(body).digest('base64')
      const sign = [
        'Client-Id:fixture',
        'Request-Id:' + id,
        'Request-Timestamp:' + date,
        'Request-Target:' + path,
        'Digest:' + digest,
      ].join('\n')
      Object.assign(headers, {
        'client-id': 'fixture',
        'request-id': id,
        'request-timestamp': date,
        signature:
          'HMACSHA256=' +
          createHmac('sha256', doku.secret(provider))
            .update(sign)
            .digest('base64'),
      })
    } else
      Object.assign(headers, {
        'x-digiflazz-event': 'update',
        'user-agent': 'Digiflazz-Hookshot',
        'x-hub-signature':
          'sha1=' +
          createHmac('sha1', doku.secret(provider)).update(body).digest('hex'),
      })
    const res = await fetch(new URL(path, root), {
      method: 'POST',
      headers,
      body: bad ? body + ' ' : body,
    })
    assert.equal(res.status, bad ? 403 : 200)
  }
  const payment = (invoice, value = '24500', status = 'SUCCESS') => ({
    order: { invoice_number: invoice, currency: 'IDR', amount: value },
    service: { id: 'QRIS' },
    channel: { id: 'QRIS_DOKU' },
    transaction: { date: new Date().toISOString(), status },
    emoney_payment: { approval_code: randomUUID() },
  })
  const read = (invoice) => call('orders/' + invoice)
  const order = (invoice) => db.order.findUniqueOrThrow({ where: { invoice } })
  const process = async () => assert.equal(await worker.run(), true)
  const balance = await db.account.findUniqueOrThrow({ where: { id: 1 } })
  await db.account.update({ where: { id: 1 }, data: { balance: 1000000 } })
  const originalCreate = doku.createSession,
    originalSend = digi.send
  const env = global.process.env
  env.OPEN_PER_GUEST = '20'
  env.OPEN_PER_DESTINATION = '20'
  const visit = { id: randomUUID(), code: 'uji-atribusi' }
  await t.test(
    'F60 hanya menerima kampanye terdaftar, deduplikasi kunjungan dan pilihan',
    async () => {
      assert.equal((await call('campaign-visits', 201, visit)).accepted, false)
      await api('store/campaigns', { code: visit.code }, 201)
      await api('store/campaigns', { code: visit.code }, 409)
      await api('store/campaigns', { code: 'buyer@example.test' }, 400)
      await api(
        'reports/campaigns?from=2026-01-01&to=2026-06-01',
        undefined,
        400,
      )
      await call('campaign-visits', 400, {
        ...visit,
        url: 'https://example.test/?token=abc',
      })
      await call('campaign-visits', 400, { ...visit, skuId: randomUUID() })
      for (const body of [visit, { ...visit, skuId: input.skuId }, visit])
        assert((await call('campaign-visits', 201, body)).accepted)
      const row = (await api('reports/campaigns')).find(
        (r) => r.code === visit.code,
      )
      assert.deepEqual([row.visits, row.selected, row.invoices], [1, 1, 0])
      const old = { id: randomUUID(), code: visit.code }
      await db.campaignVisit.create({
        data: { ...old, createdAt: new Date(Date.now() - 31 * 60000) },
      })
      assert.equal((await call('campaign-visits', 201, old)).accepted, false)
    },
  )
  let first, attempt, success
  await t.test('F14 P04 sesi tunggal, URL privat dan timeout', async () => {
    first = (
      await call('orders', 201, { ...input, visitId: visit.id }, randomUUID())
    ).invoice
    attempt = randomUUID()
    const [a, b] = await Promise.all([
      pay(first, attempt, [200, 202]),
      pay(first, attempt, [200, 202]),
    ])
    assert.ok(a.url || b.url)
    assert.equal((await pay(first)).url, a.url || b.url)
    assert.equal(await db.payment.count(), 1)
    try {
      env.DOKU_SANDBOX = 'true'
      await call('payments/simulate', 404, { invoice: first })
    } finally {
      env.DOKU_SANDBOX = 'false'
    }
    assert.equal((await read(first)).url, undefined)
    assert.throws(() => doku.safeUrl('https://example.org/', first))
    const second = (await make()).invoice
    await pay(second, attempt, 409)
    let calls = 0
    doku.createSession = async () => {
      calls++
      throw Error('timeout')
    }
    try {
      assert.equal(
        (await pay(second, randomUUID(), 202)).code,
        'PAYMENT_VERIFYING',
      )
      await pay(second, randomUUID(), 202)
      assert.equal(calls, 1)
      assert.equal((await read(second)).verifying, true)
    } finally {
      doku.createSession = originalCreate
    }
  })
  await t.test(
    'F15 F16 P04 P05 webhook mentah, gagal sementara, notifikasi ganda',
    async () => {
      success = payment(first)
      await hook('doku', success, true)
      assert.equal(await db.providerEvent.count(), 0)
      await hook('doku', payment(first, '24500', 'FAILED'))
      await process()
      assert.equal((await read(first)).paymentStatus, 'PENDING')
      await Promise.all([hook('doku', success), hook('doku', success)])
      assert.equal(await db.receipt.count(), 0)
      await process()
      assert.equal((await read(first)).fulfillmentStatus, 'QUEUED')
      assert.equal(await db.receipt.count(), 1)
    },
  )
  await t.test(
    'F17 F19 F20 P05 P06 satu pengiriman dan dana tambahan',
    async () => {
      await Promise.all([worker.run(), worker.run()])
      const ticket = await read(first)
      assert.equal(ticket.fulfillmentStatus, 'SUCCESS')
      assert.ok(ticket.reference)
      assert.equal(await db.delivery.count(), 1)
      await pay(first, randomUUID(), 409)
      success.emoney_payment.approval_code += ' '
      await hook('doku', success)
      await process()
      assert.equal(await db.receipt.count(), 1)
      await hook('doku', payment(first))
      await process()
      const extra = await read(first)
      assert.deepEqual(extra.additionalPayments, ['24500'])
      assert.equal(extra.caseStatus, 'NONE')
      assert.equal(extra.fulfillmentStatus, 'SUCCESS')
      const row = (await api('reports/campaigns')).find(
        (r) => r.code === visit.code,
      )
      assert.deepEqual(
        [row.invoices, row.paid, row.delivered, row.sales, row.contribution],
        [1, 1, 1, '24500', '2000'],
      )
      assert(
        !JSON.stringify(row).includes(first) &&
          !JSON.stringify(row).includes(visit.id),
      )
      assert.equal(await db.delivery.count(), 1)
    },
  )
  await t.test(
    'F15 F16 P07 selisih, dana terlambat, tanpa pasangan',
    async () => {
      const { invoice } = await make()
      await pay(invoice)
      await hook('doku', payment(invoice, '5000'))
      await process()
      assert.equal((await read(invoice)).caseStatus, 'OPEN')
      assert.ok(!(await read(invoice)).actions.includes('RESUME'))
      await hook('doku', payment('MISSING'))
      await process()
      assert.equal(await db.receipt.count({ where: { orderId: null } }), 1)
      const late = (await make()).invoice
      await pay(late)
      const o = await db.order.update({
        where: { invoice: late },
        data: {
          paymentStartedAt: new Date(Date.now() - 120000),
          expiresAt: new Date(Date.now() - 30000),
        },
      })
      await reconcile(o.id)
      assert.equal((await read(late)).paymentStatus, 'EXPIRED')
      await hook('doku', payment(late))
      await process()
      const held = await read(late)
      assert.equal(held.caseStatus, 'OPEN')
      assert.equal(held.fulfillmentStatus, 'CANCELLED')
      assert.ok(!held.actions.includes('NEW_ORDER'))
    },
  )
  async function queued() {
    const { invoice } = await make()
    await pay(invoice)
    await hook('doku', payment(invoice))
    await process()
    return order(invoice)
  }
  await t.test(
    'F17 F18 P05 P07 timeout, referensi sama, callback mendahului respons',
    async () => {
      const o = await queued()
      let ref
      digi.send = async (_, id) => {
        ref = id
        throw Error('timeout')
      }
      try {
        await process()
        assert.equal((await read(o.invoice)).fulfillmentStatus, 'PROCESSING')
        assert.ok((await deliver(o.id)) > new Date())
        await db.delivery.update({
          where: { orderId: o.id },
          data: { lastSent: new Date(Date.now() - 61000) },
        })
        digi.send = async (order, id) => {
          assert.equal(id, ref)
          const data = await originalSend(order, id)
          await hook('digiflazz', { data }, true)
          await hook('digiflazz', { data })
          await process()
          return { ...data, status: 'Pending', rc: '03' }
        }
        await deliver(o.id)
        assert.equal((await read(o.invoice)).fulfillmentStatus, 'SUCCESS')
      } finally {
        digi.send = originalSend
      }
    },
  )
  await t.test('F18 F20 P07 hasil wajib kosong dan batas 24 jam', async () => {
    const o = await queued()
    digi.send = async (...args) => ({
      ...(await originalSend(...args)),
      sn: '',
    })
    try {
      await process()
    } finally {
      digi.send = originalSend
    }
    const missing = await read(o.invoice)
    assert.equal(missing.caseStatus, 'OPEN')
    assert.equal(missing.fulfillmentStatus, 'SUCCESS')
    assert.equal(missing.resultAvailable, false)
    const old = await queued()
    digi.send = async () => null
    try {
      await process()
    } finally {
      digi.send = originalSend
    }
    await db.delivery.update({
      where: { orderId: old.id },
      data: { started: new Date(Date.now() - 86401000) },
    })
    await deliver(old.id)
    assert.equal((await read(old.invoice)).caseStatus, 'OPEN')
    assert.equal((await read(old.invoice)).fulfillmentStatus, 'PROCESSING')
  })
  await t.test(
    'F16 F17 P04 P05 status sukses menahan tombol hingga webhook, gagal final',
    async () => {
      const { invoice } = await make()
      await pay(invoice)
      const o = await db.order.update({
        where: { invoice },
        data: { paymentStartedAt: new Date(Date.now() - 61000) },
      })
      const check = doku.check
      const success = payment(invoice)
      doku.check = async () => success
      try {
        await reconcile(o.id)
      } finally {
        doku.check = check
      }
      const held = await read(invoice)
      assert.equal(held.caseStatus, 'OPEN')
      assert.equal(held.paymentStatus, 'PENDING')
      const waiting = await db.review.findFirstOrThrow({
        where: { orderId: o.id, reason: 'WAITING_NOTIFICATION' },
      })
      const path = 'cases/' + waiting.id
      const note = { assignee: 'Admin', note: 'Cek mutasi', version: 1 }
      await api(path, note, 200, 'PATCH')
      await api(
        path,
        { ...note, version: 2, summary: 'Selesai', proof: 'Bukti cek status' },
        409,
        'PATCH',
      )
      assert(!(await read(invoice)).actions.includes('RESUME'))
      await pay(invoice, randomUUID(), 409)
      await hook('doku', success)
      await process()
      assert.equal((await read(invoice)).fulfillmentStatus, 'QUEUED')
      digi.send = async (...args) => ({
        ...(await originalSend(...args)),
        status: 'Gagal',
        rc: '02',
        sn: '',
      })
      try {
        await process()
      } finally {
        digi.send = originalSend
      }
      assert.equal((await read(invoice)).fulfillmentStatus, 'FAILED')
      assert.ok(
        (await db.reservation.findUnique({ where: { orderId: o.id } }))
          .releasedAt,
      )
    },
  )
  await t.test(
    'F18 F23 P07 eskalasi 15 menit dan sukses terlambat',
    async () => {
      const o = await queued()
      digi.send = async () => null
      try {
        await process()
      } finally {
        digi.send = originalSend
      }
      // F87: the first worker disappeared after sending, before releasing its lease.
      const expired = new Date(Date.now() - 91000)
      const initial = await db.delivery.update({
        where: { orderId: o.id },
        data: { lastSent: expired },
      })
      await db.job.update({
        where: { kind: 'send:' + o.id },
        data: {
          state: 'RUNNING',
          lease: randomUUID(),
          due: expired,
          until: expired,
        },
      })
      const refs = []
      digi.send = async (_, ref) => {
        refs.push(ref)
        return null
      }
      try {
        await new Worker().run()
      } finally {
        digi.send = originalSend
      }
      assert.deepEqual(refs, [initial.ref])
      const delivery = await db.delivery.update({
        where: { orderId: o.id },
        data: { started: new Date(Date.now() - 901000) },
      })
      await deliver(o.id)
      assert.equal((await read(o.invoice)).caseStatus, 'OPEN')
      const check = (status) =>
        api(
          'orders/' + o.invoice + '/check',
          { note: 'Cek melalui admin' },
          status,
        )
      await check(429)
      await db.delivery.update({
        where: { orderId: o.id },
        data: { lastSent: new Date(Date.now() - 121000) },
      })
      await db.job.update({
        where: { kind: 'send:' + o.id },
        data: { state: 'DONE' },
      })
      await check(202)
      let ref
      digi.send = async (_, id) => {
        ref = id
        return null
      }
      try {
        await process()
      } finally {
        digi.send = originalSend
      }
      assert.equal(ref, delivery.ref)
      await check(429)
      await hook('digiflazz', { data: await originalSend(o, delivery.ref) })
      await process()
      const end = await read(o.invoice)
      assert.equal(end.caseStatus, 'NONE')
      assert.equal(end.fulfillmentStatus, 'SUCCESS')
    },
  )
  await t.test(
    'G.2 beli lagi hanya untuk pemilik dan tidak membuat invoice ganda',
    async () => {
      await call('orders/' + first + '/repeat', 404, undefined, undefined, true)
      const repeat = await call('orders/' + first + '/repeat')
      assert.equal(repeat.skuId, input.skuId)
      const body = { ...input, destination: undefined, repeatInvoice: first }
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
      assert.ok(stranger['__Host-guest'])
      await call(
        'orders/' + first + '/repeat',
        404,
        undefined,
        undefined,
        false,
        stranger,
      )
      await call('orders', 404, body, randomUUID(), false, stranger)
      const key = randomUUID()
      const attempts = await Promise.all(
        [1, 2].map(() => call('orders', [201, 200], body, key)),
      )
      assert.equal(attempts[0].invoice, attempts[1].invoice)
      assert.notEqual(attempts[0].invoice, first)
      const next = await order(attempts[0].invoice)
      assert.equal(next.destinationHash, (await order(first)).destinationHash)
      await db.order.update({
        where: { id: next.id },
        data: { expiresAt: new Date(0) },
      })
      const { Expiry } = require('../dist/modules/orders/expire')
      await new Expiry().release()
    },
  )
  await t.test(
    'F81 pilihan manual, versi, isolasi supplier dan cek referensi lama',
    async (ctx) => {
      const nusa = require('../dist/modules/fulfillment/nusa')
      const where = { code: 'GAME170' }
      const sku = await db.sku.update({
        where,
        data: { active: true, markup: 2500 },
      })
      const pick = (provider, version, enableOther = false, status = 200) =>
        api('catalog/supplier', { provider, version, enableOther }, status)
      await pick('unknown', sku.version, false, 400)
      env.DOKU_SANDBOX = 'true'
      try {
        await pick('nusademo', sku.version, false, 400)
      } finally {
        env.DOKU_SANDBOX = 'false'
      }
      const offer = { skuId_provider: { skuId: sku.id, provider: 'nusademo' } }
      const overview = () => api('reports/supplier-overview')
      const aged = await db.delivery.findFirstOrThrow({
        where: {
          finished: null,
          started: { lt: new Date(Date.now() - 86400000) },
          order: { supplier: 'digiflazz' },
        },
      })
      const before = (await overview()).providers.find(
        (p) => p.provider === 'digiflazz',
      )
      assert.equal(before.status, 'Perlu verifikasi')
      // Isolate the offer tests from F18's unresolved delivery.
      const setStart = (started) =>
        db.delivery.update({
          where: { orderId: aged.orderId },
          data: { started },
        })
      ctx.after(() => setStart(aged.started))
      await setStart(new Date(Date.now() - 60000))
      const summary = await overview()
      assert.equal(
        summary.providers.find((p) => p.provider === 'digiflazz').stats.pending,
        (before.stats?.pending ?? 0) + 1,
      )
      assert.equal(summary.recommended, 'nusademo')
      const alternate = summary.offers.find((o) => o.provider === 'nusademo')
      assert.equal(alternate.contribution, '3000')
      assert.equal(alternate.history[0].cost, '32000')
      const account = await db.account.findUniqueOrThrow({
        where: { supplier: 'nusademo' },
      })
      const updateWallet = (data) =>
        db.account.update({ where: { supplier: 'nusademo' }, data })
      await updateWallet({ catalogAt: new Date(0) })
      assert.equal((await overview()).recommended, 'digiflazz')
      await updateWallet({ catalogAt: account.catalogAt, enabled: false })
      assert.equal(
        (await overview()).providers.find((p) => p.provider === 'nusademo')
          .status,
        'Dihentikan sementara',
      )
      await updateWallet({ enabled: true })
      await db.supplierOffer.update({ where: offer, data: { bonus: 1 } })
      assert.equal((await overview()).recommended, null)
      await db.supplierOffer.update({
        where: offer,
        data: { bonus: 0, region: 'SG' },
      })
      assert.equal((await overview()).recommended, null)
      await pick('nusademo', sku.version, false, 409)
      await db.supplierOffer.update({ where: offer, data: { region: 'ID' } })
      await db.supplierPrice.create({
        data: {
          provider: 'nusademo',
          code: 'NUSA-170-ID',
          cost: 28000,
          at: new Date(),
        },
      })
      assert.equal((await overview()).recommended, 'digiflazz')
      const { version } = await pick('nusademo', sku.version)
      await pick('digiflazz', sku.version, false, 409)
      const { Scheduler } = require('../dist/modules/catalog/sync')
      const sync = await api('catalog/sync', {}, 202)
      await new Scheduler().work('catalog')
      assert.equal((await api('catalog/sync/' + sync.id)).state, 'DONE')
      const updated = (await overview()).offers.find(
        (o) => o.provider === 'nusademo',
      )
      assert.equal(updated.spike, true)
      assert.deepEqual(
        updated.history.map((h) => h.cost),
        ['32000', '28000', '32000'],
      )
      const catalog = await api('skus')
      const publicProduct = await call('products/arena')
      const publicChoice = publicProduct.choices.find((c) => c.skuId === sku.id)
      assert.equal(publicChoice.singleOnly, true)
      assert.equal(publicChoice.total, '34500')
      assert.ok(!JSON.stringify(publicProduct).includes('nusademo'))
      assert.equal(
        catalog.offers.find((o) => o.provider === 'digiflazz').enabled,
        false,
      )
      assert.equal(catalog.skus.find((o) => o.id === sku.id).available, true)
      const input170 = {
        ...input,
        skuId: sku.id,
        priceVersion: version,
        expectedTotal: '34500',
      }
      // Keep this pilot's traffic separate from the other checkout scenarios.
      const checkout = (status, body = input170) =>
        call(
          'orders',
          status,
          body,
          randomUUID(),
          false,
          undefined,
          '192.0.2.81',
        )
      await checkout(409, { ...input170, priceVersion: sku.version })
      const change = (enabled, version, status = 200) =>
        api(
          'catalog/availability',
          { provider: 'nusademo', enabled, version },
          status,
          'PATCH',
        )
      const initial = await api('balance')
      assert.equal(initial.secondary.balance, '40000')
      const origin = env.WEB_ORIGIN
      try {
        env.WEB_ORIGIN = 'https://staging.example.test'
        const { adapterFor } = require('../dist/modules/fulfillment/adapters')
        assert.equal(adapterFor('nusademo'), null)
        const remote = await api('skus')
        assert.equal(remote.balance.secondary, null)
        assert.deepEqual(remote.offers, [])
        assert.equal(remote.skus.find((s) => s.id === sku.id).available, false)
        await pick('nusademo', version, false, 400)
        await change(false, initial.secondary.version, 400)
        await api(
          'catalog/demo-credit',
          { version: initial.secondary.version },
          400,
        )
        await checkout(409)
      } finally {
        env.WEB_ORIGIN = origin
      }
      const disabled = await change(false, initial.secondary.version)
      await change(true, initial.secondary.version, 409)
      await checkout(409)
      assert.equal(
        (await api('skus')).skus.find((item) => item.id === input.skuId)
          .available,
        true,
      )
      const enabled = await change(true, disabled.version)
      const attempts = await Promise.all([1, 2].map(() => checkout([201, 409])))
      assert.deepEqual(attempts.map((a) => a.status).sort(), [201, 409])
      const { invoice } = attempts.find((a) => a.status === 201)
      const reserved = await api('balance')
      assert.equal(reserved.secondary.reserved, '32500')
      assert.equal(reserved.secondary.effective, '7500')
      assert.equal(reserved.effective, initial.effective)
      assert.equal(reserved.reserved, initial.reserved)
      const o = await order(invoice)
      assert.equal(o.supplier, 'nusademo')
      assert.equal(o.offerCode, 'NUSA-170-ID')
      await pay(invoice)
      await hook('doku', payment(invoice, '34500'))
      await process()
      assert.equal(
        (await db.job.findUniqueOrThrow({ where: { kind: 'send:' + o.id } }))
          .provider,
        'nusademo',
      )
      const send = nusa.send
      let ref
      try {
        nusa.send = async (_, id) => {
          ref = id
          throw Error('timeout')
        }
        await process()
        assert.ok(ref)
        assert.equal((await read(invoice)).fulfillmentStatus, 'PROCESSING')
        const paused = await change(false, enabled.version)
        const next = await pick('digiflazz', version)
        await db.delivery.update({
          where: { orderId: o.id },
          data: { lastSent: new Date(Date.now() - 61000) },
        })
        nusa.send = async (snapshot, id) => {
          assert.equal(id, ref)
          return send(snapshot, id)
        }
        await deliver(o.id)
        const detail = await api('orders/' + invoice)
        assert.equal(detail.supplierName, 'Nusa Demo')
        assert.equal(detail.actualCost, '32000')
        await deliver(o.id)
        const finished = await api('balance')
        assert.equal(finished.debit, initial.debit)
        assert.equal(finished.secondary.reserved, '0')
        assert.equal(finished.secondary.debit, '32000')
        assert.equal(finished.secondary.effective, '8000')
        const refresh = async () => {
          await db.job.update({
            where: { kind: 'balance:nusademo' },
            data: { due: new Date(0) },
          })
          await new Scheduler().work('balance:nusademo')
        }
        await refresh()
        await refresh()
        const settled = await api('balance')
        assert.equal(settled.secondary.debit, '0')
        assert.equal(settled.secondary.balance, '8000')
        assert.equal(settled.secondary.enabled, false)
        assert.equal(settled.debit, initial.debit)
        assert.equal(settled.effective, initial.effective)
        const credit = await change(true, paused.version)
        await api('catalog/demo-credit', credit)
        await api('catalog/demo-credit', credit, 409)
        const toppedUp = await api('balance')
        assert.equal(toppedUp.secondary.effective, '48000')
        assert.equal(toppedUp.effective, initial.effective)
        assert.equal(detail.fulfillmentStatus, 'SUCCESS')
        assert.equal(
          (await db.delivery.findUniqueOrThrow({ where: { orderId: o.id } }))
            .ref,
          ref,
        )
        const report = await api(
          'reconciliation/import',
          { rows: 'nusademo,delivery,' + ref + ',32000' },
          201,
          'POST',
          randomUUID(),
        )
        assert.equal(report.matched, 1)
        const manual = await pick('digiflazz', next.version, true)
        nusa.send = send
        await ctx.test(
          'F83 F86 keputusan, pengalihan tunggal dan referensi terpisah',
          async (routingTest) => {
            const configure = (version, priority, failover, status = 200) =>
              api('catalog/routing', { version, priority, failover }, status)
            await configure(manual.version, 'manual', true, 400)
            env.DOKU_SANDBOX = 'true'
            try {
              await configure(manual.version, 'cost', true, 400)
            } finally {
              env.DOKU_SANDBOX = 'false'
            }
            const enabled = await configure(manual.version, 'digiflazz', true)
            await configure(manual.version, 'cost', false, 409)
            const preview = await overview()
            assert.equal(preview.preview.digiflazz, 'digiflazz')
            const purchase = {
              ...input170,
              priceVersion: enabled.version,
              expectedTotal: '35500',
            }
            const { Expiry } = require('../dist/modules/orders/expire')
            const primary = { supplier: 'digiflazz' }
            await db.account.update({
              where: primary,
              data: { enabled: false },
            })
            try {
              const race = await Promise.all(
                [1, 2].map(() => checkout([201, 409], purchase)),
              )
              assert.deepEqual(race.map((r) => r.status).sort(), [201, 409])
              const winner = race.find((r) => r.status === 201)
              assert.equal((await order(winner.invoice)).supplier, 'nusademo')
              await db.order.update({
                where: { invoice: winner.invoice },
                data: { expiresAt: new Date(0) },
              })
              await new Expiry().release()
            } finally {
              await db.account.update({
                where: primary,
                data: { enabled: true },
              })
            }
            const { invoice } = await checkout(201, purchase)
            const first = await order(invoice)
            assert.equal(first.supplier, 'digiflazz')
            const job = { kind: 'send:' + first.id }
            await pay(invoice)
            await hook('doku', payment(invoice, '35500'))
            await process()
            await require('./routing.cjs')(db, first.id)
            const receipt = await db.receipt.findFirstOrThrow({
              where: { orderId: first.id, primary: true },
            })
            const { Actions } = require('../dist/modules/operations/actions')
            const admin = await db.admin.findUniqueOrThrow({
              where: { email: 'admin@example.test' },
            })
            const reviewer = await db.admin.create({
              data: {
                email: 'routing@example.test',
                password: admin.password,
                secret: admin.secret,
              },
            })
            env.FIXTURE_GAME170_REJECT = 'digiflazz'
            try {
              await Promise.all([
                process(),
                assert.rejects(
                  new Actions().request(
                    { actor: reviewer.id },
                    invoice,
                    {
                      password,
                      verified: true,
                      reason: 'Uji balapan pengalihan',
                      channel: 'DOKU',
                      receiptId: receipt.id,
                    },
                    randomUUID(),
                  ),
                  (e) =>
                    e.getStatus() === 409 &&
                    e.getResponse().code === 'REFUND_NOT_ELIGIBLE',
                ),
              ])
            } finally {
              delete env.FIXTURE_GAME170_REJECT
            }
            const route = await db.supplierRoute.findUniqueOrThrow({
              where: { orderId: first.id },
            })
            assert(route.rejectedRef)
            assert.equal(
              (await db.job.findUniqueOrThrow({ where: job })).provider,
              'nusademo',
            )
            const moved = await api('balance')
            assert.equal(moved.secondary.reserved, '33500')
            assert.equal(moved.reserved, toppedUp.reserved)
            const original = await originalSend(first, route.rejectedRef)
            await hook('digiflazz', {
              data: { ...original, status: 'Gagal', rc: '02', sn: '' },
            })
            let sentRef
            nusa.send = async (_, ref) => {
              sentRef = ref
              throw Error('timeout')
            }
            try {
              await process()
              await process()
            } finally {
              nusa.send = send
            }
            assert(sentRef)
            const waiting = await db.delivery.findUniqueOrThrow({
              where: { orderId: first.id },
            })
            assert.equal(waiting.ref, sentRef)
            assert.equal(waiting.finished, null)
            await db.delivery.update({
              where: { orderId: first.id },
              data: { lastSent: new Date(Date.now() - 61000) },
            })
            await db.job.update({
              where: job,
              data: {
                state: 'RUNNING',
                lease: randomUUID(),
                until: new Date(0),
                due: new Date(0),
              },
            })
            env.FIXTURE_GAME170_REJECT = 'both'
            try {
              await process()
            } finally {
              delete env.FIXTURE_GAME170_REJECT
            }
            const final = await db.order.findUniqueOrThrow({
              where: { invoice },
              include: { delivery: true, reservation: true },
            })
            assert.equal(final.fulfillmentStatus, 'SUCCESS')
            assert.equal(final.supplier, 'nusademo')
            assert.notEqual(route.rejectedRef, final.delivery.ref)
            assert.equal(final.delivery.ref, sentRef)
            assert.equal(final.total, first.total)
            assert(final.reservation.releasedAt)
            await deliver(first.id)
            const after = await api('balance')
            assert.equal(after.secondary.debit, '32000')
            assert.equal(after.debit, toppedUp.debit)
            const history = await overview()
            assert.equal(history.successes, 1)
            assert.equal(history.attempts, 1)
            assert(!JSON.stringify(history).includes(route.rejectedRef))
            const rows =
              'digiflazz,delivery,' +
              route.rejectedRef +
              ',0\nnusademo,delivery,' +
              final.delivery.ref +
              ',32000'
            assert.equal(
              (
                await api(
                  'reconciliation/import',
                  { rows },
                  201,
                  'POST',
                  randomUUID(),
                )
              ).matched,
              2,
            )
            const stopped = await configure(enabled.version, 'manual', false)
            const resumed = await configure(stopped.version, 'cost', true)
            const limited = await configure(resumed.version, 'nusademo', false)
            await routingTest.test(
              'F90 dua penolakan, satu pagu, bukti dan pemeriksaan ulang',
              (test) =>
                require('./batch6.cjs').refunds({
                  test,
                  db,
                  api,
                  checkout,
                  purchase: { ...purchase, priceVersion: limited.version },
                  pay,
                  hook,
                  payment,
                  run: process,
                  read,
                }),
            )
            await pick('digiflazz', limited.version, true)
            const { policy } = await overview()
            assert.equal(policy.priority, 'manual')
            assert.equal(policy.failover, false)
          },
        )
      } finally {
        nusa.send = send
        await db.sku.update({ where, data: { active: false, markup: 0 } })
      }
    },
  )
  await t.test(
    'F82 biaya, batas margin, sesi terkunci dan dua penerimaan lintas kanal',
    async () => {
      const { policy, stats } = await api('gateways')
      const next = {
        ...policy,
        mayarEnabled: true,
        mayarFixed: 100,
        mayarBps: 100,
      }
      const preview = (total) =>
        api('gateways/simulate', { ...next, total }, 201)
      assert.equal((await preview(24501)).mayarFee, '346')
      assert.equal((await preview(40000)).gateway, 'doku')
      assert.equal((await preview(45000)).gateway, 'doku')
      await api('gateways', { ...next, mayarBps: -1 }, 400)
      const { invoice } = await make()
      try {
        env.CHANNEL_FEE = '501'
        await pay(invoice, randomUUID(), 503)
      } finally {
        env.CHANNEL_FEE = '500'
      }
      const blocked = await api(
        'gateways',
        { ...next, dokuEnabled: false, mayarFixed: 501 },
        201,
      )
      await pay(invoice, randomUUID(), 503)
      const { id } = await order(invoice)
      assert.equal(
        await db.payment.findUnique({ where: { orderId: id } }),
        null,
      )
      const saved = await api('gateways', { ...next, ...blocked }, 201)
      await api('gateways', next, 409)
      assert.equal((await read(invoice)).gateway, 'mayar')
      const initialKey = randomUUID()
      const session = await pay(invoice, initialKey)
      await db.paymentAttempt.updateMany({
        where: { orderId: id, attempt: initialKey },
        data: { createdAt: null },
      })
      await api('gateways', { ...policy, ...saved }, 201)
      assert.equal((await pay(invoice)).url, session.url)
      const detail = await api('orders/' + invoice)
      assert.equal(detail.gateway, 'mayar')
      assert.equal(detail.estimatedFee, '345')
      assert.equal(detail.paymentAttempts.length, 2)
      assert.ok(detail.paymentAttempts[0].createdAt)
      assert.deepEqual(detail.paymentAttempts[1], {
        createdAt: null,
        reference: '…' + initialKey.slice(-8),
      })
      await call('payments/simulate', 200, { invoice })
      await process()
      await process()
      assert.equal((await read(invoice)).fulfillmentStatus, 'SUCCESS')
      const second = payment(invoice)
      await hook('doku', second)
      await hook('doku', second)
      await process()
      const rows = await db.receipt.findMany({ where: { orderId: id } })
      assert.equal(rows.length, 2)
      assert.equal(rows.find((r) => r.primary).gateway, 'mayar')
      const {
        costs,
        contribution,
      } = require('../dist/modules/operations/reports')
      assert.equal(
        contribution(
          await db.order.findUniqueOrThrow({ where: { id }, select: costs }),
        ).estimatedFee,
        345n,
      )
      assert.equal(
        await db.review.count({
          where: { orderId: id, reason: 'EXTRA_PAYMENT' },
        }),
        1,
      )
      assert.equal(await db.delivery.count({ where: { orderId: id } }), 1)
      const after = await api('gateways')
      assert.equal(
        BigInt(after.stats.difference) - BigInt(stats.difference),
        155n,
      )
    },
  )
  await db.reservation.updateMany({
    where: { releasedAt: null },
    data: { releasedAt: new Date() },
  })
  await db.account.update({
    where: { id: 1 },
    data: { balance: balance.balance, debit: balance.debit },
  })
  await db.delivery.updateMany({ data: { debitPending: false } })
  env.OPEN_PER_GUEST = '3'
  env.OPEN_PER_DESTINATION = '2'
}
