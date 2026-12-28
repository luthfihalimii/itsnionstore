type Visit = { id: string; code: string; until: number }
export const useVisit = () =>
  useState<Visit | null>('campaign-visit', () => null)

export function trackCampaign() {
  const route = useRoute()
  const { post } = useCustomer()
  const visit = useVisit()
  const key = 'campaign-visit'
  let revision = 0
  async function enter() {
    if (!/^\/(?:$|(?:produk|kategori|blog)\/|bantuan$)/.test(route.path)) return
    const code = route.query.utm_campaign
    if (typeof code !== 'string' || !/^[a-z][a-z0-9-]{2,39}$/.test(code)) return
    if (visit.value?.code === code && visit.value.until > Date.now()) return
    const current = ++revision
    try {
      const id = crypto.randomUUID()
      const { accepted, duration } = await post<{
        accepted: boolean
        duration: number
      }>('campaign-visits', { id, code })
      if (!accepted || current !== revision) return
      visit.value = { code, id, until: Date.now() + duration }
      sessionStorage.setItem(key, JSON.stringify(visit.value))
    } catch {
      // Analytics must never block browsing or checkout.
    }
  }
  onMounted(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(key) || 'null')
      if (
        saved?.until > Date.now() &&
        typeof saved.id === 'string' &&
        /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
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
