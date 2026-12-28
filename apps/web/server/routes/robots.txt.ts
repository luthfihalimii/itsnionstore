import { siteOrigin } from '../../shared/site'
export default defineEventHandler((event) => {
  const site = siteOrigin(useRuntimeConfig(event).public.siteUrl)
  setResponseHeader(event, 'Content-Type', 'text/plain; charset=utf-8')
  return (
    'User-agent: *\n' +
    (site ? 'Allow: /\nSitemap: ' + site + '/sitemap.xml\n' : 'Disallow: /\n')
  )
})
