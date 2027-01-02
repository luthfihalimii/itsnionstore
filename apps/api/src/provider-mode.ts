// Both startup and provider requests must reject mixed environments.
// DOKU_SANDBOX=false alone has historically meant local fixture payments.
export function liveProviders() {
  const { APP_ENV, NODE_ENV, LIVE_TRANSACTIONS, DIGIFLAZZ_TESTING } =
    process.env
  const production = APP_ENV === 'production' || NODE_ENV === 'production'
  if (!production) {
    if (!['false', undefined].includes(LIVE_TRANSACTIONS))
      throw Error('LIVE_TRANSACTIONS hanya untuk produksi')
    if (!['true', undefined].includes(DIGIFLAZZ_TESTING))
      throw Error('DIGIFLAZZ_TESTING wajib aktif di luar produksi')
    return false
  }
  if (
    APP_ENV !== 'production' ||
    NODE_ENV !== 'production' ||
    LIVE_TRANSACTIONS !== 'true' ||
    process.env.SUPPLIER !== 'digiflazz' ||
    DIGIFLAZZ_TESTING !== 'false' ||
    process.env.DOKU_SANDBOX !== 'false' ||
    (process.env.MAYAR_ENABLED === 'true' &&
      process.env.MAYAR_SANDBOX !== 'false')
  )
    throw Error(
      'Produksi diblokir karena konfigurasi provider belum lengkap atau bercampur.',
    )
  return true
}
