const privatePage = {
  ssr: false,
  headers: {
    'cache-control': 'private, no-store',
    'referrer-policy': 'no-referrer',
  },
}
export default defineNuxtConfig({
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
    '/admin/**': privatePage,
  },
  runtimeConfig: {
    public: {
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
      meta: [{ name: 'robots', content: 'noindex' }],
    },
  },
})
