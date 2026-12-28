export function siteOrigin(value: string) {
  if (!value) return ''
  const url = new URL(value)
  if (
    value !== url.origin ||
    !(
      url.protocol === 'https:' ||
      (url.protocol === 'http:' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    )
  )
    throw Error(
      'NUXT_PUBLIC_SITE_URL harus berupa origin HTTPS atau localhost tanpa garis miring akhir.',
    )
  return url.origin
}
