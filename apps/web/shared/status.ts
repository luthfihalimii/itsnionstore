import {
  serviceCategories,
  serviceNames,
  serviceStates,
  type ServiceReport,
} from '@topup/shared'

const states = new Set([
  ...Object.values(serviceStates),
  'Tidak ada laporan gangguan',
  'Belum diketahui',
])
const timestamp = (value: string) =>
  typeof value === 'string' && new Date(value).toISOString() === value

// Copy only allowed public fields before saving a response or restoring browser storage.
export function publicReport(input: ServiceReport): ServiceReport {
  const { at, monitoring, rows, history } = input
  if (
    !timestamp(at) ||
    typeof monitoring !== 'boolean' ||
    rows.length !== serviceCategories.length ||
    history.length > 20
  )
    throw Error('Status tidak valid')
  return {
    at,
    monitoring,
    rows: rows.map(({ category, payment, delivery }, i) => {
      if (
        category !== serviceCategories[i] ||
        !states.has(payment) ||
        !states.has(delivery)
      )
        throw Error('Kategori tidak valid')
      return { category, payment, delivery }
    }),
    history: history.map(({ category, service, state, at }) => {
      if (
        !serviceCategories.includes(category) ||
        typeof service !== 'string' ||
        typeof state !== 'string' ||
        !Object.hasOwn(serviceNames, service) ||
        !Object.hasOwn(serviceStates, state) ||
        !timestamp(at)
      )
        throw Error('Pemberitahuan tidak valid')
      return { category, service, state, at }
    }),
  }
}
