export function useFavorites() {
  const favorites = useState<string[]>('favorites', () => [])
  const error = ref('')
  onMounted(() => {
    try {
      const stored = JSON.parse(
        localStorage.getItem('favorite-products') || '[]',
      )
      if (Array.isArray(stored))
        favorites.value = stored.filter(
          (s) => typeof s === 'string' && /^[a-z0-9-]+$/.test(s),
        )
    } catch {
      error.value = 'Favorit hanya tersedia selama halaman terbuka.'
    }
  })
  function toggle(slug: string) {
    favorites.value = favorites.value.includes(slug)
      ? favorites.value.filter((s) => s !== slug)
      : [slug, ...favorites.value]
    try {
      localStorage.setItem('favorite-products', JSON.stringify(favorites.value))
    } catch {
      error.value = 'Favorit hanya tersedia selama halaman terbuka.'
    }
  }
  return { favorites, toggle, error }
}
