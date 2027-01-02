import { isIP } from 'node:net'

export default defineEventHandler((event) => {
  const peer = event.node.req.socket?.remoteAddress?.replace(/^::ffff:/, '')
  if (!peer || !isIP(peer)) return
  const forwarded = getRequestHeader(event, 'x-forwarded-for')
  const trusted = useRuntimeConfig(event).trustedProxyIp
  const ip = peer === trusted && forwarded && isIP(forwarded) ? forwarded : peer
  event.context.visitorHeaders = { 'x-forwarded-for': ip }
})
