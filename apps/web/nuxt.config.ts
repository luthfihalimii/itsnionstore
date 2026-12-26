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
    '/': { prerender: process.env.NITRO_PRESET === 'cloudflare_module' },
    '/checkout': privatePage,
    '/bantuan': { prerender: process.env.NITRO_PRESET === 'cloudflare_module' },
    '/bantuan/pulihkan': privatePage,
    '/simulasi/**': privatePage,
    '/invoice/**': privatePage,
    '/admin/**': {
      ssr: false,
      headers: {
        'cache-control': 'private, no-store',
        'referrer-policy': 'no-referrer',
      },
    },
  },
  runtimeConfig: {
    public: {
      supportUrl: '',
      supportHours: '',
      api: 'http://localhost:3001/api/v1/admin/',
    },
  },
  app: {
    head: {
      htmlAttrs: { lang: 'id' },
      title: 'Toko top-up',
      meta: [{ name: 'robots', content: 'noindex' }],
    },
  },
})
