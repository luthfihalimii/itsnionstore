import { siteOrigin } from '../../shared/site'
export default defineEventHandler(async (event) => {
  const { siteUrl, api } = useRuntimeConfig(event).public
  const site = siteOrigin(siteUrl)
  const slugs = site
    ? await $fetch<string[]>(
        api.replace(/admin\/?$/, '') + 'sitemap-products',
        {
          headers: await event.context.visitorHeaders?.('sitemap-products'),
          redirect: 'error',
          timeout: 5000,
          retry: 0,
        },
      )
    : []
  const paths = site
    ? [
        '/',
        ...slugs
          .filter((s) => /^[a-z0-9-]+$/.test(s))
          .map((s) => '/produk/' + s),
      ]
    : []
  setResponseHeader(event, 'Content-Type', 'application/xml; charset=utf-8')
  return (
    '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
    paths.map((path) => '<url><loc>' + site + path + '</loc></url>').join('') +
    '</urlset>'
  )
})
