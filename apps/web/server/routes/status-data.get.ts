import { publicReport } from '../../shared/status'
import type { ServiceReport } from '@topup/shared'

// Keep the last public response available to new visitors while the API is down.
let last: ServiceReport | undefined
export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  const baseURL = useRuntimeConfig(event).public.api.replace(/admin\/?$/, '')
  try {
    const report = publicReport(
      await $fetch<ServiceReport>('service-status', {
        baseURL,
        headers: await event.context.visitorHeaders?.('service-status'),
        retry: 0,
        timeout: 3500,
        redirect: 'error',
      }),
    )
    if (last && report.at < last.at) return { report: last, stale: true }
    last = report
    return { report: last, stale: false }
  } catch {
    return { report: last ?? null, stale: true }
  }
})
