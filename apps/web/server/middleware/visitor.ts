import { isIP } from 'node:net'

export default defineEventHandler(async (event) => {
  const worker = event.context.cloudflare
  if (worker) {
    const { request, env } = worker
    const secret = env.WORKER_VISITOR_KEY
    const ip = request.headers.get('cf-connecting-ip')
    if (
      !request.cf ||
      request.headers.has('cf-worker') ||
      !secret ||
      !ip ||
      !/^[0-9a-f:.]{2,45}$/i.test(ip)
    )
      return
    const encoder = new TextEncoder()
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    )
    event.context.visitorHeaders = async (path: string) => {
      const data = [Date.now(), ip, crypto.randomUUID()].join('/')
      const payload = data + '/GET/api/v1/' + path.split('?')[0]
      const mac = await crypto.subtle.sign('HMAC', key, encoder.encode(payload))
      return {
        'x-store-visitor':
          data + '/' + btoa(String.fromCharCode(...new Uint8Array(mac))),
      }
    }
    return
  }
  const peer = event.node.req.socket?.remoteAddress?.replace(/^::ffff:/, '')
  if (!peer || !isIP(peer)) return
  const forwarded = getRequestHeader(event, 'x-forwarded-for')
  const trusted = useRuntimeConfig(event).trustedProxyIp
  const ip = peer === trusted && forwarded && isIP(forwarded) ? forwarded : peer
  event.context.visitorHeaders = () => ({ 'x-forwarded-for': ip })
})
