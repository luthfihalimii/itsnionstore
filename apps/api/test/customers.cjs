const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')

module.exports = async function customers(t, db, { call, jar }, mail) {
  const email = 'buyer@example.test',
    password = randomUUID()
  const second = {},
    other = {}
  const request = (session, path, body, status = body ? 201 : 200, attempt) =>
    call(path, status, body, attempt, false, session)
  const code = () => mail.at(-1).content.match(/[a-f0-9]{32}/)[0]
  const login = { email, password }
  const guest = { ...jar }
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
      const list = await request(second, 'customer/targets')
      assert.equal(list.items.length, 2)
      assert(!JSON.stringify(list).includes(data.playerId))
      const path = 'customer/targets/' + a.id
      await request(other, path + '/use', {}, 404)
      assert.equal((await request(second, path + '/use', {})).zoneId, '123')
      assert.equal(
        (await request(second, 'customer/targets/' + b.id + '/use', {})).zoneId,
        '456',
      )
      await request(second, path, { ...data, zoneId: '789' })
      assert.equal((await request(jar, path + '/use', {})).zoneId, '789')
      await request(second, path + '/remove', {})
      await request(jar, path + '/use', {}, 404)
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
      const key = randomUUID()
      const accountId = (await request(jar, 'customer')).id
      const [a, b] = await Promise.all(
        [jar, second].map((d) =>
          request(d, 'orders', { ...input, accountId }, [200, 201], key),
        ),
      )
      assert.equal(a.invoice, b.invoice)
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
      const { invoice } = await request(
        guest,
        'orders',
        input,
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
        await db.reservation.updateMany({
          where: { order: { invoice } },
          data: { releasedAt: new Date() },
        })
      }
    },
  )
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
      await request(jar, 'customer/google/start', { password: 'wrong' }, 401)
      await oauth(jar, { password }, 'same')
      await oauth(device, {}, 'same')
      assert.equal((await request(device, 'customer')).email, email)
      await request(jar, 'customer/google/unlink', { password })
      await request(device, 'customer/logout', {})
      await oauth(device, {}, 'same', 409)
      await oauth(device, {}, 'new')
      await request(device, 'customer/google/unlink', { password }, 409)
    },
  )
  await t.test(
    'F35 reset mencabut sesi, tidak bisa dipakai ulang',
    async () => {
      await request(jar, 'customer/forgot', { email })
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
}
