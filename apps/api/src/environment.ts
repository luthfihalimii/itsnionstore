import { configureMayar } from './modules/payments/mayar'
import { client, configure } from './modules/payments/doku'
import { hash, key } from './modules/auth/security'
import { fixture, localPayments } from './modules/catalog/provider'
import { isIP } from 'node:net'
import { amount, setting } from './db'
import { checkOrderSettings } from './modules/orders/orders'
import { minutes } from './modules/customers/session'

// Run before binding the supplier account or starting scheduled jobs.
export function validateEnvironment() {
  const mode = process.env.APP_ENV ?? 'development'
  const node = process.env.NODE_ENV ?? 'development'
  if (mode === 'production' || node === 'production')
    throw Error(
      'Produksi diblokir sampai pembayaran dan supplier live tersedia.',
    )
  if (!['development', 'staging'].includes(mode)) throw Error('APP_ENV')
  if (!['development', 'test'].includes(node)) throw Error('NODE_ENV')
  const port = process.env.PORT ?? '3001'
  if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535)
    throw Error('PORT')
  const origin = setting('WEB_ORIGIN')
  if (!URL.canParse(origin)) throw Error('WEB_ORIGIN')
  const url = new URL(origin)
  if (
    origin !== url.origin ||
    (url.protocol !== 'https:' &&
      !(
        url.protocol === 'http:' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
      ))
  )
    throw Error('WEB_ORIGIN harus berupa origin HTTPS atau HTTP lokal.')
  const proxy = process.env.TRUSTED_PROXY_IP?.trim()
  if (proxy && !isIP(proxy)) throw Error('TRUSTED_PROXY_IP')
  const visitorKey = process.env.WORKER_VISITOR_KEY
  if (visitorKey && (!proxy || !/^[a-f0-9]{64}$/i.test(visitorKey)))
    throw Error('WORKER_VISITOR_KEY / TRUSTED_PROXY_IP')
  key()
  checkOrderSettings()
  configure()
  configureMayar()
  let source = 'fixture'
  if (!fixture()) {
    source = 'digiflazz:' + setting('DIGIFLAZZ_USERNAME')
    setting('DIGIFLAZZ_KEY')
  } else if (!localPayments()) source = 'fixture:doku:' + hash(client())
  if (process.env.MAYAR_ENABLED === 'true')
    source += ':mayar:' + hash(client() + ':' + setting('MAYAR_MERCHANT_ID'))
  for (const k of [
    'CHANNEL_FEE',
    'MIN_MARGIN',
    'BALANCE_BUFFER',
    'BALANCE_WARNING',
  ])
    amount(k)
  for (const k of ['SESSION_MINUTES', 'CHALLENGE_MINUTES'])
    if (!amount(k) || amount(k) > 525600n) throw Error(k)
  if (mode === 'staging' && url.protocol !== 'https:')
    throw Error('WEB_ORIGIN staging wajib HTTPS')
  if (
    visitorKey &&
    ['MFA_KEY', 'DESTINATION_KEY', 'PROVIDER_DATA_KEY'].some((name) =>
      key(name).equals(key('WORKER_VISITOR_KEY')),
    )
  )
    throw Error('Pisahkan WORKER_VISITOR_KEY')
  for (const name of ['CUSTOMER_SESSION_MINUTES', 'CUSTOMER_CODE_MINUTES']) {
    try {
      minutes(name)
    } catch {
      throw Error(name)
    }
  }
  return { mode, origin, proxy, visitorKey, source }
}
