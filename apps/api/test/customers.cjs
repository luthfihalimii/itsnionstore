const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')

module.exports = async function customers(t, db, { call, jar }, mail, api) {
  const email = 'buyer@example.test',
    password = randomUUID()
  const second = {},
    other = {}
  const request = (session, path, body, status = body ? 201 : 200, attempt) =>
    call(path, status, body, attempt, false, session, '192.0.2.3')
  const code = () => mail.at(-1).content.match(/[a-f0-9]{32}/)[0]
  const login = { email, password }
  const guest = { ...jar }
  await t.test('SA-02 kuota pendaftaran menahan pengiriman sebelum Mailketing', async () => {
    const recipients = Array.from({ length: 30 }, () => randomUUID())
    await db.codeRequest.createMany({
      data: recipients.map(recipient => ({ recipient, sent: new Date() })),
    })
    const count = mail.length
    try {
      await request(jar, 'customer/register', { email: 'quota@example.test' }, 429)
      assert.equal(mail.length, count)
    } finally {
      await db.codeRequest.deleteMany({ where: { recipient: { in: recipients } } })
    }
  })
  await t.test(
    'F35 Mailketing gagal dan kode kedaluwarsa ditolak',
    async () => {
      await request(
        jar,
        'customer/register',
        { email: 'reject@example.test' },
        503,
      )
      await request(jar, 'customer/verify', { code: code(), password }, 400)
      const expired = 'expired@example.test'
      await request(jar, 'customer/register', { email: expired })
      await request(jar, 'customer/register', { email: expired }, 429)
      await db.customerCode.updateMany({
        where: { email: expired },
        data: { expires: new Date(0) },
      })
      await request(jar, 'customer/verify', { code: code(), password }, 400)
    },
  )
  await t.test(
    'F35 Mailketing, verifikasi sekali pakai dan dua perangkat',
    async () => {
      await request(jar, 'customer/register', { email })
      assert.equal(mail.at(-1).recipient, email)
      await request(jar, 'customer/login', login, 401)
      const verify = { code: code(), password }
      const recipient = require('../dist/modules/auth/security').hash(email)
      await db.codeRequest.update({
        where: { recipient },
        data: { sent: new Date(0) },
      })
      mail.reject = true
      try {
        await request(jar, 'customer/register', { email }, 503)
        await request(jar, 'customer/verify', { code: code(), password }, 400)
      } finally {
        mail.reject = false
      }
      await request(jar, 'customer/verify', verify)
      await request(jar, 'customer/verify', verify, 400)
      await request(jar, 'customer/login', login)
      for (const device of [second, other])
        await request(device, 'guest-sessions/csrf')
      await request(second, 'customer/login', login)
      await request(other, 'customer/register', { email: 'other@example.test' })
      await request(other, 'customer/verify', { code: code(), password })
      await request(other, 'customer/login', {
        email: 'other@example.test',
        password,
      })
      assert.equal((await request(second, 'customer')).email, email)
    },
  )
  await t.test('F37 klaim tunggal, isolasi sesi dan filter', async () => {
    const history = await request(guest, 'orders/history')
    assert(history.items.length >= 2)
    const [first] = (
      await request(guest, 'orders/history?category=Token%20PLN&status=SUCCESS')
    ).items
    assert.equal(first.slug, 'pln')
    const next = history.items.find((item) => item.invoice !== first.invoice)
    const path = 'orders/' + first.invoice
    assert.equal((await request(second, 'orders/history')).items.length, 0)
    const accountId = (await request(jar, 'customer')).id
    await request(second, path + '/claim', { consent: true, accountId }, 404)
    await request(jar, path + '/claim', { consent: false, accountId }, 400)
    await request(
      jar,
      path + '/claim',
      { consent: true, accountId: randomUUID() },
      409,
    )
    await request(jar, path + '/claim', { consent: true, accountId })
    await request(second, path)
    assert.equal(
      (await request(second, path + '/reveal', {}, 200)).token.length,
      20,
    )
    await request(other, path + '/reveal', {}, 404)
    const pdf = await request(second, path + '/pdf')
    assert(!/01234567890123456789|00123456789|https?:/.test(pdf))
    await request(guest, path + '/pdf', undefined, 404)
    await request(other, path + '/pdf', undefined, 404)
    await request(guest, path + '/reveal', {}, 404)
    await request(other, path, undefined, 404)
    await request(guest, path, undefined, 404)
    await request(guest, 'orders/' + next.invoice)
    await request(second, 'orders/' + next.invoice, undefined, 404)
    assert.equal((await request(second, 'orders/history')).items.length, 1)
    assert.equal(
      (await request(second, 'orders/history?from=2001-01-01')).items.length,
      0,
    )
    await request(second, 'orders/history?status=bogus', undefined, 400)
  })
  await t.test(
    'F62 klaim voucher memindahkan akses kode ke akun pemilik',
    async () => {
      const [voucher] = (
        await request(guest, 'orders/history?category=Voucher%20game')
      ).items
      assert.equal(voucher.canRepeat, false)
      const path = 'orders/' + voucher.invoice
      const { token } = await request(guest, path + '/reveal', {}, 200)
      await request(jar, path + '/claim', {
        accountId: (await request(jar, 'customer')).id,
        consent: true,
      })
      assert.equal(
        (await request(second, path + '/reveal', {}, 200)).token,
        token,
      )
      await request(guest, path + '/reveal', {}, 404)
      await request(other, path + '/reveal', {}, 404)
      assert(!(await request(second, path + '/pdf')).includes(token))
      assert(!JSON.stringify(await api('reports/campaigns')).includes(token))
    },
  )
  await t.test(
    'F39 tujuan tersamar, zona, edit dan hapus. F45 favorit idempoten',
    async () => {
      const data = {
        accountId: (await request(jar, 'customer')).id,
        slug: 'arena',
        alias: 'Utama',
        playerId: '001234567',
        zoneId: '123',
      }
      await request(jar, 'customer/targets', data, 400)
      await db.sku.update({ where: { code: 'GAME85' }, data: { active: true } })
      await request(other, 'customer/targets', data, 409)
      const a = await request(jar, 'customer/targets', data)
      const b = await request(jar, 'customer/targets', {
        ...data,
        alias: 'Kedua',
        zoneId: '456',
      })
      const account = { accountId: data.accountId }
      const listPath = 'customer/targets?accountId=' + account.accountId
      await request(other, listPath, undefined, 409)
      const list = await request(second, listPath)
      assert.equal(list.items.length, 2)
      assert(!JSON.stringify(list).includes(data.playerId))
      const path = 'customer/targets/' + a.id
      await request(
        other,
        path + '/use',
        { accountId: (await request(other, 'customer')).id },
        404,
      )
      await request(other, path + '/use', account, 409)
      await request(other, path + '/remove', account, 409)
      assert.equal(
        (await request(second, path + '/use', account)).zoneId,
        '123',
      )
      assert.equal(
        (await request(second, 'customer/targets/' + b.id + '/use', account))
          .zoneId,
        '456',
      )
      await request(second, path, { ...data, zoneId: '789' })
      assert.equal((await request(jar, path + '/use', account)).zoneId, '789')
      await request(second, path + '/remove', account)
      await request(jar, path + '/use', account, 404)
      await db.sku.update({
        where: { code: 'GAME85' },
        data: { active: false },
      })
      const save = { accountId: data.accountId, slug: 'arena', saved: true }
      await request(other, 'customer/favorites', save, 409)
      await Promise.all(
        [jar, second].map((d) => request(d, 'customer/favorites', save)),
      )
      assert.deepEqual((await request(second, 'customer')).favorites, ['arena'])
      assert.deepEqual((await request(other, 'customer')).favorites, [])
      await request(jar, 'customer/favorites', { ...save, saved: false })
      assert.deepEqual((await request(second, 'customer')).favorites, [])
    },
  )
  await t.test(
    'F37 satu invoice untuk dua perangkat dan klaim selama checkout',
    async () => {
      const item = (await request(jar, 'products/pulsa')).choices.find(
        (c) => c.operator === 'Seluler A',
      )
      const input = {
        skuId: item.skuId,
        priceVersion: item.priceVersion,
        expectedTotal: item.total,
        destination: { phone: '081200000555' },
      }
      await request(second, 'guest-sessions', {})
      await api(
        'store/promos',
        {
          code: 'AKUN100',
          skuId: item.skuId,
          flash: false,
          discount: 100,
          minimum: 0,
          quota: 5,
          perGuest: 1,
          starts: '2020-01-01T00:00',
          ends: '2099-01-01T00:00',
        },
        201,
      )
      const key = randomUUID()
      const accountId = (await request(jar, 'customer')).id
      const promoInput = {
        ...input,
        accountId,
        promoCode: 'AKUN100',
        expectedTotal: String(BigInt(item.total) - 100n),
      }
      const [a, b] = await Promise.all(
        [jar, second].map((d) =>
          request(d, 'orders', promoInput, [200, 201], key),
        ),
      )
      assert.equal(a.invoice, b.invoice)
      for (const device of [jar, second]) {
        const refused = await request(
          device,
          'orders',
          promoInput,
          409,
          randomUUID(),
        )
        assert.match(refused.message, /akun ini/)
      }
      await request(guest, 'orders/' + a.invoice, undefined, 404)
      const source = { ...(a.status === 201 ? jar : second) }
      delete source['__Host-customer']
      await request(source, 'orders', input, 404, key)
      await request(other, 'orders/' + a.invoice, undefined, 404)
      await request(second, 'orders/' + a.invoice)
      await db.order.update({
        where: { invoice: a.invoice },
        data: { expiresAt: new Date(0) },
      })
      await new (require('../dist/modules/orders/expire').Expiry)().release()
      await api('store/campaigns', { code: 'uji-diskon' }, 201)
      const visitId = randomUUID()
      await request(guest, 'campaign-visits', {
        id: visitId,
        code: 'uji-diskon',
        skuId: item.skuId,
      })
      const { invoice } = await request(
        guest,
        'orders',
        { ...promoInput, accountId: undefined, visitId },
        201,
        randomUUID(),
      )
      const doku = require('../dist/modules/payments/doku')
      const orig = doku.createSession
      let claimed = false
      doku.createSession = async (...args) => {
        await request(jar, 'orders/' + invoice + '/claim', {
          accountId,
          consent: true,
        })
        claimed = true
        return orig(...args)
      }
      try {
        await request(guest, 'payments', { invoice }, 404, randomUUID())
        assert(claimed)
        assert.ok(
          (await request(second, 'payments', { invoice }, 200, randomUUID()))
            .url,
        )
      } finally {
        doku.createSession = orig
      }
    },
  )
  await t.test(
    'F43 persetujuan email, status terbaru, deduplikasi dan kegagalan terisolasi',
    async () => {
      const worker = new (require('../dist/jobs/worker').Worker)()
      const { queueEmail } = require('../dist/modules/customers/mailketing')
      const { id: accountId, emailUpdates } = await request(jar, 'customer')
      assert.equal(emailUpdates, false)
      const path = 'customer/email-updates'
      const enable = { accountId, enabled: true }
      await request(other, path, enable, 409)
      const order = await db.order.findFirstOrThrow({
        where: { customerId: accountId, category: 'Token PLN' },
      })
      await queueEmail(db, order, 'SUCCESS')
      assert.equal(await worker.run(true), false)
      await request(jar, path, enable)
      assert.equal((await request(second, 'customer')).emailUpdates, true)
      const count = mail.length
      await queueEmail(db, order, 'SUCCESS')
      await queueEmail(db, order, 'SUCCESS')
      await worker.run(true)
      await queueEmail(db, order, 'PAID')
      await worker.run(true)
      assert.equal(mail.length, count + 1)
      assert.equal(mail.at(-1).recipient, email)
      assert(mail.at(-1).content.includes(order.invoice))
      assert(
        !/01234567890123456789|00123456789|https?:/.test(mail.at(-1).content),
      )
      const voucher = await db.order.findFirstOrThrow({
        where: { customerId: accountId, category: 'Voucher game' },
      })
      await queueEmail(db, voucher, 'SUCCESS')
      assert(await worker.run(true))
      assert(mail.at(-1).content.includes(voucher.invoice))
      assert(mail.at(-1).content.includes('Periksa status voucher di invoice'))
      assert(!/DEMO-[0-9A-F]{12}/.test(JSON.stringify(mail.at(-1))))
      const refund = await db.refund.findFirstOrThrow({
        where: {
          automatic: false,
          status: 'REFUNDED',
          receipt: { primary: true },
        },
        include: { receipt: { select: { orderId: true } } },
      })
      const where = { id: refund.receipt.orderId }
      const refunded = await db.order.findUniqueOrThrow({ where })
      const claimPath = 'orders/' + refunded.invoice + '/claim'
      const consent = { consent: true, accountId }
      await request(jar, claimPath, consent, 404)
      // Reuse the F24 refund while preserving the guest recovery fixture for Chromium.
      try {
        const owned = await db.order.update({
          where,
          data: { customerId: accountId },
        })
        await queueEmail(db, owned, refund.id)
        await worker.run(true)
      } finally {
        await db.order.update({
          where,
          data: { customerId: refunded.customerId },
        })
      }
      assert.equal(mail.at(-1).subject, 'Dana dikembalikan')
      assert(mail.at(-1).content.includes('Rp24.500'))
      assert(!/bukti-rahasia|001234567|https?:/.test(mail.at(-1).content))
      const { invoice } = await request(
        second,
        'orders/history?category=Pulsa&status=PENDING',
      ).then((r) => r.items[0])
      await request(second, 'payments/simulate', { invoice }, 200)
      await worker.run()
      await worker.run(true)
      assert.equal(mail.at(-1).subject, 'Pembayaran diterima')
      await worker.run()
      mail.reject = true
      try {
        for (let i = 0; i < 5; i++) {
          await db.job.updateMany({
            where: { kind: { startsWith: 'mail:' }, state: 'QUEUED' },
            data: { due: new Date(0) },
          })
          assert.equal(await worker.run(true), true)
        }
      } finally {
        mail.reject = false
      }
      assert.equal(await worker.run(true), false)
      const profile = await request(second, 'customer')
      assert(!profile.emailUpdates && profile.emailFailed)
      const ticket = await request(second, 'orders/' + invoice)
      assert.equal(ticket.fulfillmentStatus, 'SUCCESS')
      const campaign = (await api('reports/campaigns')).find(
        (r) => r.code === 'uji-diskon',
      )
      assert.equal(campaign.discount, '100')
      assert.equal(campaign.sales, ticket.total)
      assert.equal(campaign.delivered, 1)
      assert.equal(
        (await api('store')).promos.find((p) => p.code === 'AKUN100').used,
        1,
      )
      assert.equal(ticket.caseStatus, 'NONE')
      await request(jar, path, enable)
      await queueEmail(db, order, 'SUCCESS')
      await request(jar, path, { ...enable, enabled: false })
      const length = mail.length
      await worker.run(true)
      assert.equal(mail.length, length)
    },
  )
  await require('./loyalty.cjs')(t, db, api, request, other, second)
  await t.test(
    'F36 Google batal, email sama, tautkan dan lepas dengan sandi',
    async () => {
      const oauth = async (device, body, code, status = 201) => {
        const start = await request(device, 'customer/google/start', body)
        const state = new URL(start.url).searchParams.get('state')
        await request(device, 'customer/google/finish', { state, code }, status)
      }
      const device = {}
      await request(device, 'guest-sessions/csrf')
      await oauth(device, {}, '', 400)
      await oauth(device, {}, 'same', 409)
      const accountId = (await request(jar, 'customer')).id
      await request(
        other,
        'customer/google/start',
        { accountId, password },
        409,
      )
      await request(
        jar,
        'customer/google/start',
        { accountId, password: 'wrong' },
        401,
      )
      await oauth(jar, { accountId, password }, 'same')
      await oauth(device, {}, 'same')
      assert.equal((await request(device, 'customer')).email, email)
      await request(
        other,
        'customer/google/unlink',
        { accountId, password },
        409,
      )
      await request(jar, 'customer/google/unlink', { accountId, password })
      await request(device, 'customer/logout', {})
      await oauth(device, {}, 'same', 409)
      await oauth(device, {}, 'new')
      await request(
        device,
        'customer/google/unlink',
        { accountId: (await request(device, 'customer')).id, password },
        409,
      )
    },
  )
  await t.test(
    'F35 reset mencabut sesi, tidak bisa dipakai ulang',
    async () => {
      const count = mail.length
      const unknown = 'unknown@example.test'
      const quota = await db.codeRequest.count({ where: { charged: true } })
      const accepted = await request(jar, 'customer/forgot', { email: unknown })
      assert.equal(await db.codeRequest.count({ where: { charged: true } }), quota)
      await call('customer/forgot', 429, { email: unknown }, undefined, false, jar, '192.0.2.80')
      assert.equal(mail.length, count)
      const recipient = require('../dist/modules/auth/security').hash(email)
      await db.codeRequest.updateMany({
        where: { recipient },
        data: { sent: new Date(0) },
      })
      const waitFor = async (check) => {
        for (let i = 0; i < 100; i++) {
          if (await check()) return
          await new Promise(resolve => setTimeout(resolve, 20))
        }
        assert.fail('Pengiriman kode tidak selesai')
      }
      const otherEmail = 'other@example.test'
      await db.codeRequest.updateMany({
        where: { recipient: require('../dist/modules/auth/security').hash(otherEmail) },
        data: { sent: new Date(0) },
      })
      mail.reject = true
      try {
        assert.deepEqual(await call('customer/forgot', 201, { email: otherEmail },
          undefined, false, jar, '192.0.2.81'), accepted)
        await waitFor(() => mail.length > count)
        assert.equal(await db.customerCode.count({ where: { email: otherEmail, purpose: 'reset' } }), 0)
      } finally {
        mail.reject = false
      }
      assert.deepEqual(await request(jar, 'customer/forgot', { email }), accepted)
      await waitFor(() => db.customerCode.count({ where: { email, purpose: 'reset' } }))
      const reset = { code: code(), password: randomUUID() }
      await request(jar, 'customer/verify', reset, 400)
      await request(jar, 'customer/reset', reset)
      await request(jar, 'customer/reset', reset, 400)
      await request(second, 'customer/targets', undefined, 401)
      assert.equal((await request(second, 'customer')).email, undefined)
      assert.equal(second['__Host-customer'], '')
      await request(jar, 'customer/login', login, 401)
      await request(jar, 'customer/login', { email, password: reset.password })
      const old = { ...jar }
      await request(jar, 'customer/logout', {})
      await request(old, 'customer/targets', undefined, 401)
    },
  )
  await t.test('SA-02 kuota pemulihan penuh tidak memengaruhi respons publik', async () => {
    const known = 'reset-budget@example.test'
    const unknown = 'reset-unknown@example.test'
    await db.customer.create({ data: { email: known } })
    const recipients = Array.from({ length: 10 }, () => randomUUID())
    await db.codeRequest.createMany({
      data: recipients.map(recipient => ({ recipient, sent: new Date(), reset: true })),
    })
    const send = (path, email, status = 201) =>
      call('customer/' + path, status, { email }, undefined, false, jar, '192.0.2.82')
    const count = mail.length
    try {
      assert.deepEqual(await send('forgot', known), await send('forgot', unknown))
      await send('forgot', known, 429)
      await send('forgot', unknown, 429)
      await send('register', 'separate@example.test')
      assert.equal(mail.length, count + 1)
      assert.equal(mail.at(-1).recipient, 'separate@example.test')
    } finally {
      await db.codeRequest.deleteMany({ where: { recipient: { in: recipients } } })
    }
  })
  await t.test('SA-02 alamat asing tidak memenuhi antrean saat pengiriman tertahan', async () => {
    const addresses = ['first-queue@example.test', 'next-queue@example.test']
    await db.customer.createMany({ data: addresses.map(email => ({ email })) })
    const requestReset = (email, ip) =>
      call('customer/forgot', 201, { email }, undefined, false, jar, ip)
    const changed = 'changed-queue@example.test'
    await db.customer.create({ data: { email: changed } })
    const started = Promise.withResolvers()
    const release = Promise.withResolvers()
    mail.hold = { started, release }
    try {
      const accepted = await requestReset(addresses[0], '192.0.2.84')
      const timeout = setTimeout(() => started.reject(Error('Mail mock belum aktif')), 5000)
      try {
        await started.promise
      } finally {
        clearTimeout(timeout)
      }
      for (let i = 0; i < 10; i++)
        assert.deepEqual(await requestReset('none' + i + '@example.test', '192.0.2.85'), accepted)
      assert.equal(mail.at(-1).recipient, addresses[0])
      assert.deepEqual(await requestReset(changed, '192.0.2.84'), accepted)
      await db.customer.update({ where: { email: changed }, data: { email: 'renamed-queue@example.test' } })
      assert.deepEqual(await requestReset(addresses[1], '192.0.2.84'), accepted)
    } finally {
      delete mail.hold
      release.resolve()
    }
    const where = { email: { in: addresses }, purpose: 'reset' }
    for (let i = 0; i < 100 && await db.customerCode.count({ where }) < 2; i++)
      await new Promise(resolve => setTimeout(resolve, 20))
    assert.equal(await db.customerCode.count({ where }), 2)
    assert.deepEqual(mail.slice(-2).map(m => m.recipient), addresses)
  })
}
