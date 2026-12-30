const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { today } = require('../dist/modules/operations/reports')
const { Worker } = require('../dist/jobs/worker')
const {
  RewardReview,
  cancelBenefits,
} = require('../dist/modules/loyalty/rewards')
const { Expiry } = require('../dist/modules/orders/expire')
const { result } = require('../dist/modules/fulfillment/delivery')
const { send } = require('../dist/modules/fulfillment/digiflazz')

module.exports = async function loyalty(t, db, api, request, buyer, partner) {
  const path = 'customer/loyalty'
  const dashboard = (session = buyer) => request(session, path)
  const { id: accountId } = await request(buyer, 'customer')
  const item = (await request(buyer, 'products/pulsa')).choices.find(
    (c) => c.operator === 'Seluler A',
  )
  const { skuId, priceVersion } = item
  const quote = () => request(buyer, path + '/quote', { accountId, skuId })
  const { policy } = await api('loyalty')
  const base = {
    accountId,
    skuId,
    priceVersion,
    expectedTotal: item.total,
    destination: { phone: '081200000555' },
  }
  await request(buyer, 'guest-sessions', {})
  const order = (
    extra = {},
    status = 201,
    key = randomUUID(),
    session = buyer,
  ) => request(session, 'orders', { ...base, ...extra }, status, key)
  const worker = new Worker()
  async function deliver(invoice, session = buyer) {
    await request(session, 'payments', { invoice }, 200, randomUUID())
    await request(session, 'payments/simulate', { invoice }, 200)
    const where = { kind: 'edition:day:' + today() }
    await db.job.updateMany({ where, data: { state: 'DONE' } })
    await worker.run()
    await worker.run()
    const row = await db.order.findUniqueOrThrow({
      where: { invoice },
      include: { delivery: true },
    })
    assert.equal(row.fulfillmentStatus, 'SUCCESS')
    assert.equal(
      (
        await db.job.findUniqueOrThrow({
          where: { kind: 'edition:day:' + today(row.delivery.finished) },
        })
      ).state,
      'QUEUED',
    )
    return row
  }
  let source
  await t.test(
    'F51–F54 aturan, penolakan akun berubah dan kode tunggal',
    async () => {
      assert.equal((await quote()).enabled, false)
      await request({}, path, undefined, 401)
      await api('loyalty/policy', { ...policy, gold: policy.silver }, 400)
      const updated = {
        ...policy,
        enabled: true,
        silver: 1,
        gold: 2,
        platinum: 3,
        pointsBps: 50,
        cashbackBps: 100,
        redeemCap: 100,
        partnerBps: 100,
        referralMinimum: 10000,
        referralReward: 200,
      }
      await api('loyalty/policy', updated, 201)
      await api('loyalty/policy', updated, 409)
      const prices = {
        skuId,
        version: policy.version + 1,
        member: 100,
        silver: 200,
        gold: 300,
        platinum: 400,
      }
      await api('loyalty/price', { ...prices, platinum: 501 }, 400)
      await api('loyalty/price', prices, 201)
      const q = await quote()
      assert.equal(q.discounts.member, '100')
      assert.equal(
        (await order({ priceVersion: priceVersion + 1 }, 409)).code,
        'PRICE_CHANGED',
      )
      await order({ loyaltyVersion: q.version - 1 }, 409)
      base.loyaltyVersion = q.version
      const member = { benefit: 'member', expectedTotal: '12400' }
      await order({ ...member, promoCode: 'AKUN100' }, 409)
      const guest = { ...buyer }
      delete guest['__Host-customer']
      await order(member, 409, randomUUID(), guest)
      const invite = (code, status) =>
        request(buyer, path + '/invite', { accountId, code }, status)
      const own = (await dashboard()).inviteCode
      const partnerCode = (await dashboard(partner)).inviteCode
      await invite(own, 400)
      await invite(partnerCode, 201)
      const third = await db.customer.create({
        data: { email: 'affiliate@example.test' },
      })
      await invite(third.inviteCode, 409)
      for (const code of [third.inviteCode, partnerCode]) {
        const campaign = await api(
          'loyalty/partner',
          { partnerCode: code, approved: true },
          201,
        )
        base.visitId = randomUUID()
        assert(
          (
            await request(buyer, 'campaign-visits', {
              id: base.visitId,
              code: campaign.code,
            })
          ).accepted,
        )
      }
      const key = randomUUID()
      const first = await order({}, 201, key)
      assert.equal((await order({}, 200, key)).invoice, first.invoice)
      assert.equal((await dashboard()).balances.points, '0')
      source = await deliver(first.invoice)
      assert.equal(source.campaign, (await dashboard(partner)).campaign)
      assert.equal(source.commission, 125n)
      assert.equal(
        (await api('reports/campaigns')).find((r) => r.code === source.campaign)
          .contribution,
        '1875',
      )
      const response = await send(source, source.delivery.ref)
      await db.$transaction((tx) => result(tx, response))
      assert.equal((await dashboard()).balances.points, '62')
      assert.equal((await dashboard()).balances.cashback, '125')
      assert.equal((await quote()).discounts.member, '200')
      assert.equal(
        (await dashboard()).history.filter((x) => x.tier === 'silver').length,
        1,
      )
      assert.equal(
        (await request(buyer, 'orders/' + first.invoice)).total,
        '12500',
      )
    },
  )
  await t.test(
    'F53–F56 verifikasi, privasi mitra, penukaran bersamaan dan koreksi',
    async () => {
      const review = new RewardReview()
      const settle = () => api('loyalty/paid', { orderId: source.id }, 409)
      await settle()
      await review.run()
      const pending = await dashboard(partner)
      assert.equal(pending.invites[0].state, 'PENDING')
      assert.equal(pending.commissions[0].commissionState, 'PENDING')
      assert(!JSON.stringify(pending).includes(source.invoice))
      assert(!JSON.stringify(pending).includes(base.destination.phone))
      await db.invitation.update({
        where: { customerId: accountId },
        data: { verifyAt: new Date(0) },
      })
      await db.order.update({
        where: { id: source.id },
        data: { verifyAt: new Date(0) },
      })
      await db.order.update({
        where: { id: source.id },
        data: { refundStartedAt: new Date() },
      })
      await review.run()
      assert.equal((await dashboard(partner)).balances.referral, '0')
      await settle()
      await db.order.update({
        where: { id: source.id },
        data: { refundStartedAt: null },
      })
      await Promise.all([review.run(), review.run()])
      assert.equal((await dashboard(partner)).balances.referral, '200')
      await api('loyalty/paid', { orderId: source.id }, 201)
      await settle()
      const spend = () =>
        order({ benefit: 'points', expectedTotal: '12438' }, [201, 409])
      const both = await Promise.all([spend(), spend()])
      assert.deepEqual(both.map((x) => x.status).sort(), [201, 409])
      await db.order.update({
        where: { invoice: both.find((x) => x.status === 201).invoice },
        data: { expiresAt: new Date(0) },
      })
      await new Expiry().release()
      assert.equal((await dashboard()).balances.points, '62')
      const cash = { benefit: 'cashback', expectedTotal: '12400' }
      const invoice = await order(cash)
      const used = await deliver(invoice.invoice)
      assert.equal(used.cashback, 0n)
      assert.equal((await dashboard()).balances.cashback, '25')
      // Simulate a primary refund without broadening the operational refund rules.
      async function reverse(id) {
        await db.$transaction(async (tx) => {
          await tx.order.update({
            where: { id },
            data: { refundStartedAt: new Date() },
          })
          await cancelBenefits(tx, id)
        })
      }
      await reverse(source.id)
      await reverse(source.id)
      const corrected = await dashboard()
      assert.equal(corrected.balances.points, '0')
      assert.equal(corrected.balances.cashback, '-100')
      assert.equal(
        corrected.entries.filter((e) => e.action === 'REVERSE').length,
        2,
      )
      assert.equal((await dashboard(partner)).balances.referral, '0')
      assert.equal(
        (await dashboard(partner)).commissions.find(
          (x) => x.commissionState === 'CORRECTED',
        )._count,
        1,
      )
      await reverse(used.id)
      assert.equal((await dashboard()).tier, 'member')
      assert.equal((await dashboard()).balances.cashback, '0')
      assert.equal(
        (await dashboard(partner)).commissions.find(
          (x) => x.commissionState === 'CANCELLED',
        )._count,
        1,
      )
      const normal = await deliver((await order()).invoice)
      await db.rewardLot.updateMany({
        where: { source: normal.id },
        data: { expiresAt: new Date(0) },
      })
      await order(cash, 409)
      await review.run()
      assert.equal(
        (await dashboard()).entries.filter((e) => e.action === 'EXPIRE').length,
        2,
      )
      const ticket = await order({ benefit: 'member', expectedTotal: '12300' })
      assert.equal(ticket.discount, '200')
      await db.order.update({
        where: { invoice: ticket.invoice },
        data: { expiresAt: new Date(0) },
      })
      await new Expiry().release()
    },
  )
  await t.test(
    'F55 klaim mitra sebelum pengiriman dan setelah pembayaran komisi',
    async () => {
      const guest = { ...partner }
      delete guest['__Host-customer']
      await request(guest, 'guest-sessions', {})
      const claimant = { ...partner, '__Host-guest': guest['__Host-guest'] }
      const consent = {
        accountId: (await request(partner, 'customer')).id,
        consent: true,
      }
      for (const early of [true, false]) {
        const { invoice } = await order(
          { accountId: undefined, loyaltyVersion: undefined },
          201,
          randomUUID(),
          guest,
        )
        const claim = () =>
          request(claimant, 'orders/' + invoice + '/claim', consent)
        if (early) await claim()
        const row = await deliver(invoice, early ? claimant : guest)
        assert.equal(row.commission, 125n)
        await db.order.update({
          where: { invoice },
          data: { verifyAt: new Date(0) },
        })
        await new RewardReview().run()
        const pay = (status) => api('loyalty/paid', { orderId: row.id }, status)
        if (!early) {
          await pay(201)
          const finished = new Date('2021-03-01T17:01:00Z')
          await db.delivery.update({
            where: { orderId: row.id },
            data: { finished },
          })
          const where = { kind: 'edition:day:2021-03-02' }
          await claim()
          const job = await db.job.findUniqueOrThrow({ where })
          assert.equal(job.state, 'QUEUED')
          assert.deepEqual(job.result, [finished.toISOString()])
          await db.job.update({ where, data: { state: 'DONE' } })
          const {
            cancelCommission,
          } = require('../dist/modules/loyalty/rewards')
          await db.$transaction((tx) => cancelCommission(tx, row.id))
          assert.equal(
            (await db.job.findUniqueOrThrow({ where })).state,
            'DONE',
          )
          await db.delivery.update({
            where: { orderId: row.id },
            data: { finished: row.delivery.finished },
          })
        }
        await pay(409)
        const claimed = await db.order.findUniqueOrThrow({ where: { invoice } })
        assert.equal(claimed.commissionState, early ? 'CANCELLED' : 'CORRECTED')
        assert.equal(!!claimed.paidCommissionAt, !early)
        assert.ok(claimed.cancelledCommissionAt)
      }
    },
  )
  await api(
    'loyalty/policy',
    { ...policy, version: (await api('loyalty')).policy.version },
    201,
  )
}
