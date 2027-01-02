export const labels: Record<string, string> = {
  AUDIT_NOTE_READ: 'Catatan audit dibuka',
  REFUND_UNCERTAIN: 'Bukti refund belum cocok. Periksa referensi lama',
  REFUND_MANUAL: 'Tinjau refund secara manual',
  REFUND_SUBMITTED: 'Refund dikirim ke simulasi',
  REFUND_AUTO_STARTED: 'Refund otomatis diproses',
  REFUND_CHECK: 'Pemeriksaan refund',
  REFUND_POLICY: 'Batas refund otomatis',
  SERVICE_NOTICE: 'Pemberitahuan layanan',
  STATEMENT_AMOUNT: 'Nominal laporan berbeda',
  STATEMENT_UNMATCHED: 'Laporan tanpa pasangan',
  SETTLEMENT_LATE: 'Settlement terlambat',
  EVENT_FAILED: 'Notifikasi dikarantina',
  JOB_FAILED: 'Tugas dikarantina',
  UNUSUAL_ACTIVITY: 'Frekuensi invoice atau variasi tujuan tinggi',
  CASE_CORRECTED: 'Koreksi hasil peninjauan',
  REPORT_EDITION: 'Penerbitan laporan keuangan',
  SKU_AUTOMATION: 'Aturan harga dan gangguan SKU',
  SKU_FAILURE: 'Peninjauan penyebab kegagalan SKU',
  PENDING: 'Belum dibayar',
  PAID: 'Dibayar',
  EXPIRED: 'Kedaluwarsa',
  WAITING_PAYMENT: 'Menunggu pembayaran',
  QUEUED: 'Antre',
  PROCESSING: 'Diproses',
  SUCCESS: 'Terkirim',
  FAILED: 'Gagal',
  PARTIAL: 'Terkirim sebagian',
  CANCELLED: 'Dibatalkan',
  REQUESTED: 'Diajukan',
  IN_PROGRESS: 'Dalam proses',
  REFUNDED: 'Dana kembali',
  MANUAL: 'Laporan admin',
  EXTRA_PAYMENT: 'Pembayaran tambahan',
  PAYMENT_MISMATCH: 'Dana tidak cocok',
  LATE_PAYMENT: 'Dana terlambat',
  FEE_DIFFERENCE: 'Selisih biaya',
  DELIVERY_INVALID_LIMIT: 'Periksa referensi dan batas modal DigiFlazz',
  DELIVERY_PENDING: 'Hasil belum pasti',
  BILL_CHANGED: 'Nominal tagihan berubah',
  SUPPLIER_FAILED: 'Gangguan supplier terkonfirmasi',
  INPUT_ERROR: 'Kesalahan input',
  FAILURE_UNREVIEWED: 'Penyebab belum ditinjau',
  ROUTING_BLOCKED: 'Pemilihan supplier tertahan',
  ROUTING_EXHAUSTED: 'Pengiriman simulasi ditolak tanpa debit',
  SUPPLIER_MISMATCH: 'Data supplier tidak cocok',
  BILL_SIMULATION_ONLY: 'Pelunasan diblokir. Tagihan hanya untuk simulasi.',
  WALLET_SIMULATION_ONLY: 'Pengiriman diblokir. E-wallet hanya untuk simulasi.',
  VOUCHER_SIMULATION_ONLY: 'Pengiriman diblokir. Voucher hanya untuk simulasi.',
  CHECK_BLOCKED: 'Hubungi supplier',
  SUPPLIER_COST: 'Periksa modal',
  MISSING_RESULT: 'Bukti pengiriman belum ada',
  WAITING_NOTIFICATION: 'Menunggu notifikasi',
  UNKNOWN_REFERENCE: 'Referensi tidak dikenal',
  CONFLICTING_RESULT: 'Hasil bertentangan',
  PAYMENT_REVIEW: 'Periksa pembayaran',
  MISSING_REFERENCE: 'Referensi hilang',
  QUEUE_DELAY: 'Antrean tertunda',
}
export function useList<T>(path: () => string) {
  const { api } = useAdmin()
  const data = ref<T>(),
    error = ref(''),
    busy = ref(false)
  let latest = 0
  async function load() {
    const id = ++latest
    busy.value = true
    try {
      const result = await api<T>(path())
      if (id === latest) {
        data.value = result
        error.value = ''
      }
    } catch (e) {
      if (id === latest) error.value = (e as Error).message
    } finally {
      if (id === latest) busy.value = false
    }
  }
  onMounted(load)
  watch(path, load)
  return { data, error, load, busy }
}
export function queryString(filters: Record<string, unknown>) {
  const params = new URLSearchParams()
  for (const [k, v] of Object.entries(filters))
    if (typeof v === 'string' && v) params.set(k, v)
  return '?' + params.toString()
}
export function wibDay() {
  return new Date(Date.now() + 25200000).toISOString().slice(0, 10)
}
export interface HistoryRow {
  id: number
  action: string
  actor: string
  at: string
  target: string
  changes: Record<string, unknown>
}
