import { ServiceUnavailableException } from '@nestjs/common'
import type { Product } from '@prisma/client'
import { setting } from '../../db'
import { fixture } from './provider'

export function nicknamePolicy(product: Pick<Product, 'category' | 'slug'>) {
  if (product.category !== 'Game') return
  const rules = process.env.NICKNAME_GAMES?.split(',') || []
  const rule = rules.find((s) => s.trim().startsWith(product.slug + ':'))
  if (!rule) return
  const [, game, mode] = rule.trim().split(':')
  if (
    !/^[a-z0-9-]{1,80}$/.test(game || '') ||
    (mode !== 'required' && mode !== 'optional')
  )
    throw new ServiceUnavailableException(
      'Konfigurasi cek nickname tidak valid.',
    )
  return { game, mode, simulation: fixture() }
}

export async function lookup(game: string, playerId: string, zoneId?: string) {
  const unavailable = new ServiceUnavailableException(
    'Layanan nickname sedang terganggu. Coba lagi.',
  )
  if (fixture()) {
    if (playerId === '503') throw unavailable
    if (playerId !== '001234567' || (zoneId && zoneId !== '123')) return null
    return 'Nion Demo'
  }
  try {
    const params = new URLSearchParams({ game, user_id: playerId })
    if (zoneId) params.set('zone_id', zoneId)
    const response = await fetch(
      'https://use.ggapi.co.id/api/game-check/validate?' + params,
      {
        headers: { 'x-ggapi-co-id': setting('GGAPI_KEY') },
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      },
    )
    if (!response.ok) throw unavailable
    const { found, nickname } = await response.json()
    if (found === false) return null
    if (
      found !== true ||
      typeof nickname !== 'string' ||
      !nickname.trim() ||
      nickname.length > 100
    )
      throw unavailable
    return nickname.trim()
  } catch {
    throw unavailable
  }
}
