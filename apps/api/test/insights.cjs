const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { forecast } = require('../dist/modules/operations/insights')
const {
  Editions,
  refreshEdition,
} = require('../dist/modules/operations/editions')
const { Monitor } = require('../dist/modules/operations/monitor')
module.exports = async (t, db, api, password) => {
  await t.test(
    'F78 transaksi hari ini berbagi antrean tanpa menghambat penutupan',
    async () => {
      const { today } = require('../dist/modules/operations/reports')
      const now = new Date()
      const where = { kind: 'edition:day:' + today(now) }
      await db.$transaction((tx) => refreshEdition(tx, now))
      const before = await db.job.findUniqueOrThrow({ where })
      await db.$transaction(async (tx) => {
        await refreshEdition(tx, now)
        await db.$transaction(async (other) => {
          await other.$executeRaw`SET LOCAL lock_timeout = '1s'`
          await refreshEdition(other, now)
        })
        await new Editions().tick()
      })
      await new Editions().tick()
      assert.deepEqual(await db.job.findUniqueOrThrow({ where }), before)
      assert.equal(before.state, 'QUEUED')
    },
  )
  await t.test(
    'F78 publikasi tetap tersimpan saat hari yang sama diantrekan ulang',
    async (t) => {
      const reports = require('../dist/modules/operations/reports')
      const editions = new Editions()
      const at = new Date('2017-03-01T17:01:00Z')
      const where = { kind: 'edition:day:2017-03-02' }
      const period = { startDay: '2017-03-02', endDay: '2017-03-02' }
      const enqueue = () =>
        db.$transaction(async (tx) => {
          await tx.$executeRaw`SET LOCAL TIME ZONE 'Asia/Jakarta'`
          await refreshEdition(tx, at)
          const job = await tx.job.findUniqueOrThrow({ where })
          assert(Math.abs(Date.now() - job.due) < 60000)
        })
      await enqueue()
      const first = await db.job.findUniqueOrThrow({ where })
      const original = reports.report
      t.mock.method(
        reports,
        'report',
        async (...args) => {
          await enqueue()
          return original(...args)
        },
        { times: 1 },
      )
      await editions.tick()
      assert.equal(await db.reportEdition.count({ where: period }), 1)
      const next = await db.job.findUniqueOrThrow({ where })
      assert.notEqual(next.run, first.run)
      assert.equal(next.state, 'QUEUED')
      t.mock.method(
        reports,
        'report',
        async () => {
          const active = await db.job.findUniqueOrThrow({ where })
          assert.ok(active.lease)
          await new Editions().tick()
          assert.equal(
            (await db.job.findUniqueOrThrow({ where })).lease,
            active.lease,
          )
          throw Error('interrupted publication')
        },
        { times: 1 },
      )
      await assert.rejects(editions.tick(), /interrupted publication/)
      assert.equal((await db.job.findUniqueOrThrow({ where })).attempts, 1)
      assert.equal((await db.job.findUniqueOrThrow({ where })).state, 'RUNNING')
      await editions.tick()
      assert.equal((await db.job.findUniqueOrThrow({ where })).state, 'DONE')
      assert.equal(await db.reportEdition.count({ where: period }), 1)
    },
  )
  await t.test(
    'F78 penerimaan terlambat dan biaya tambahan memperbarui arsip sekali',
    async () => {
      const editions = new Editions()
      const success = await db.order.findFirstOrThrow({
        where: {
          delivery: { finished: new Date('2020-12-26T17:01:00Z') },
          fulfillmentStatus: 'SUCCESS',
        },
        select: { invoice: true, id: true },
      })
      await editions.tick()
      const priorEdition = (await api('reports/editions')).find(
        (r) => r.startDay === '2020-12-27',
      )
      const { receive } = require('../dist/modules/payments/receipts')
      const notification = {
        order: {
          invoice_number: success.invoice,
          currency: 'IDR',
          amount: '24500',
        },
        transaction: { status: 'SUCCESS', date: '2020-12-27T01:00:00Z' },
        service: { id: 'QRIS' },
        channel: { id: 'QRIS_DOKU' },
        emoney_payment: { approval_code: randomUUID() },
      }
      for (let i = 0; i < 2; i++)
        await db.$transaction((tx) => receive(tx, notification, randomUUID()))
      await editions.tick()
      const extra = await db.receipt.findFirstOrThrow({
        where: {
          orderId: success.id,
          primary: false,
          paidAt: new Date(notification.transaction.date),
        },
      })
      const latest = async () =>
        (await api('reports/editions')).find((r) => r.startDay === '2020-12-27')
      const revised = await latest()
      assert.equal(revised.revision, priorEdition.revision + 1)
      assert.equal(revised.summary.receipts, '24500')
      assert.equal(revised.summary.estimated, '0')
      await api(
        'receipts/' + extra.id + '/settlements',
        {
          password,
          fee: '200',
          returned: '2020-12-27T02:00:00Z',
          proof: 'Biaya tambahan',
        },
        201,
      )
      await editions.tick()
      const updated = await latest()
      assert.equal(updated.summary.fees, '810')
      assert.equal(updated.summary.feeDifference, '310')
      assert.equal(updated.summary.contribution, '1690')
      assert.equal(
        (await api('reconciliation')).find(
          (c) => c.receiptId === extra.id && c.reason === 'FEE_DIFFERENCE',
        ).difference,
        '200',
      )
    },
  )
  await t.test(
    'F76 histori minimum, saldo usang, penggunaan per jam dan uji balik',
    async () => {
      const at = new Date('2026-12-28T17:00:00Z')
      const rows = Array.from({ length: 14 }, (_, i) => ({
        at: new Date(+at - (14 - i) * 86400000),
        cost: i === 13 ? 1200n : 1000n,
      }))
      assert.match(forecast(rows, at, null).reason, /usang/)
      assert.match(forecast(rows.slice(0, 7), at, 500n).reason, /delapan/)
      const f = forecast(rows, at, 500n)
      assert.equal(f.predicted, 1000n)
      assert.equal(f.error, 200n)
      assert.equal(f.group, 'Hari kerja')
      assert.equal(f.hourly[1], 0n)
      assert.equal(+f.depletedAt, +at + 3600000)
      assert((await api('reports/deposit')).reason)
    },
  )
  await t.test(
    'F75 dan F77 pembelian ulang terpisah, kasus idempoten dan koreksi tanpa mengubah order',
    async () => {
      const template = await db.order.findFirstOrThrow({
        where: {
          supplierCode: 'GAME85',
          fulfillmentStatus: 'SUCCESS',
          category: { not: 'Bundel' },
        },
      })
      const customer = await db.customer.create({
        data: { email: 'cohort@example.test' },
      })
      const now = new Date(Math.floor(Date.now() / 600000) * 600000 - 60000)
      const { id: skuId } = await db.sku.findUniqueOrThrow({
        where: { code: 'GAME85' },
      })
      const ids = []
      for (let i = 0; i < 5; i++) {
        const id = randomUUID()
        ids.push(id)
        await db.reservation.create({
          data: {
            orderId: id,
            skuId,
            amount: template.maxCost,
            releasedAt: now,
          },
        })
        await db.order.create({
          data: {
            ...template,
            id,
            customerId: customer.id,
            attempt: randomUUID(),
            invoice:
              'INV-' +
              randomUUID().replaceAll('-', '').slice(0, 20).toUpperCase(),
            recoveryHash: null,
            createdAt: new Date(+now + i),
            fulfillmentStatus: i === 1 ? 'FAILED' : 'SUCCESS',
          },
        })
        await db.delivery.create({
          data: {
            orderId: id,
            ref: randomUUID(),
            started: now,
            lastSent: now,
            finished: new Date(Date.UTC(2018, 0, 1 + i)),
            actualCost: template.cost,
          },
        })
      }
      const { rows } = await api('reports/customers')
      assert.deepEqual(
        rows.find((r) => r.month === '2018-01' && !r.guest),
        { month: '2018-01', guest: false, total: 1, eligible: 1, returning: 1 },
      )
      assert(rows.some((r) => r.guest))
      assert(rows.some((r) => r.total > r.eligible))
      assert(!JSON.stringify(rows).includes(customer.id))
      const monitor = new Monitor()
      const where = { id: ids[0] }
      const before = await db.order.findUnique({ where })
      await Promise.all([monitor.tick(), monitor.tick()])
      const risk = (await api('cases?state=risk')).filter(
        (r) => r.orderId === ids[0],
      )
      assert.equal(risk.length, 1)
      assert.equal(risk[0].blocks, false)
      const path = 'cases/' + risk[0].id
      const resolve = (
        version,
        summary,
        status = 200,
        proof = 'Rujukan internal',
      ) =>
        api(
          path,
          {
            version,
            summary,
            note: 'Pemeriksaan internal',
            assignee: 'Admin',
            ...(proof !== null ? { proof } : {}),
          },
          status,
          'PATCH',
        )
      await resolve(1, 'Tidak jelas', 400)
      await resolve(1, 'Aktivitas terkonfirmasi')
      await resolve(1, 'Salah deteksi', 409)
      const review = () =>
        db.review.findUniqueOrThrow({ where: { id: risk[0].id } })
      const original = (await review()).proof
      assert.ok(original)
      await resolve(2, 'Salah deteksi', 400, 'Bukti pengganti')
      await resolve(2, 'Salah deteksi', 200, null)
      assert.equal((await review()).proof, original)
      const { id: auditId, changes } = await db.audit.findFirstOrThrow({
        where: { action: 'CASE_CORRECTED', target: ids[0] },
      })
      const { reveal } = require('../dist/jobs/state')
      assert.equal(JSON.parse(reveal(changes.previousProtected)).summary, 'Aktivitas terkonfirmasi')
      assert.equal(JSON.parse(reveal(changes.revisionProtected)).summary, 'Salah deteksi')
      assert(!JSON.stringify(changes).includes('Salah deteksi'))
      const pathNote = 'audit/' + auditId + '/note'
      await api(pathNote, {}, 404)
      await api(pathNote + '?snapshot=proof', {}, 400)
      for (const [snapshot, summary] of [
        ['previous', 'Aktivitas terkonfirmasi'],
        ['revision', 'Salah deteksi'],
      ]) {
        assert.deepEqual(await api(pathNote + '?snapshot=' + snapshot, {}), {
          assignee: 'Admin',
          note: 'Pemeriksaan internal',
          summary,
        })
      }
      const reads = await db.audit.findMany({
        where: { action: 'AUDIT_NOTE_READ', target: ids[0] },
        orderBy: { id: 'asc' },
      })
      assert.deepEqual(reads.filter(r => r.changes.auditId === auditId).map(r => r.changes), [
        { auditId, snapshot: 'previous' },
        { auditId, snapshot: 'revision' },
      ])
      await monitor.tick()
      assert.equal(
        (await api('cases?id=' + risk[0].id))[0].summary,
        'Salah deteksi',
      )
      assert.deepEqual(await db.order.findUnique({ where }), before)
      assert(
        (await api('audit?target=' + ids[0])).some(
          (a) => a.action === 'CASE_CORRECTED',
        ),
      )
    },
  )
  await t.test(
    'F80 kontribusi dan kasus cocok, katalog usang tidak dilaporkan sebagai nol',
    async () => {
      const overview = await api('overview')
      const { totals } = await api('reports?from=' + overview.day)
      assert.equal(overview.cases, totals.cases)
      assert.equal(overview.contribution, totals.contribution)
      const where = { id: 1 }
      const { catalogAt } = await db.account.findUnique({ where })
      try {
        await db.account.update({ where, data: { catalogAt: new Date(0) } })
        assert.equal((await api('overview')).available, null)
      } finally {
        await db.account.update({ where, data: { catalogAt } })
      }
    },
  )
}
