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
  const failed = orders.find((o) => o.fulfillmentStatus === 'FAILED')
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
      const data = { assignee: 'Petugas', note: 'Periksa mutasi' }
      const ids = await Promise.all([
        post('cases', data),
        post('cases', { ...data, invoice: success.invoice }),
      ])
      await db.review.updateMany({
        where: { id: { in: ids.map((x) => x.id) } },
        data: { opened: new Date(Date.now() - 901000) },
      })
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
      await scan.tick()
      await scan.tick()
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
}
