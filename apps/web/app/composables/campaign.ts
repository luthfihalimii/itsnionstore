type Visit = { id: string; code: string; until: number }
export const useVisit = () =>
  useState<Visit | null>('campaign-visit', () => null)

// Serialize choices across product pages, stopping at the first accepted SKU.
const selections = new WeakMap<Visit, Promise<boolean>>()
export function trackSelection(
  visit: Visit,
  skuId: string,
  post: ReturnType<typeof useCustomer>['post'],
) {
  const previous = selections.get(visit)
  const current = (async () => {
    if (previous && (await previous)) return true
    if (visit.until <= Date.now()) return false
    try {
      const { accepted } = await post<{ accepted: boolean }>(
        'campaign-visits',
        {
          id: visit.id,
          code: visit.code,
          skuId,
        },
      )
      return accepted
    } catch {
      return false
    }
  })()
  selections.set(visit, current)
  return current
}

export function trackCampaign() {
  const route = useRoute()
  const { post } = useCustomer()
  const visit = useVisit()
  const key = 'campaign-visit'
  const pending = new Map<string, { revision: number }>()
  let revision = 0
  let acceptedRevision = 0
  let candidate: Visit | undefined
  function publish() {
    if (!candidate || candidate.until <= Date.now()) return
    for (const request of pending.values())
      if (request.revision > acceptedRevision) return
    visit.value = candidate
    candidate = undefined
    try {
      sessionStorage.setItem(key, JSON.stringify(visit.value))
    } catch {
      /* Memory only. */
    }
  }
  async function enter() {
    if (!/^\/(?:$|(?:produk|kategori|blog)\/|bantuan$)/.test(route.path)) return
    const code = route.query.utm_campaign
    if (typeof code !== 'string' || !/^[a-z][a-z0-9-]{2,39}$/.test(code)) return
    revision++
    if (visit.value?.code === code && visit.value.until > Date.now()) {
      acceptedRevision = revision
      candidate = undefined
      return
    }
    if (candidate?.code === code && candidate.until > Date.now()) {
      acceptedRevision = revision
      publish()
      return
    }
    const request = pending.get(code)
    if (request) {
      request.revision = revision
      return
    }
    const current = { revision }
    pending.set(code, current)
    try {
      const id = crypto.randomUUID()
      const { accepted, duration } = await post<{
        accepted: boolean
        duration: number
      }>('campaign-visits', { id, code })
      if (!accepted || current.revision < acceptedRevision) return
      acceptedRevision = current.revision
      candidate = { code, id, until: Date.now() + duration }
    } catch {
      // Analytics must never block browsing or checkout.
    } finally {
      pending.delete(code)
      publish()
    }
  }
  onMounted(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(key) || 'null')
      if (
        saved?.until > Date.now() &&
        typeof saved.id === 'string' &&
        /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(
          saved.id,
        ) &&
        typeof saved.code === 'string' &&
        /^[a-z][a-z0-9-]{2,39}$/.test(saved.code)
      )
        visit.value = saved
      else sessionStorage.removeItem(key)
    } catch {
      /* Memory only. */
    }
    enter()
  })
  watch(() => route.fullPath, enter)
}
