const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { deliver } = require('../dist/modules/fulfillment/delivery')
const { checkRefund } = require('../dist/modules/operations/auto-refund')

exports.status = async (api, call, ctx) => {
  const database = require('../dist/db')
  const original = database.db
  let scans = 0
  database.db = original.$extends({
    query: {
      order: {
        groupBy({ args, query }) {
          scans++
          if (scans === 1) throw Error('Temporary outage')
          return query(args)
        },
      },
    },
  })
  try {
    const { PublicStatus } = require('../dist/modules/operations/status')
    const controller = new PublicStatus()
    assert.equal((await controller.report()).monitoring, false)
    const reports = await Promise.all([
      controller.report(),
      controller.report(),
    ])
    assert(reports.every((report) => report.monitoring))
    assert.equal(scans, 2)
  } finally {
    database.db = original
  }
  const path = 'service-status'
  const first = await api(path)
  const notice = {
    category: 'Game',
    service: 'delivery',
    state: 'maintenance',
    version: first.version,
  }
  await api(path, { ...notice, category: 'INV-private' }, 400)
  await api(path, { ...notice, note: 'private' }, 400)
  const saved = await api(path, notice, 201)
  await api(path, notice, 409)
  const failedSignal = ctx.mock.method(
    require('../dist/modules/catalog/campaigns'),
    'paused',
    async () => {
      throw Error('INTERNAL-TEST')
    },
  )
  try {
    const degraded = await call(path)
    assert.equal(degraded.monitoring, false)
    assert.equal(
      degraded.rows.find((r) => r.category === 'Game').delivery,
      'Pemeliharaan',
    )
    assert(degraded.rows.every((r) => r.payment === 'Belum diketahui'))
    assert(!JSON.stringify(degraded).includes('INTERNAL-TEST'))
  } finally {
    failedSignal.mock.restore()
  }
  const report = await call(path)
  assert.equal(report.monitoring, true)
  assert.equal(
    report.rows.find((r) => r.category === 'Game').delivery,
    'Pemeliharaan',
  )
  assert.deepEqual(Object.keys(report.history[0]).sort(), [
    'at',
    'category',
    'service',
    'state',
  ])
  assert.doesNotMatch(
    JSON.stringify(report),
    /INV-|@|127\.0|balance|destination|traceId/,
  )
  await api(path, { ...notice, version: saved.id, state: 'auto' }, 201)
  process.env.CHECKOUT_PAUSED = 'true'
  try {
    const paused = await call(path)
    assert(paused.rows.every((r) => r.payment === 'Pemeliharaan'))
    assert.equal(paused.history[0].state, 'auto')
    assert.equal(paused.history.length, 2)
  } finally {
    process.env.CHECKOUT_PAUSED = 'false'
  }
}

exports.refunds = async ({
  test,
  db,
  api,
  checkout,
  purchase,
  pay,
  hook,
  payment,
  run,
  read,
}) => {
  const path = 'auto-refund'
  const original = await api(path)
  assert.equal(original.enabled, false)
  const limits = {
    version: original.version,
    enabled: true,
    perRefund: 35500,
    daily: 35500,
  }
  await api(path, { ...limits, daily: 1 }, 400)
  process.env.DOKU_SANDBOX = 'true'
  try {
    await api(path, limits, 400)
  } finally {
    process.env.DOKU_SANDBOX = 'false'
  }
  const saved = await api(path, limits, 201)
  await api(path, limits, 409)
  for (let i = 0; i < 2; i++)
    await api('catalog/demo-credit', {
      version: (await api('balance')).secondary.version,
    })
  const orders = []
  for (let i = 0; i < 2; i++) {
    const { invoice } = await checkout(201, purchase)
    await pay(invoice)
    await hook('doku', payment(invoice, '35500'))
    orders.push(await db.order.findUniqueOrThrow({ where: { invoice } }))
  }
  await run()
  await run()
  process.env.FIXTURE_GAME170_REJECT = 'both'
  try {
    await Promise.all([...orders, orders[0]].map((o) => deliver(o.id)))
  } finally {
    delete process.env.FIXTURE_GAME170_REJECT
  }
  const refunds = await db.refund.findMany({
    where: { automatic: true },
    include: { receipt: true, fixture: true },
  })
  assert.equal(refunds.length, 1)
  const [r] = refunds
  const id = r.receipt.orderId
  const other = orders.find((o) => o.id !== id)
  assert.equal(
    await db.review.count({
      where: { orderId: other.id, reason: 'REFUND_MANUAL' },
    }),
    1,
  )
  assert.equal((await api(path)).spent, '35500')
  assert.equal(r.status, 'IN_PROGRESS')
  assert.equal(r.confirmed, null)
  const invoice = orders.find((o) => o.id === id).invoice
  assert.equal((await read(invoice)).refunds[0].status, 'IN_PROGRESS')
  await api(path, { ...limits, version: saved.version, enabled: false }, 201)
  const job = { kind: 'refund:' + id }
  await db.job.update({ where: job, data: { due: new Date(0) } })
  const timeout = test.mock.method(
    require('../dist/modules/operations/auto-refund'),
    'checkRefund',
    async () => {
      throw Error('timeout')
    },
  )
  try {
    await run()
  } finally {
    timeout.mock.restore()
  }
  const retry = await db.job.findUniqueOrThrow({ where: job })
  assert.equal(retry.state, 'QUEUED')
  assert.equal(retry.attempts, 1)
  assert.equal(await db.fixtureRefund.count(), 1)
  // A subsequent status check sees mismatched evidence on the same reference.
  const where = { refundId: r.id }
  await db.fixtureRefund.update({ where, data: { amount: 1n } })
  await checkRefund(id)
  assert.equal(
    await db.review.count({
      where: { orderId: id, reason: 'REFUND_UNCERTAIN', resolved: null },
    }),
    1,
  )
  assert.equal((await read(invoice)).refunds[0].status, 'IN_PROGRESS')
  await db.fixtureRefund.update({ where, data: { amount: r.amount } })
  await db.job.update({
    where: { kind: 'refund:' + id },
    data: {
      state: 'RUNNING',
      lease: randomUUID(),
      until: new Date(0),
      due: new Date(0),
    },
  })
  await Promise.all([run(), api(path + '/' + r.id + '/check', {}, 201)])
  assert.equal((await read(invoice)).refunds[0].status, 'REFUNDED')
  assert.equal(await db.fixtureRefund.count(), 1)
  assert.equal(
    await db.audit.count({ where: { target: id, action: 'REFUND_REFUNDED' } }),
    1,
  )
  await run()
  await run()
}
