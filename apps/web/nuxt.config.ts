if (!['true', 'false'].includes(process.env.PRIVATE_STAGING ?? 'false'))
  throw Error('PRIVATE_STAGING harus true atau false')

const privatePage = {
  ssr: false,
  headers: {
    'cache-control': 'private, no-store',
    'referrer-policy': 'no-referrer',
    'x-robots-tag': 'noindex, nofollow',
  },
}
export default defineNuxtConfig({
  // Caddy admits only tester IPs on private staging, so fetch data in the browser.
  ssr: process.env.PRIVATE_STAGING !== 'true',
  compatibilityDate: '2026-01-01',
  modules: ['@nuxt/ui'],
  css: ['~/assets/main.css'],
  devtools: { enabled: false },
  ui: { colorMode: false },
  routeRules: {
    '/**': {
      headers: { 'content-security-policy': "frame-ancestors 'none'" },
    },
    '/checkout': privatePage,
    '/akun': privatePage,
    '/akun/**': privatePage,
    '/favorit': privatePage,
    '/riwayat': privatePage,
    '/bantuan/pulihkan': privatePage,
    '/simulasi/**': privatePage,
    '/invoice/**': privatePage,
    '/admin': privatePage,
    '/admin/**': privatePage,
  },
  runtimeConfig: {
    trustedProxyIp: '',
    public: {
      siteUrl: '',
      supportUrl: '',
      supportHours: '',
      turnstileSiteKey: '',
      r2Url: '',
      api: 'http://localhost:3001/api/v1/admin/',
    },
  },
  app: {
    head: {
      htmlAttrs: { lang: 'id' },
      title: 'ItsNionStore',
    },
  },
})
