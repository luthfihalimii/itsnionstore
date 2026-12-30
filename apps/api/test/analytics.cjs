const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { Prisma } = require('@prisma/client')
const { performanceRows } = require('../dist/modules/operations/analytics')
const { contribution } = require('../dist/modules/operations/reports')
const { Telegram } = require('../dist/modules/operations/telegram')

module.exports = async (t, db, api) => {
  await t.test(
    'F73 satu sampel per referensi, umur pending dan P95 hasil final',
    async () => {
      const samples = Array.from({ length: 100 }, (_, i) => ({
        sku: 'GAME85',
        started: new Date(0),
        finished: i < 95 ? new Date((i + 1) * 1000) : null,
        status: i < 92 ? 'SUCCESS' : i < 95 ? 'FAILED' : 'PROCESSING',
        reasons: i < 95 ? [] : ['DELIVERY_PENDING', 'DELIVERY_PENDING'],
      }))
      const input = (rows) => Prisma.sql`SELECT sku, started, finished, status,
        reasons
        FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
        AS t(sku text, started timestamp, finished timestamp, status text, reasons text[])`
      const [row] = await performanceRows(input(samples), new Date(120000))
      assert.deepEqual(
        [
          row.count,
          row.success,
          row.failed,
          row.pending,
          row.oldestMs,
          row.p95Ms,
          row.timed,
        ],
        [100, 92, 3, 5, 120000, 91000, 95],
      )
      assert.equal(row.causes.DELIVERY_PENDING, 5)
      assert.equal(
        (await performanceRows(input(samples.slice(-1)), new Date()))[0].p95Ms,
        null,
      )
      await api(
        'reports/suppliers?from=2020-01-01&to=2020-05-01',
        undefined,
        400,
      )
      await api('reports/suppliers?from=2020-02-31', undefined, 400)
      const report = await api('reports/suppliers')
      assert(report.rows.some((r) => r.supplier === 'Simulasi' && r.count))
      const byProvider = await api('reports/suppliers?group=provider')
      for (const provider of byProvider.rows) {
        assert.equal(provider.sku, null)
        const rows = report.rows.filter((r) => r.supplier === provider.supplier)
        for (const key of ['count', 'success', 'failed', 'pending'])
          assert.equal(
            provider[key],
            rows.reduce((sum, r) => sum + r[key], 0),
          )
      }
      const overview = await api('reports/supplier-overview')
      const primary = overview.providers.find(
        (p) => p.provider === 'digiflazz',
      ).stats
      const cutoff = new Date(Date.parse(overview.at) - 86400000)
      const deliveries = await db.delivery.findMany({
        where: {
          started: { gte: cutoff, lt: new Date(overview.at) },
          order: { supplier: 'digiflazz' },
        },
        select: {
          order: {
            select: { supplierCode: true, _count: { select: { lines: true } } },
          },
        },
      })
      assert(deliveries.some((d) => d.order.supplierCode.startsWith('BILL-')))
      const rejected = await db.supplierRoute.count({
        where: {
          initial: 'digiflazz',
          rejectedRef: { not: null },
          switchedAt: { gte: cutoff, lt: new Date(overview.at) },
        },
      })
      assert.equal(
        primary.count,
        rejected +
          deliveries.reduce((n, d) => n + Math.max(1, d.order._count.lines), 0),
      )
      assert(!JSON.stringify(report).includes('001234567'))
    },
  )
  await t.test(
    'F85 gangguan terisolasi dan kesalahan input tidak memengaruhi bukti',
    async () => {
      const { health } = require('../dist/modules/operations/suppliers')
      const rows = await performanceRows(
        Prisma.sql`
      SELECT supplier, 'GAME170' AS sku, timestamp '2026-01-01' AS started,
        timestamp '2026-01-01' + i * interval '1 second' AS finished,
        CASE WHEN i=6 OR (supplier='nusademo' AND i>2) THEN 'FAILED' ELSE 'SUCCESS' END AS status,
        CASE WHEN i=6 THEN ARRAY['INPUT_ERROR'] WHEN supplier='nusademo' AND i>2 THEN ARRAY['SUPPLIER_FAILED'] ELSE ARRAY[]::text[] END AS reasons
      FROM generate_series(1,6) i CROSS JOIN (VALUES ('digiflazz'),('nusademo')) s(supplier)
    `,
        new Date(),
        true,
        true,
      )
      const wallet = { enabled: true, valid: true, catalogValid: true }
      const nusa = rows.find((r) => r.supplier === 'Nusa Demo')
      assert.equal(nusa.avgMs, 3500)
      assert.equal(health(wallet, nusa), 'Terganggu')
      assert.equal(
        health(
          wallet,
          rows.find((r) => r.supplier === 'Simulasi'),
        ),
        'Normal',
      )
    },
  )
  await t.test(
    'F74 potongan sekali, biaya aktual dan estimasi, kontribusi negatif dan modal kosong',
    async () => {
      const order = {
        total: 24500n - 1000n,
        discount: 1000n,
        fee: 500n,
        lines: [],
        delivery: { actualCost: 22000n },
        payment: {
          receipts: [{ primary: true, settlements: [{ fee: 600n }] }],
        },
      }
      assert.equal(contribution(order).value, 900n)
      order.payment.receipts[0].settlements = []
      assert.equal(contribution(order).value, 1000n)
      assert(contribution(order).estimated)
      order.delivery.actualCost = 23500n
      assert.equal(contribution(order).value, -500n)
      order.delivery.actualCost = null
      assert.equal(contribution(order).value, null)
      await api('reports/contribution?group=destination', undefined, 400)
      await api(
        'reports/contribution?from=2020-02-01&to=2020-05-31',
        undefined,
        400,
      )
      const { totals } = await api('reports')
      for (const group of ['sku', 'category', 'channel', 'campaign']) {
        const { rows } = await api('reports/contribution?group=' + group)
        assert(rows.length)
        for (const key of ['sales', 'cost', 'contribution']) {
          const sum = rows.reduce(
            (total, r) =>
              total === null || r.current[key] === null
                ? null
                : total + BigInt(r.current[key]),
            0n,
          )
          assert.equal(
            sum === null ? null : String(sum),
            totals[key],
            group + ' ' + key,
          )
        }
      }
    },
  )
}

