import assert from 'node:assert/strict'
import { createHmac, randomBytes } from 'node:crypto'
import { test } from 'node:test'

test('Worker SSR memakai IP Cloudflare dan mengabaikan header pengunjung', async (t) => {
  const env = {
    NUXT_PUBLIC_SITE_URL: 'https://shop.example.test',
    NUXT_PUBLIC_API: 'https://api.example.test/api/v1/admin/',
    WORKER_VISITOR_KEY: randomBytes(32).toString('hex'),
  }
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    assert.equal(
      String(url),
      'https://api.example.test/api/v1/sitemap-products',
    )
    calls.push(new Headers(opts.headers))
    return Response.json([])
  })
  const { default: worker } = await import('../.output/server/index.mjs')
  async function render(ip, cf) {
    const request = new Request(env.NUXT_PUBLIC_SITE_URL + '/sitemap.xml', {
      headers: {
        'cf-connecting-ip': ip,
        'x-forwarded-for': '192.0.2.99',
        'x-store-visitor': 'spoof',
      },
    })
    const response = await worker.fetch(Object.assign(request, { cf }), env, {
      waitUntil() {},
    })
    assert.equal(response.status, 200)
    const headers = calls.shift()
    assert.equal(headers.has('x-forwarded-for'), false)
    return headers.get('x-store-visitor')
  }
  for (const ip of ['192.0.2.32', '2001:db8::1']) {
    const header = await render(ip, { colo: 'TEST' })
    const timestamp = header.slice(0, 13)
    const data = [timestamp, ip, header.split('/')[2]].join('/')
    const mac = createHmac('sha256', env.WORKER_VISITOR_KEY)
      .update(data + '/GET/api/v1/sitemap-products')
      .digest('base64')
    assert.equal(header, data + '/' + mac)
  }
  assert.equal(await render('192.0.2.32', undefined), null)
})
