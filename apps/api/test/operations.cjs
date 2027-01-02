const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { Reconciliation } = require('../dist/modules/operations/reconciliation')
module.exports = async (t, db, api, password, { call, jar, input }) => {
  const orders = await db.order.findMany({
    include: { payment: { include: { receipts: true } }, delivery: true },
  })
  const success = orders.find(
    (o) =>
      o.fulfillmentStatus === 'SUCCESS' &&
      o.payment.gateway === 'doku' &&
      o.payment.receipts.length === 2,
  )
  const failed = orders.find(
    (o) => o.fulfillmentStatus === 'FAILED' && o.total === 24500n,
  )
  const old = orders.find(
    (o) =>
      o.fulfillmentStatus === 'PROCESSING' &&
      Date.now() - o.delivery.started > 86400000,
  )
  const verify = { password, reason: 'Bukti resmi diperiksa', verified: true }
  const post = (path, b, status = 201, key = randomUUID()) =>
    api(path, b, status, 'POST', key)
  await t.test(
    'F79 transaksi macet hanya mengirim ringkasan ke admin',
    async (ctx) => {
      const { Telegram } = require('../dist/modules/operations/telegram')
      const sent = []
      ctx.mock.method(global, 'fetch', async (_, options) => {
        sent.push(JSON.parse(options.body).text)
        return Response.json({ ok: true })
      })
      const before = await db.order.findUniqueOrThrow({ where: { id: old.id } })
      const receipt = old.payment.receipts.find((r) => r.primary)
      const payment = { id: receipt.id }
      const delivery = { orderId: old.id }
      await db.job.update({
        where: { kind: 'telegram' },
        data: { due: new Date(0) },
      })
      try {
        process.env.TELEGRAM_BOT_TOKEN = '123:' + randomUUID()
        process.env.TELEGRAM_ADMIN_CHAT_ID = '-100123'
        process.env.SUPPLIER = 'digiflazz'
        await db.receipt.update({
          where: payment,
          data: { paidAt: new Date(Date.now() - 16 * 60000) },
        })
        await db.delivery.update({
          where: delivery,
          data: { started: new Date(Date.now() - 2 * 60000) },
        })
        await new Telegram().tick()
        assert.equal(sent.length, 1)
        assert.match(sent[0], /Transaksi macet\n[1-9]\d* pesanan terbayar/)
        await db.delivery.update({
          where: delivery,
          data: { started: new Date(Date.now() - 16 * 60000) },
        })
        await db.job.update({
          where: { kind: 'telegram' },
          data: { due: new Date(0) },
        })
        await new Telegram().tick()
        assert.equal(sent.length, 1)
        assert(!sent[0].includes(old.invoice))
        assert(!sent[0].includes(old.destinationMasked))
        assert.deepEqual(
          await db.order.findUniqueOrThrow({ where: { id: old.id } }),
          before,
        )
      } finally {
        process.env.SUPPLIER = 'fixture'
        delete process.env.TELEGRAM_BOT_TOKEN
        delete process.env.TELEGRAM_ADMIN_CHAT_ID
        await db.receipt.update({
          where: payment,
          data: { paidAt: receipt.paidAt },
        })
        await db.delivery.update({
          where: delivery,
          data: { started: old.delivery.started },
        })
      }
    },
  )
  await t.test(
    'F21–F23 P09 P10 antrean, versi, duplikat dan batas cek',
    async () => {
      const detail = await api('orders/' + success.invoice)
      assert.equal(detail.receipts.length, 2)
      assert(detail.events.some((e) => e.duplicates))
      assert(!JSON.stringify(detail).includes('001234567'))
      assert.equal(
        (await api('orders?invoice=' + success.invoice)).items.length,
        1,
      )
      await post('orders/' + old.invoice + '/check', { note: 'Cek hasil' }, 409)
      const data = { assignee: 'admin@example.test', note: 'Periksa 2027-01-02 INV-12345678901234567890' }
      await post('cases', { ...data, note: 'https://example.test/pay' }, 400)
      await post('cases', { ...data, note: 'Tujuan 0812-3456-7890' }, 400)
      await post('cases', { ...data, note: 'Nomor ０８１２３４５６７８９' }, 400)
      await post('cases', { ...data, note: 'Kontak buyer@example.test' }, 400)
      const ids = await Promise.all([
        post('cases', data),
        post('cases', { ...data, invoice: success.invoice }),
      ])
      await db.review.updateMany({
        where: { id: { in: ids.map((x) => x.id) } },
        data: { opened: new Date(Date.now() - 901000) },
      })
      const trace = await db.audit.findFirstOrThrow({
        where: { action: 'CASE_OPEN', target: ids[0].id },
      })
      const { reveal } = require('../dist/jobs/state')
      assert.equal(trace.changes.id, ids[0].id)
      assert.equal(trace.changes.version, 1)
      assert.deepEqual(JSON.parse(reveal(trace.changes.revisionProtected)), {
        ...data, summary: null,
      })
      assert(!JSON.stringify(trace.changes).includes(data.assignee))
      assert(!JSON.stringify(trace.changes).includes(data.note))
      const before = await api('overview')
      assert.equal(before.aged, (await api('cases?state=aged')).length)
      assert(before.aged >= 2)
      const path = 'cases/' + ids[0].id
      await api(path, { ...data, version: 1 }, 200, 'PATCH')
      await api(path, { ...data, version: 1 }, 409, 'PATCH')
      await api(
        path,
        {
          ...data,
          version: 2,
          summary: 'Sudah cocok',
          proof: 'referensi-internal',
        },
        200,
        'PATCH',
      )
      assert.equal((await api('overview')).aged, before.aged - 1)
    },
  )
  await t.test(
    'F24 P08 refund penuh per penerimaan, pengulangan aman',
    async () => {
      const request = (o, r, status, key) =>
        post(
          'orders/' + o.invoice + '/refunds',
          { ...verify, channel: 'DOKU', receiptId: r.id },
          status,
          key,
        )
      assert.equal(
        (await request(old, old.payment.receipts[0], 409)).code,
        'REFUND_NOT_ELIGIBLE',
      )
      const { Actions } = require('../dist/modules/operations/actions')
      const admin = await db.admin.findUniqueOrThrow({
        where: { email: 'admin@example.test' },
      })
      const reviewer = await db.admin.create({
        data: {
          email: 'reviewer@example.test',
          password: admin.password,
          secret: admin.secret,
        },
      })
      for (const o of [failed, success]) {
        const r = o.payment.receipts.find((r) => r.primary === (o === failed))
        const key = randomUUID()
        await assert.rejects(
          new Actions().request(
            { actor: reviewer.id },
            o.invoice,
            { ...verify, channel: 'MAYAR', receiptId: r.id },
            randomUUID(),
          ),
          (e) => e.getStatus() === 409,
        )
        const first = await request(o, r, 201, key)
        assert.deepEqual(await request(o, r, 201, key), first)
        if (o === failed) await request(o, r, 409)
        const path = 'refunds/' + first.id
        await post(path + '/start', { password })
        assert.equal((await api('refunds')).length, 1)
        const b = {
          password,
          returned: new Date().toISOString(),
          proof: 'bukti-rahasia',
        }
        const k = randomUUID()
        const pair = await Promise.all([
          post(path + '/confirm', b, 201, k),
          post(path + '/confirm', b, 201, k),
        ])
        assert.deepEqual(pair[0], pair[1])
        await post(path + '/confirm', { ...b, proof: 'lain' }, 409, k)
        const ticket = await call('orders/' + o.invoice)
        assert.equal(ticket.refunds[0].status, 'REFUNDED')
        assert.equal(ticket.refunds[0].amount, '24500')
        assert.equal(ticket.fulfillmentStatus, o.fulfillmentStatus)
        assert.equal(ticket.paymentStatus, 'PAID')
        assert(!JSON.stringify(ticket).includes('bukti-rahasia'))
        const pdf = await call('orders/' + o.invoice + '/pdf')
        assert.match(pdf, /^%PDF-1\.4/)
        assert(pdf.includes(o.invoice) && pdf.includes('WIB'))
        assert(
          pdf.includes(
            (o === failed ? 'Utama' : 'Tambahan') +
              ' / Dana dikembalikan / Rp24.500',
          ),
        )
        assert(!/bukti-rahasia|001234567|https?:/.test(pdf))
        await call(
          'orders/' + o.invoice + '/pdf',
          404,
          undefined,
          undefined,
          true,
        )
      }
    },
  )
  await t.test(
    'F26 P06 P12 kode kedaluwarsa, sekali pakai dan isolasi invoice',
    async () => {
      const issue = () =>
        post('orders/' + success.invoice + '/recover-access', verify)
      await post(
        'orders/' + success.invoice + '/recover-access',
        { ...verify, password: 'invalid' },
        403,
      )
      const expired = await issue()
      const entry = await db.audit.findFirstOrThrow({
        where: { action: 'RECOVERY_ISSUED', target: success.id },
      })
      assert(!JSON.stringify(entry.changes).includes(verify.reason))
      assert.deepEqual(await post('audit/' + entry.id + '/note', {}, 200), { note: verify.reason })
      const read = await db.audit.findFirstOrThrow({
        where: { action: 'AUDIT_NOTE_READ', target: success.id },
      })
      assert.deepEqual(read.changes, { auditId: entry.id })
      await post('audit/' + read.id + '/note', {}, 404)
      await post('audit/2147483648/note', {}, 400)
      await db.order.update({
        where: { id: success.id },
        data: { recoveryExpires: new Date(0) },
      })
      const redeem = (code, status) => call('orders/recover', status, { code })
      await redeem(expired.code, 400)
      const { code } = await issue()
      const original = jar['__Host-guest']
      delete jar['__Host-guest']
      await call('guest-sessions', 201, {})
      const token = require('../dist/modules/auth/security').hash(jar['__Host-guest'])
      await db.guest.update({ where: { hash: token }, data: { expires: new Date(0) } })
      await redeem(code, 400)
      await call('guest-sessions', 201, {})
      const result = await Promise.all([
        redeem(code, [201, 400]),
        redeem(code, [201, 400]),
      ])
      assert.deepEqual(result.map((r) => r.status).sort(), [201, 400])
      await call('orders/' + success.invoice)
      await call('orders/' + failed.invoice, 404)
      jar['__Host-guest'] = original
      await call('orders/' + success.invoice, 404)
      await call('orders', 404, input, success.attempt)
      await call('payments', 404, { invoice: success.invoice }, randomUUID())
      await call('orders/' + failed.invoice)
      assert(!JSON.stringify(await api('audit')).includes(code))
    },
  )
  await t.test(
    'F87 kegagalan tutup buku tidak mengarantina arsip sehat',
    async (ctx) => {
      const reports = require('../dist/modules/operations/reports')
      const { Editions } = require('../dist/modules/operations/editions')
      const kind = 'edition:' + randomUUID()
      await db.job.create({
        data: {
          kind,
          attempts: 4,
          due: new Date(0),
          result: ['2017-06-01T01:00:00Z'],
        },
      })
      ctx.mock.method(
        reports,
        'report',
        async () => {
          throw Error('close failed')
        },
        { times: 1 },
      )
      try {
        await assert.rejects(new Editions().tick(), /close failed/)
        const job = await db.job.findUniqueOrThrow({ where: { kind } })
        assert.equal(job.state, 'DONE')
        assert.equal(job.attempts, 0)
      } finally {
        await db.job.delete({ where: { kind } })
      }
    },
  )
  await t.test(
    'F27–F28 P11 lintas hari WIB, koreksi biaya dan dana tanpa pasangan',
    async () => {
      const r = success.payment.receipts.find((r) => r.primary)
      await db.receipt.update({
        where: { id: r.id },
        data: { paidAt: new Date('2020-12-26T16:59:00Z') },
      })
      await db.delivery.update({
        where: { orderId: success.id },
        data: { finished: new Date('2020-12-26T17:01:00Z') },
      })
      const day = async (n) => (await api('reports?from=2020-12-' + n)).totals
      assert.equal((await day(26)).receipts, '24500')
      assert.equal((await day(26)).sales, '0')
      assert.equal((await day(27)).contribution, '2000')
      const fee = (value) =>
        post('receipts/' + r.id + '/settlements', {
          password,
          fee: value,
          returned: '2020-12-27T00:00:00Z',
          proof: 'Bukti settlement',
        })
      const { Editions } = require('../dist/modules/operations/editions')
      const editions = new Editions()
      await fee('600')
      await Promise.all([editions.tick(), editions.tick()])
      const published = await api('reports/editions')
      assert(
        published.some(
          (r) => r.startDay === '2020-12-21' && r.endDay === '2020-12-27',
        ),
      )
      const first = published.find((r) => r.startDay === '2020-12-27')
      assert.equal(first.summary.feeDifference, '100')
      assert.equal(first.revision, 1)
      assert.equal((await day(27)).contribution, '1900')
      const comparison = await api(
        'reports/contribution?from=2020-12-28&detail=' +
          encodeURIComponent(success.supplierCode),
      )
      assert.equal(comparison.previousFrom, '2020-12-27')
      assert.equal(comparison.rows[0].previous.contribution, '1900')
      assert.equal(comparison.rows[0].current.count, 0)
      assert.equal(comparison.entries[0].invoice, success.invoice)
      assert.equal(comparison.entries[0].actualFee, '600')
      const scan = new Reconciliation()
      const excluded = await db.receipt.findFirstOrThrow({
        where: { orderId: null },
      })
      const foreign = success.payment.receipts.find((r) => !r.primary)
      const past = new Date(Date.now() - 49 * 3600000)
      await db.receipt.update({
        where: { id: excluded.id },
        data: { paidAt: past },
      })
      await db.receipt.update({
        where: { id: foreign.id },
        data: { paidAt: past, currency: 'USD' },
      })
      const historical = failed.payment.receipts.find((r) => r.primary)
      await db.receipt.update({
        where: { id: historical.id },
        data: { paidAt: past, monitorSettlement: false },
      })
      const late = old.payment.receipts.find((x) => x.primary)
      await db.receipt.update({
        where: { id: late.id },
        data: { paidAt: new Date(Date.now() - 49 * 3600000) },
      })
      try {
        await scan.tick()
        await scan.tick()
        const delayed = await db.review.findMany({
          where: { reason: 'SETTLEMENT_LATE', receiptId: late.id },
        })
        assert.equal(delayed.length, 1)
        const item = (await api('reconciliation?id=' + delayed[0].id))[0]
        assert.equal(item.difference, null)
        assert.equal(item.provider, null)
        assert.equal(
          await db.review.count({
            where: {
              reason: 'SETTLEMENT_LATE',
              receiptId: { in: [excluded.id, foreign.id, historical.id] },
            },
          }),
          0,
        )
        const trace = await db.audit.findMany({
          where: { action: 'SETTLEMENT_LATE', target: old.id },
        })
        assert.equal(trace.length, 1)
        assert.equal(trace[0].changes.id, delayed[0].id)
        assert(delayed[0].assignee && !delayed[0].blocks)
        assert.equal(
          await db.review.count({
            where: { reason: 'SETTLEMENT_LATE', receiptId: r.id },
          }),
          0,
        )
      } finally {
        await db.receipt.update({
          where: { id: historical.id },
          data: { paidAt: historical.paidAt, monitorSettlement: true },
        })
        for (const r of [excluded, foreign])
          await db.receipt.update({
            where: { id: r.id },
            data: { paidAt: r.paidAt, currency: r.currency },
          })
        await db.receipt.update({
          where: { id: late.id },
          data: { paidAt: late.paidAt },
        })
      }
      const rows = await api('reconciliation')
      assert(rows.some((c) => !c.invoice && c.reason === 'PAYMENT_MISMATCH'))
      assert.equal(
        rows.filter(
          (c) => c.reason === 'FEE_DIFFERENCE' && c.difference === '100',
        ).length,
        1,
      )
      await fee('500')
      await editions.tick()
      await editions.tick()
      const revisions = (await api('reports/editions')).filter(
        (r) => r.startDay === '2020-12-27',
      )
      assert.deepEqual(
        revisions.map((r) => [r.revision, r.summary.fees]),
        [
          [2, '500'],
          [1, '600'],
        ],
      )
      assert.deepEqual(await api('reports/editions/' + first.id), first)
      await api('reports/editions?before=oops', undefined, 400)
      assert.equal((await day(27)).fees, '500')
      assert.equal(
        (await api('orders/' + success.invoice)).receipts.find((x) => x.primary)
          .settlements.length,
        2,
      )
      await api('reports?from=2026-02-31', undefined, 400)
      const discrepancy = rows.find((c) => c.reason === 'FEE_DIFFERENCE')
      await api(
        'cases/' + discrepancy.id,
        {
          version: discrepancy.version,
          assignee: 'Admin',
          note: 'Koreksi nilai',
          summary: 'Cocok setelah koreksi',
          proof: 'Riwayat kanal',
        },
        200,
        'PATCH',
      )
      // PR-08: the same statement must be compared again after a fee correction.
      const event = await db.providerEvent.findUniqueOrThrow({
        where: { id: r.eventId },
      })
      const { reveal } = require('../dist/jobs/state')
      const ref = JSON.parse(reveal(event.body)).emoney_payment.approval_code.trim()
      const path = 'reconciliation/import'
      const net = { rows: 'doku,net,' + ref + ',' + (r.amount - 500n) }
      await post(path, { rows: 'digiflazz,net,abc,100' }, 400)
      assert.equal((await post(path, net)).matched, 1)
      assert.equal((await post(path, net)).duplicates, 1)
      await fee('610')
      assert.equal(
        (await api('reconciliation')).filter(
          (c) => c.reason === 'FEE_DIFFERENCE',
        ).length,
        1,
      )
      assert(
        (await api('reconciliation?state=closed')).some(
          (c) => c.id === discrepancy.id && c.difference === '100',
        ),
      )
      const entries = await api(
        'reports/entries?from=2020-12-27&metric=contribution',
      )
      assert.equal(entries[0].value, '1890')
      assert.equal(entries[0].invoice, success.invoice)
    },
  )
  await t.test(
    'F88 laporan berulang, biaya, refund, pengiriman dan referensi asing',
    async () => {
      const { reveal } = require('../dist/jobs/state')
      const r = success.payment.receipts.find((r) => r.primary)
      async function code(receipt) {
        const e = await db.providerEvent.findUniqueOrThrow({
          where: { id: receipt.eventId },
        })
        return JSON.parse(reveal(e.body)).emoney_payment.approval_code.trim()
      }
      const ref = await code(r)
      const refund = success.payment.receipts.find((r) => !r.primary)
      const rows = [
        'doku,receipt,' + ref + ',' + r.amount,
        'doku,fee,' + ref + ',610',
        'doku,refund,' + (await code(refund)) + ',' + refund.amount,
        'digiflazz,delivery,' +
          success.delivery.ref +
          ',' +
          success.delivery.actualCost,
        'mayar,receipt,' + ref + ',' + r.amount,
        'doku,receipt,' + ref + ',1',
      ].join('\n')
      const path = 'reconciliation/import'
      await post(path, { rows: rows + '\ndoku,fee,x,1.5' }, 400)
      const results = await Promise.all([
        post(path, { rows }),
        post(path, { rows }),
      ])
      results.sort((a, b) => a.duplicates - b.duplicates)
      const counts = ({ matched, discrepancies, duplicates }) => ({
        matched,
        discrepancies,
        duplicates,
      })
      assert.deepEqual(results.map(counts), [
        { matched: 4, discrepancies: 2, duplicates: 0 },
        { matched: 0, discrepancies: 0, duplicates: 6 },
      ])
      const cases = (await api('reconciliation')).filter((c) =>
        c.reason.startsWith('STATEMENT_'),
      )
      assert.equal(cases.length, 2)
      assert(
        cases.every(
          (c) =>
            c.importId === results[0].importId &&
            c.rowNumber === (c.invoice ? 6 : 5),
        ),
      )
      assert.notEqual(results[0].importId, results[1].importId)
      assert.equal(
        (
          await db.audit.findUniqueOrThrow({
            where: { id: results[0].importId },
          })
        ).action,
        'STATEMENT_IMPORT',
      )
      await api(
        'cases/' + cases[0].id,
        {
          version: cases[0].version,
          assignee: 'Admin',
          note: 'Catatan disunting',
        },
        200,
        'PATCH',
      )
      const edited = (await api('reconciliation?id=' + cases[0].id))[0]
      assert.equal(edited.importId, results[0].importId)
      assert.equal(edited.rowNumber, cases[0].rowNumber)
      const records = await api('audit?importId=' + edited.importId)
      assert.deepEqual(
        records.map((a) => a.id),
        [edited.importId],
      )
      await api('audit?importId=2147483648', undefined, 400)
      assert(cases.every((c) => c.reference === '…' + ref.slice(-8)))
      const bulk = Array.from(
        { length: 100 },
        () => 'digiflazz,delivery,' + randomUUID() + ',123',
      ).join('\n')
      assert.deepEqual(counts(await post(path, { rows: bulk })), {
        matched: 0,
        discrepancies: 100,
        duplicates: 0,
      })
      assert.deepEqual(counts(await post(path, { rows: bulk })), {
        matched: 0,
        discrepancies: 0,
        duplicates: 100,
      })
      const other = orders.find(
        (o) =>
          o.supplier === 'nusademo' &&
          o.fulfillmentStatus === 'SUCCESS' &&
          o.delivery?.actualCost === 32000n,
      )
      assert.ok(other, 'Pesanan Nusa Demo dengan pengiriman sukses harus ada')
      const wrong = [
        'digiflazz,delivery,' + other.delivery.ref + ',32000',
        'nusademo,delivery,' +
          success.delivery.ref +
          ',' +
          success.delivery.actualCost,
      ].join('\n')
      assert.deepEqual(counts(await post(path, { rows: wrong })), {
        matched: 0,
        discrepancies: 2,
        duplicates: 0,
      })
      assert(cases.every((c) => c.assignee && !c.blocks))
      assert(cases.some((c) => !c.invoice && c.local === null))
      assert(
        cases.some((c) => c.invoice === success.invoice && c.provider === '1'),
      )
      const net = { rows: 'doku,net,' + ref + ',' + (r.amount - 500n) }
      const revised = await post(path, net)
      assert.equal(revised.discrepancies, 1)
      assert.equal((await post(path, net)).duplicates, 1)
      const review = (await api('reconciliation')).find(
        (c) => c.importId === revised.importId,
      )
      assert.equal(review.channel, 'doku/net')
      assert.equal(review.difference, '110')
      assert.equal(review.blocks, false)
      assert.equal(
        (await post(path, { rows: 'mayar,net,' + ref + ',1' })).discrepancies, 1,
      )
      assert.equal(await db.settlement.count({ where: { receiptId: r.id } }), 3)
    },
  )
  await t.test(
    'F87 membatasi lease per provider dan mengarantina kegagalan kelima',
    async () => {
      const { Worker } = require('../dist/jobs/worker')
      const worker = new Worker()
      const kinds = [1, 2, 3].map(() => 'event:doku-' + randomUUID())
      const due = new Date(Date.now() - 120000)
      await db.job.createMany({
        data: kinds.map((kind, i) => ({
          kind,
          provider: 'doku',
          due,
          attempts: 4,
          state: i === 2 ? 'QUEUED' : 'RUNNING',
          until: i === 2 ? null : new Date(Date.now() + 60000),
        })),
      })
      try {
        await worker.run()
        const where = { kind: kinds[2] }
        assert.equal((await db.job.findUnique({ where })).state, 'QUEUED')
        const stats = await api('reconciliation/queue')
        assert(
          stats.some(
            (s) => s.provider === 'doku' && s.age >= 120 && s.running === 2,
          ),
        )
        await db.job.delete({ where: { kind: kinds[0] } })
        await worker.run()
        await worker.run()
        assert.equal((await db.job.findUnique({ where })).state, 'FAILED')
        assert.equal(
          await db.review.count({ where: { eventId: kinds[2].slice(6) } }),
          1,
        )
      } finally {
        await db.job.deleteMany({ where: { kind: { in: kinds } } })
      }
    },
  )
  await t.test(
    'F87 arsip rusak terisolasi tanpa mengarantina tugas sehat',
    async () => {
      const { Editions } = require('../dist/modules/operations/editions')
      const editions = new Editions()
      const kind = 'edition:' + randomUUID()
      const healthy = kind + '-ok'
      await db.job.createMany({
        data: [
          { kind, result: ['bad-date'], attempts: 4, due: new Date(1) },
          {
            kind: healthy,
            result: [new Date().toISOString()],
            due: new Date(0),
          },
        ],
      })
      try {
        await editions.tick()
        assert.equal(
          (await db.job.findUnique({ where: { kind: healthy } })).state,
          'DONE',
        )
        await assert.rejects(editions.tick(), RangeError)
        const bad = await db.job.findUniqueOrThrow({ where: { kind } })
        assert.equal(
          (
            await db.audit.findFirstOrThrow({
              where: { action: 'EDITION_FAILED', target: bad.run },
            })
          ).changes.cause,
          'INVALID_PERIOD',
        )
        await editions.tick()
        assert.equal(
          (await db.job.findUnique({ where: { kind } })).state,
          'FAILED',
        )
      } finally {
        await db.job.deleteMany({ where: { kind: { in: [kind, healthy] } } })
      }
    },
  )
  await t.test(
    'F87 arsip aktif, tertunda dan karantina saat pembayaran sibuk',
    async () => {
      const {
        Editions,
        refreshEdition,
      } = require('../dist/modules/operations/editions')
      const date = new Date('2016-03-02T01:00:00Z')
      const kind = 'edition:day:2016-03-02'
      const where = { kind }
      const lease = randomUUID()
      const jobs = Array.from({ length: 12 }, () => ({
        kind: 'edition:' + randomUUID(),
        due: new Date(1),
        result: [new Date().toISOString()],
      }))
      const pay = 'pay:' + randomUUID()
      await db.job.createMany({
        data: [
          ...jobs,
          { kind: pay, due: new Date(0) },
          {
            kind,
            state: 'RUNNING',
            result: ['bad-date'],
            attempts: 3,
            lease,
            until: new Date(Date.now() + 90000),
            due: new Date(0),
          },
        ],
      })
      try {
        await new Editions().tick()
        assert.equal((await db.job.findUnique({ where })).lease, lease)
        assert.equal(
          await db.job.count({
            where: { kind: { in: jobs.map((j) => j.kind) }, state: 'DONE' },
          }),
          10,
        )
        await db.$transaction((tx) => refreshEdition(tx, date))
        assert.equal((await db.job.findUnique({ where })).attempts, 3)
        await db.job.update({ where, data: { state: 'FAILED', attempts: 5 } })
        await db.$transaction((tx) => refreshEdition(tx, date))
        assert.equal((await db.job.findUnique({ where })).state, 'FAILED')
        const run = (await db.job.findUnique({ where })).run
        assert(
          (await api('reconciliation/queue')).some((q) =>
            q.archives?.some((a) => a.run === run),
          ),
        )
        const path = 'reconciliation/archives/' + run + '/retry'
        const body = { note: 'Audit dan laporan diperiksa', verified: true }
        await post(path, { ...body, verified: false }, 400)
        await post(path, body)
        await post(path, body, 409)
        assert.equal(
          await db.audit.count({
            where: { action: 'EDITION_RETRY', target: run },
          }),
          1,
        )
        const queued = await db.job.findUnique({ where })
        assert.equal(queued.state, 'QUEUED')
        assert.equal(queued.attempts, 0)
        assert.notEqual(queued.run, run)
        assert.deepEqual(queued.result, ['2016-03-01T17:00:00.000Z'])
      } finally {
        await db.job.deleteMany({
          where: { kind: { in: [kind, pay, ...jobs.map((j) => j.kind)] } },
        })
      }
    },
  )
  await t.test(
    'F87 slot webhook tetap tersedia saat polling lambat',
    async () => {
      const { Worker } = require('../dist/jobs/worker')
      const { protect } = require('../dist/jobs/state')
      const id = 'doku-' + randomUUID()
      const kinds = [
        'pay:' + randomUUID(),
        'pay:' + randomUUID(),
        'event:' + id,
      ]
      await db.providerEvent.create({
        data: {
          id,
          provider: 'doku',
          body: protect(JSON.stringify({ transaction: { status: 'PENDING' } })),
          received: new Date(),
        },
      })
      await db.job.createMany({
        data: kinds.map((kind, i) => ({
          kind,
          provider: 'doku',
          due: new Date(i),
          ...(i
            ? {}
            : {
                state: 'RUNNING',
                lease: randomUUID(),
                until: new Date(Date.now() + 60000),
              }),
        })),
      })
      try {
        await new Worker().run()
        assert(
          (await db.providerEvent.findUniqueOrThrow({ where: { id } }))
            .processed,
        )
        assert.equal(
          (await db.job.findUniqueOrThrow({ where: { kind: kinds[1] } })).state,
          'QUEUED',
        )
      } finally {
        await db.job.deleteMany({ where: { kind: { in: kinds } } })
        await db.providerEvent.delete({ where: { id } })
      }
    },
  )
  await t.test(
    'F87 lease kelima kedaluwarsa dan antrean tanpa lease',
    async () => {
      const { Editions } = require('../dist/modules/operations/editions')
      const kinds = ['edition:' + randomUUID(), 'edition:' + randomUUID()]
      await db.job.createMany({
        data: kinds.map((kind, i) => ({
          kind,
          state: 'RUNNING',
          attempts: 4,
          due: new Date(i),
          result: [new Date().toISOString()],
          ...(i ? {} : { lease: randomUUID(), until: new Date(0) }),
        })),
      })
      try {
        const q = (await api('reconciliation/queue')).find(
          (q) => q.task === 'edition',
        )
        assert(q.waiting >= 2 && !q.running)
        await new Editions().tick()
        const failed = await db.job.findUniqueOrThrow({
          where: { kind: kinds[0] },
        })
        assert.equal(failed.state, 'FAILED')
        assert.equal(
          (
            await db.audit.findFirstOrThrow({
              where: { action: 'EDITION_FAILED', target: failed.run },
            })
          ).changes.cause,
          'LEASE_EXPIRED',
        )
        await new Editions().tick()
        assert.equal(
          (await db.job.findUniqueOrThrow({ where: { kind: kinds[1] } })).state,
          'DONE',
        )
      } finally {
        await db.job.deleteMany({ where: { kind: { in: kinds } } })
      }
    },
  )
}
