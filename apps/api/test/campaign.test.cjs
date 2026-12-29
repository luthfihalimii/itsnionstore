const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')

test('F60 urutan kunjungan, deduplikasi dan SKU pertama per tab', async () => {
  const { trackCampaign, trackSelection } =
    await import('../../web/app/composables/campaign.ts')
  const route = { path: '/', query: {} }
  const visit = { value: null }
  const requests = []
  let enter, saved
  // Nuxt injects these composables in the browser.
  Object.assign(globalThis, {
    useRoute: () => route,
    useState: () => visit,
    useCustomer: () => ({
      post: (_, body) =>
        new Promise((resolve) => requests.push({ ...body, resolve })),
    }),
    onMounted: (fn) => fn(),
    watch: (_, fn) => {
      enter = fn
    },
    sessionStorage: {
      getItem: () => saved,
      setItem: (_, value) => {
        saved = value
      },
      removeItem: () => {
        saved = undefined
      },
    },
  })
  trackCampaign()
  const open = (code) => {
    route.query.utm_campaign = code
    return enter()
  }
  const ok = { accepted: true, duration: 60000 }
  const a = open('aaa')
  requests[0].resolve(ok)
  await a
  const b = open('bbb')
  await open('bbb')
  assert.equal(requests.length, 2)
  await open('aaa')
  requests[1].resolve(ok)
  await b
  assert.equal(JSON.parse(saved).code, 'aaa')
  const next = open('bbb')
  const rejected = open('ccc')
  requests[3].resolve({ accepted: false })
  await rejected
  requests[2].resolve(ok)
  await next
  assert.equal(visit.value.code, 'bbb')
  const first = randomUUID(),
    second = randomUUID()
  const posted = []
  const send = async (_, body) => {
    posted.push(body.skuId)
    if (body.skuId === first) throw Error('SKU tidak aktif')
    return ok
  }
  await Promise.all(
    [first, second, randomUUID()].map((id) =>
      trackSelection(visit.value, id, send),
    ),
  )
  assert.deepEqual(posted, [first, second])
  const old = open('aaa')
  const latest = open('ddd')
  requests[5].resolve(ok)
  await latest
  requests[4].resolve(ok)
  await old
  assert.equal(visit.value.code, 'ddd')
  await trackSelection(visit.value, second, send)
  assert.deepEqual(posted, [first, second, second])
  const returning = open('aaa')
  const intermediate = open('bbb')
  await open('aaa')
  requests[7].resolve(ok)
  await intermediate
  assert.equal(JSON.parse(saved).code, 'ddd')
  requests[6].resolve(ok)
  await returning
  assert.equal(visit.value.code, 'aaa')
  const accepted = open('bbb')
  const invalid = open('ccc')
  requests[8].resolve(ok)
  await accepted
  assert.equal(visit.value.code, 'aaa')
  requests[9].resolve({ accepted: false })
  await invalid
  assert.equal(visit.value.code, 'bbb')
})
