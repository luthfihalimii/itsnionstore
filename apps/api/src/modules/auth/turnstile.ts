import { ForbiddenException, ServiceUnavailableException } from '@nestjs/common'
import { setting } from '../../db'

export async function verifyTurnstile(response: string) {
  const secret = process.env.TURNSTILE_SECRET_KEY
  const offline = new ServiceUnavailableException(
    'Verifikasi keamanan belum tersedia. Coba lagi nanti.',
  )
  if (!secret) throw offline
  let check
  try {
    const res = await fetch(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      {
        method: 'POST',
        body: new URLSearchParams({ secret, response }),
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      },
    )
    if (!res.ok) throw offline
    check = await res.json()
  } catch {
    throw offline
  }
  if (
    check?.success !== true ||
    check.hostname !== new URL(setting('WEB_ORIGIN')).hostname ||
    check.action !== 'admin_login'
  )
    throw new ForbiddenException('Verifikasi keamanan gagal. Coba lagi.')
}
