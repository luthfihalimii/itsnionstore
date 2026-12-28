type CustomerProfile = {
  id?: string
  email?: string
  googleEnabled: boolean
  linked: boolean
  hasPassword: boolean
  emailUpdates: boolean
  emailFailed: boolean
  favorites: string[]
}
export function useCustomer() {
  const customer = useState<CustomerProfile | null>('customer', () => null)
  const revision = useState('customer-revision', () => 0)
  const { get } = useStore()
  const baseURL = useRuntimeConfig().public.api.replace(/admin\/?$/, '')
  async function refreshCustomer() {
    const request = ++revision.value
    const profile = await get<CustomerProfile>('customer')
    if (request !== revision.value) return
    if (customer.value && customer.value.id !== profile.id) {
      if (location.pathname !== '/checkout' || profile.id) {
        location.reload()
        return
      }
    }
    customer.value = profile
  }
  async function post<T = unknown>(
    path: string,
    body: object = {},
  ): Promise<T> {
    try {
      const { token } = await get<{ token: string }>('guest-sessions/csrf')
      return (await $fetch<T>(path, {
        baseURL,
        method: 'POST',
        credentials: 'include',
        retry: 0,
        headers: { 'x-csrf-token': token },
        body,
      })) as T
    } catch (e) {
      throw Error(
        (e as { data?: { message?: string } }).data?.message ||
          'Periksa koneksi dan coba lagi.',
        { cause: e },
      )
    }
  }
  return { customer, refreshCustomer, post, revision }
}
