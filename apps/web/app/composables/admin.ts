export function useAdmin(timeout?: number) {
  const email = useState('admin', () => '')
  const { currentRoute: route } = useRouter()
  const baseURL = useRuntimeConfig().public.api
  async function api<T = unknown>(
    path: string,
    body?: object,
    method: 'GET' | 'POST' | 'PATCH' = body ? 'POST' : 'GET',
    key?: string,
    signal?: AbortSignal,
  ): Promise<T> {
    const headers: Record<string, string> = {}
    try {
      if (key) headers['Idempotency-Key'] = key
      if (body) {
        const { token } = await $fetch<{ token: string }>('auth/csrf', {
          baseURL,
          credentials: 'include',
          signal,
        })
        headers['x-csrf-token'] = token
      }
      return (await $fetch<T>(path, {
        baseURL,
        credentials: 'include',
        headers,
        method,
        body,
        signal,
        retry: 0,
        timeout,
      })) as T
    } catch (error) {
      const e = error as { status?: number; data?: { message?: string } }
      if (e.status === 401 && route.value.path !== '/admin/login') {
        email.value = ''
        await navigateTo(
          { path: '/admin/login', query: { next: route.value.path } },
          { replace: true },
        )
      }
      throw Object.assign(
        Error(
          e.data?.message === 'VERSION_CONFLICT'
            ? 'Data berubah. Muat ulang dan periksa kembali.'
            : e.data?.message || 'Tidak dapat menghubungi server.',
        ),
        { status: e.status },
      )
    }
  }
  return { email, api }
}
export const rp = (value: string | null) =>
  value === null
    ? 'Belum tersedia'
    : 'Rp' + BigInt(value).toLocaleString('id-ID')
export const wib = (value: string | null) =>
  value
    ? new Date(value).toLocaleString('id-ID', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Asia/Jakarta',
      }) + ' WIB'
    : 'Belum ada data'
