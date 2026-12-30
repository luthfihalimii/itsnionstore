const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { reserve } = require('../dist/modules/orders/reserve')

module.exports = async (t, db, api, worker) => {
  const where = { code: 'GAME85' }
  const sku = () => db.sku.findUniqueOrThrow({ where })
  const { id, version } = await sku()
  const path = 'skus/' + id
  const rules = {
    autoMargin: 2101,
    autoStep: 500,
    autoLimit: 1000,
    failRate: 1,
    failSamples: 2,
    waitMinutes: 10,
  }
  const preview = async (options = rules, status = 200) =>
    api(
      path + '/automation',
      { ...options, version: (await sku()).version },
      status,
    )
  const apply = (p, options = rules, status = 200) =>
    api(
      path + '/automation',
      { ...options, version: p.version, proof: p.proof },
      status,
      'PATCH',
    )
  const manual = { ...rules, autoMargin: 0, failRate: 0 }
  const patch = async (active) =>
    api(path, { version: (await sku()).version, active }, 200, 'PATCH')
  const buy = (s) =>
    db.$transaction((tx) =>
      reserve(tx, randomUUID(), id, s.version, BigInt(s.price.total)),
    )
  await t.test(
    'F71 pratinjau kedaluwarsa meski versi dan hasil tetap sama',
    async (ctx) => {
      const p = await preview(manual)
      ctx.mock.timers.enable({ apis: ['Date'], now: Date.now() + 301000 })
      await apply(p, manual, 409)
      assert.equal((await sku()).version, version)
    },
  )
  await t.test(
    'F71 pratinjau wajib, batas promo, lonjakan modal dan harga manual',
    async (ctx) => {
      const p = await preview()
      assert.equal(p.before, '24500')
      assert.equal(p.after, '25000')
      assert(p.history.count > 0)
      assert.equal((await sku()).version, version)
      const old = await db.order.findFirstOrThrow({
        where: { supplierCode: where.code },
      })
      await preview({ ...rules, failSamples: 1 }, 400)
      await apply(p, { ...rules, autoMargin: 3000 }, 409)
      await patch(true)
      await apply(p, rules, 409)
      const on = await apply(await preview())
      assert.equal(on.price.total, '25000')
      assert.equal(on.price.minimum, '2101')
      await api(
        'store/promos',
        {
          code: 'AUTO500',
          skuId: id,
          flash: false,
          discount: 500,
          minimum: 0,
          quota: 1,
          perGuest: 1,
          starts: '2020-01-01T00:00',
          ends: '2099-01-01T00:00',
        },
        400,
      )
      await api(
        path,
        { version: on.version, mode: 'RP', markup: '5000' },
        409,
        'PATCH',
      )
      process.env.FIXTURE_GAME85_COST = '22500'
      ctx.after(() => {
        delete process.env.FIXTURE_GAME85_COST
      })
      async function sync() {
        await api('catalog/sync', {}, 202)
        await worker.work('catalog')
        return (await api('skus')).skus.find((s) => s.id === id)
      }
      const changed = await sync()
      assert.equal(changed.price.total, '25500')
      await assert.rejects(buy(on), /Harga berubah/)
      process.env.FIXTURE_GAME85_COST = '25000'
      const held = await sync()
      assert.equal(held.priceHeld, true)
      assert.equal(held.active, true)
      await assert.rejects(buy(held), /SKU_UNAVAILABLE/)
      assert.deepEqual(
        await db.order.findUnique({ where: { id: old.id } }),
        old,
      )
      delete process.env.FIXTURE_GAME85_COST
      assert.equal((await sync()).priceHeld, true)
      const off = await apply(await preview(manual), manual)
      assert.equal(off.price.total, '24500')
      assert.equal(off.available, true)
      assert.ok(
        (await api('audit?target=' + id)).some(
          (e) => e.changes.before === '25000' && e.changes.after === '25500',
        ),
      )
      try {
        process.env.DOKU_SANDBOX = 'true'
        await preview(rules, 403)
      } finally {
        process.env.DOKU_SANDBOX = 'false'
      }
    },
  )
  await t.test(
    'F72 klasifikasi per referensi, sampel minimum, jeda dan sakelar admin',
    async () => {
      const failed = await db.order.findFirstOrThrow({
        where: { supplierCode: where.code, fulfillmentStatus: 'FAILED' },
      })
      const now = new Date()
      const refs = [randomUUID(), randomUUID()]
      for (const ref of refs) {
        const copy = {
          ...failed,
          id: randomUUID(),
          invoice:
            'INV-' +
            randomUUID().replaceAll('-', '').slice(0, 20).toUpperCase(),
          attempt: randomUUID(),
          recoveryHash: null,
        }
        await db.reservation.create({
          data: {
            orderId: copy.id,
            skuId: id,
            amount: copy.maxCost,
            releasedAt: now,
          },
        })
        await db.order.create({ data: copy })
        await db.delivery.create({
          data: {
            orderId: copy.id,
            ref,
            started: now,
            lastSent: now,
            finished: now,
          },
        })
      }
      const guard = { ...rules, autoMargin: 0 }
      const start = await preview(guard)
      assert.equal(start.failed, 0)
      await apply(start, guard)
      const classify = async (ref, supplier) =>
        api(
          path + '/automation/failure',
          { version: (await sku()).version, ref, supplier },
          200,
        )
      assert.equal((await classify(refs[0], true)).available, true)
      assert.equal((await classify(refs[1], false)).available, true)
      const report = async (code) =>
        (await api('reports/suppliers')).rows.find((r) => r.sku === code)
      const single = await report(where.code)
      assert.equal(single.causes.SUPPLIER_FAILED, 1)
      assert.equal(single.causes.INPUT_ERROR, 1)
      assert.equal(single.causes.FAILURE_UNREVIEWED, single.failed - 2)
      const held = await classify(refs[1], true)
      assert.equal(held.available, false)
      assert.equal((await preview(guard)).failed, 2)
      await assert.rejects(buy(held), /SKU_UNAVAILABLE/)
      await patch(false)
      await classify(refs[1], false)
      await classify(refs[0], false)
      await worker.automation()
      assert.ok((await sku()).heldUntil)
      await db.sku.update({ where, data: { heldUntil: new Date(0) } })
      await db.account.update({
        where: { id: 1 },
        data: { observed: new Date(0) },
      })
      await worker.automation()
      assert.ok((await sku()).heldUntil)
      await db.account.update({
        where: { id: 1 },
        data: { observed: new Date() },
      })
      await worker.automation()
      assert.equal((await sku()).heldUntil, null)
      assert.equal((await sku()).active, false)
      await apply(await preview(manual), manual)
      const line = await db.orderLine.findFirstOrThrow({
        where: { status: 'FAILED' },
      })
      const other = await db.sku.findUniqueOrThrow({
        where: { id: line.skuId },
      })
      const bundle = await api('skus/' + other.id + '/automation', {
        ...guard,
        version: other.version,
      })
      assert.equal(bundle.failures.filter((f) => f.ref === line.ref).length, 1)
      const before = await report(other.code)
      await api(
        'skus/' + other.id + '/automation/failure',
        {
          version: other.version,
          ref: line.ref,
          supplier: true,
        },
        200,
      )
      const after = await report(other.code)
      assert.equal(after.failed, before.failed)
      assert.equal(after.causes.SUPPLIER_FAILED, 1)
      assert.equal(
        after.causes.FAILURE_UNREVIEWED ?? 0,
        before.causes.FAILURE_UNREVIEWED - 1,
      )
    },
  )
}