module.exports.alerts = async (t, db) => {
  await t.test(
    'F79 kanal terdaftar, simulasi, deduplikasi serentak, retry dan pemulihan',
    async (ctx) => {
      const messages = []
      const warnings = []
      ctx.mock.method(console, 'warn', (...args) =>
        warnings.push(args.join(' ')),
      )
      let fail = false
      ctx.mock.method(global, 'fetch', async (url, options) => {
        messages.push({ url, ...options, json: JSON.parse(options.body) })
        if (fail) throw Error('offline ' + url)
        return Response.json({ ok: true })
      })
      const where = { id: 1 }
      const original = await db.account.findUniqueOrThrow({ where })
      const token = '123:' + randomUUID()
      const job = { kind: 'telegram' }
      const bot = new Telegram()
      const retry = () =>
        db.job.update({ where: job, data: { due: new Date(0) } })
      try {
        process.env.TELEGRAM_BOT_TOKEN = token
        process.env.TELEGRAM_ADMIN_CHAT_ID = '-100123'
        await bot.tick()
        assert.equal(messages.length, 0)
        process.env.SUPPLIER = 'digiflazz'
        await db.account.update({
          where,
          data: {
            observed: new Date(),
            catalogAt: new Date(),
            balance: 2000n,
            verified: true,
          },
        })
        await Promise.all(Array.from({ length: 10 }, () => bot.tick()))
        assert.equal(messages.length, 1)
        const [first] = messages
        assert.equal(
          first.url,
          'https://api.telegram.org/bot' + token + '/sendMessage',
        )
        assert.equal(first.json.chat_id, '-100123')
        assert.equal(
          first.json.text,
          'ItsNionStore · Saldo supplier menipis\n' +
            process.env.WEB_ORIGIN +
            '/admin',
        )
        assert(!first.body.includes(token))
        await retry()
        await bot.tick()
        assert.equal(messages.length, 1)
        await db.job.update({
          where: job,
          data: {
            due: new Date(0),
            result: {
              state: 'Saldo supplier menipis',
              sent: Date.now() - 16 * 60000,
            },
          },
        })
        await bot.tick()
        assert.equal(messages.length, 2)
        await db.account.update({ where, data: { observed: new Date(0) } })
        await retry()
        await bot.tick()
        assert.equal(messages.length, 3)
        assert.match(
          messages.at(-1).json.text,
          /Saldo belum terverifikasi, Saldo terakhir tercatat rendah/,
        )
        await db.account.update({
          where,
          data: { balance: 50000n, observed: new Date() },
        })
        fail = true
        await retry()
        await bot.tick()
        const failed = await db.job.findUniqueOrThrow({ where: job })
        assert.equal(failed.state, 'FAILED')
        assert(failed.due > new Date())
        assert.match(warnings.at(-1), /jaringan/)
        assert(!warnings.join(' ').includes(token))
        fail = false
        await retry()
        await bot.tick()
        assert.equal(messages.length, 5)
        assert.match(messages.at(-1).json.text, /Layanan pulih/)
        for (const enabled of [false, true]) {
          await db.account.update({ where, data: { enabled } })
          await db.job.update({
            where: job,
            data: {
              due: new Date(0),
              result: { state: 'DigiFlazz terganggu', sent: 0 },
            },
          })
          await bot.tick()
          const cleared = await db.job.findUniqueOrThrow({ where: job })
          assert.equal(cleared.result.state, '')
          assert.doesNotMatch(
            messages.at(-1).json.text,
            /Layanan pulih|perlu verifikasi/,
          )
          const count = messages.length
          await retry()
          await bot.tick()
          assert.equal(messages.length, count)
        }
        assert.equal(
          (await db.job.findUniqueOrThrow({ where: job })).state,
          'DONE',
        )
        let status = 'Terganggu'
        ctx.mock.method(
          require('../dist/modules/operations/suppliers'),
          'health',
          () => status,
        )
        const tick = async () => {
          await retry()
          await bot.tick()
        }
        await tick()
        assert.match(messages.at(-1).json.text, /DigiFlazz terganggu/)
        status = 'Perlu verifikasi'
        await tick()
        assert.match(
          messages.at(-1).json.text,
          /Status DigiFlazz · Perlu verifikasi/,
        )
        const count = messages.length
        await tick()
        assert.equal(messages.length, count)
        status = 'Normal'
        fail = true
        await tick()
        assert.equal(
          (await db.job.findUniqueOrThrow({ where: job })).result
            .recoveryPending,
          true,
        )
        fail = false
        await tick()
        assert.match(messages.at(-1).json.text, /Layanan pulih/)
        await tick()
        assert.equal(messages.length, count + 2)
      } finally {
        process.env.SUPPLIER = 'fixture'
        delete process.env.TELEGRAM_BOT_TOKEN
        delete process.env.TELEGRAM_ADMIN_CHAT_ID
        await db.account.update({ where, data: original })
      }
    },
  )
}
