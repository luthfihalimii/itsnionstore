const assert = require('node:assert/strict')
const { locked } = require('../dist/jobs/state')
const { prepareRoute } = require('../dist/modules/fulfillment/routing')
const { selection } = require('../dist/modules/operations/suppliers')
const { result } = require('../dist/modules/fulfillment/delivery')
const { send } = require('../dist/modules/fulfillment/digiflazz')

// Replay independent incidents against the same paid order without committing test mutations.
module.exports = async function routing(db, id) {
  const rollback = new Error('rollback')
  const scenario = async (run) => {
    await assert.rejects(
      db.$transaction(async (tx) => {
        await run(tx, await locked(tx, id))
        throw rollback
      }),
      (e) => e === rollback,
    )
  }
  await scenario(async (tx, o) => {
    const sku = await tx.sku.update({
      where: { code: 'GAME170' },
      data: { active: false },
    })
    assert.equal(await selection(tx, sku), undefined)
    assert.equal(await prepareRoute(tx, o), 'send')
    await tx.account.updateMany({ data: { enabled: false } })
    assert.equal(await prepareRoute(tx, o), 'hold')
    const blocked = await locked(tx, id)
    assert(blocked.cases.some((c) => c.reason === 'ROUTING_BLOCKED'))
    assert(!blocked.route.switchedAt)
    assert.equal(blocked.reservation.releasedAt, null)
  })
  await scenario(async (tx, o) => {
    await tx.account.update({
      where: { supplier: o.supplier },
      data: { enabled: false },
    })
    assert.equal(await prepareRoute(tx, o), 'hold')
    const other = await locked(tx, id)
    assert.equal(other.supplier, 'nusademo')
    assert.equal(other.route.rejectedRef, null)
    assert.equal(other.reservation.supplier, other.supplier)
  })
  process.env.FIXTURE_GAME170_REJECT = 'both'
  try {
    await scenario(async (tx, o) => {
      await tx.account.update({
        where: { supplier: 'nusademo' },
        data: { balance: 1000 },
      })
      assert.equal(await prepareRoute(tx, o), 'reject')
      assert.equal((await locked(tx, id)).route.switchedAt, null)
    })
    await scenario(async (tx, o) => {
      await tx.sku.update({
        where: { code: 'GAME170' },
        data: { failover: false },
      })
      assert.equal(await prepareRoute(tx, o), 'reject')
      assert.equal((await locked(tx, id)).supplier, o.supplier)
    })
    await scenario(async (tx, o) => {
      assert.equal(await prepareRoute(tx, o), 'hold')
      const alternate = await locked(tx, id)
      assert(alternate.route.rejectedRef)
      assert.equal(await prepareRoute(tx, alternate), 'reject')
      assert.equal(
        (await locked(tx, id)).route.rejectedRef,
        alternate.route.rejectedRef,
      )
      await result(tx, await send(o, alternate.route.rejectedRef))
      assert(
        (await locked(tx, id)).cases.some(
          (c) => c.reason === 'CONFLICTING_RESULT',
        ),
      )
    })
  } finally {
    delete process.env.FIXTURE_GAME170_REJECT
  }
}
