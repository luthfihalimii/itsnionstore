export function useFavorites() {
  const local = useState<string[]>('favorites', () => [])
  const { customer, post, refreshCustomer, revision } = useCustomer()
  const favorites = computed(() =>
    customer.value?.id ? customer.value.favorites : local.value,
  )
  const error = ref('')
  const busy = ref(false)
  onMounted(() => {
    if (customer.value)
      refreshCustomer().catch(() => {
        error.value = 'Favorit akun belum bisa dimuat.'
      })
    try {
      const stored = JSON.parse(
        localStorage.getItem('favorite-products') || '[]',
      )
      if (Array.isArray(stored))
        local.value = stored.filter(
          (s) => typeof s === 'string' && /^[a-z0-9-]+$/.test(s),
        )
    } catch {
      error.value = 'Favorit hanya tersedia selama halaman terbuka.'
    }
  })
  async function toggle(slug: string) {
    if (busy.value || !customer.value) return
    const saved = !favorites.value.includes(slug)
    const next = saved
      ? [slug, ...favorites.value]
      : favorites.value.filter((s) => s !== slug)
    error.value = ''
    if (customer.value.id) {
      busy.value = true
      try {
        await post('customer/favorites', {
          accountId: customer.value.id,
          slug,
          saved,
        })
        revision.value++
        customer.value.favorites = next
      } catch {
        error.value = 'Favorit belum diperbarui. Periksa sesi akun.'
      } finally {
        busy.value = false
      }
      return
    }
    local.value = next
    try {
      localStorage.setItem('favorite-products', JSON.stringify(next))
    } catch {
      error.value = 'Favorit hanya tersedia selama halaman terbuka.'
    }
  }
  return { favorites, toggle, error, customer, busy }
}
