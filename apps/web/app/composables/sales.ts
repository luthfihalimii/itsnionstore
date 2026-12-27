export interface Flash {
  skuId: string
  slug: string
  name: string
  label: string
  code: string
  ends: string
  remaining: number
  total: string
  discount: number
}
export const useFlashes = () =>
  useState<(Flash & { seconds: number })[]>('flash', () => [])
export function saleTime(seconds: number) {
  const pad = (n: number) => String(n).padStart(2, '0')
  const days = Math.floor(seconds / 86400)
  return (
    (days ? days + ' hari ' : '') +
    [
      Math.floor(seconds / 3600) % 24,
      Math.floor(seconds / 60) % 60,
      seconds % 60,
    ]
      .map(pad)
      .join(':')
  )
}
