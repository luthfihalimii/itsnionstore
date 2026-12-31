const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const { randomBytes } = require('node:crypto')
const { Worker } = require('../dist/jobs/worker')
const digi = require('../dist/modules/fulfillment/digiflazz')
const { Reports } = require('../dist/modules/operations/reports')
const { db } = require('../dist/db')

const url = new URL(process.env.DATABASE_URL)
const schema = url.searchParams.get('schema')
assert.match(schema, /^test_[a-f0-9]{20}$/)
assert(['localhost', '127.0.0.1'].includes(url.hostname))
assert(
  !url.searchParams.has('host') || url.searchParams.get('host').startsWith('/'),
)
assert.equal(process.env.SUPPLIER, 'fixture')
assert.notEqual(process.env.NODE_ENV, 'production')
async function resume(orderId, ref) {
  const where = { orderId }
  const recorded = await db.delivery.findUniqueOrThrow({ where })
  assert.equal(recorded.ref, ref)
  const kind = 'send:' + orderId
  const job = await db.job.findUniqueOrThrow({ where: { kind } })
  assert.equal(job.state, 'RUNNING')
  await db.delivery.update({
    where,
    data: { lastSent: new Date(Date.now() - 61000) },
  })
  await db.job.update({
    where: { kind },
    data: { until: new Date(0), due: new Date(0) },
  })
  const send = digi.send
  let checks = 0
  digi.send = async (o, id) => {
    assert.equal(id, ref)
    checks++
    return send(o, id)
  }
  try {
    await new Worker().run()
  } finally {
    digi.send = send
  }
  assert.equal(checks, 1)
  assert.equal(await db.receipt.count({ where }), 1)
  assert.equal(await db.delivery.count({ where }), 1)
  assert.equal(
    (await db.order.findUniqueOrThrow({ where: { id: orderId } }))
      .fulfillmentStatus,
    'SUCCESS',
  )
  assert.equal(
    await db.audit.count({
      where: { target: orderId, action: 'DELIVERY_SUCCESS' },
    }),
    1,
  )
  const reports = new Reports()
  const first = await reports.summary({ from: '2020-12-26' })
  const next = await reports.summary({ from: '2020-12-27' })
  assert.equal(first.totals.receipts, 24500n)
  assert.equal(first.totals.sales, 0n)
  assert.equal(next.totals.sales, 24500n)
  const refunds = await db.refund.findMany({
    where: { status: 'REFUNDED' },
    include: { receipt: true },
  })
  assert.equal(refunds.length, 3)
  assert.equal(
    refunds.filter((r) => r.automatic && r.proof && r.receipt.amount === 35500n)
      .length,
    1,
  )
  assert.equal(refunds.filter((r) => !r.automatic).length, 2)
  assert(
    refunds
      .filter((r) => !r.automatic)
      .every((r) => r.proof && r.receipt.amount === 24500n),
  )
  assert.equal(
    await db.receipt.count({ where: { orderId: null, reviews: { none: {} } } }),
    0,
  )
}
if (require.main === module) {
  const [, , mode, id, ref] = process.argv
  if (mode === 'crash') {
    digi.send = async (o, reference) => {
      assert.equal(o.id, id)
      require('node:fs').writeSync(1, reference)
      process.exit(73)
    }
    new Worker().run().then(() => process.exit(1))
  } else resume(id, ref).finally(() => db.$disconnect())
}
module.exports = async function restore(client, o) {
  const options = { encoding: 'utf8', timeout: 30000, maxBuffer: 16777216 }
  const crash = spawnSync(
    process.execPath,
    [__filename, 'crash', o.id],
    options,
  )
  assert.equal(crash.status, 73, crash.stderr)
  const ref = crash.stdout
  assert.match(ref, /^[a-f0-9-]{36}$/)
  const env = {
    ...process.env,
    PGHOST: url.searchParams.get('host') || url.hostname,
    PGPORT: url.port || '5432',
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: decodeURIComponent(url.pathname.slice(1)),
  }
  const dump = spawnSync(
    'pg_dump',
    ['--no-owner', '--no-privileges', '--schema', schema],
    { ...options, env },
  )
  assert.equal(dump.status, 0, dump.stderr)
  const copy = 'test_' + randomBytes(10).toString('hex')
  const started = Date.now()
  const restore = spawnSync(
    'psql',
    ['-X', '-q', '-1', '-v', 'ON_ERROR_STOP=1', '-f', '-'],
    { ...options, env, input: dump.stdout.replaceAll(schema, copy) },
  )
  assert.equal(restore.status, 0, restore.stderr)
  try {
    const isolated = new URL(url)
    isolated.searchParams.set('schema', copy)
    const replay = spawnSync(
      process.execPath,
      [__filename, 'resume', o.id, ref],
      {
        ...options,
        env: {
          ...process.env,
          DATABASE_URL: isolated.href,
          CHECKOUT_PAUSED: 'true',
        },
      },
    )
    assert.equal(replay.status, 0, replay.stderr)
    console.log(
      'F34 durasi restore dan verifikasi salinan (ms)',
      Date.now() - started,
    )
    assert.equal(
      (await client.delivery.findUniqueOrThrow({ where: { orderId: o.id } }))
        .finished,
      null,
    )
    await resume(o.id, ref)
  } finally {
    await client.$executeRawUnsafe('DROP SCHEMA "' + copy + '" CASCADE')
  }
}
