import { checkRefund } from '../modules/operations/auto-refund'
import { randomUUID } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { Interval } from '@nestjs/schedule'
import { db } from '../db'
import { lock } from '../modules/catalog/rules'
import { receive, reconcile } from '../modules/payments/receipts'
import { deliver, result } from '../modules/fulfillment/delivery'
import { minute, reveal, review, locked } from './state'
import { sendUpdate } from '../modules/customers/mailketing'

async function processEvent(id: string) {
  await db.$transaction(async (tx) => {
    await lock(tx)
    const event = await tx.providerEvent.findUniqueOrThrow({ where: { id } })
    if (event.processed) return
    const data = JSON.parse(reveal(event.body))
    const payment = event.provider === 'doku' || event.provider === 'mayar'
    if (payment) await receive(tx, data, id, event.provider)
    else await result(tx, data.data, id)
    await tx.providerEvent.update({
      where: { id },
      data: {
        processed: new Date(),
        orderId: payment
          ? typeof data.order?.invoice_number === 'string'
            ? (
                await tx.order.findUnique({
                  where: { invoice: data.order.invoice_number },
                })
              )?.id
            : null
          : typeof data.data?.ref_id === 'string'
            ? (
                (await tx.delivery.findUnique({
                  where: { ref: data.data.ref_id },
                })) ??
                (await tx.supplierRoute.findUnique({
                  where: { rejectedRef: data.data.ref_id },
                })) ??
                (await tx.orderLine.findUnique({
                  where: { ref: data.data.ref_id },
                }))
              )?.orderId
            : null,
      },
    })
  })
}
@Injectable()
export class Worker {
  @Interval(2000) async tick() {
    await Promise.all(Array.from({ length: 4 }, () => this.run()))
  }
  @Interval(2000) async email() {
    await this.run(true)
  }
  async run(mail = false) {
    const lease = randomUUID()
    const job = await db.$transaction(async (tx) => {
      // Serialize only the claim so concurrent workers see each other's leases.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(782906)`
      const [row] = await tx.$queryRaw<
        { kind: string }[]
      >`SELECT kind FROM "Job" j
 WHERE CASE WHEN ${mail} THEN kind LIKE 'mail:%'
 ELSE (kind LIKE 'event:%' OR (kind LIKE 'send:%' AND ${process.env.DELIVERY_PAUSED !== 'true'}) OR kind LIKE 'pay:%' OR kind LIKE 'refund:%') END
 AND state IN ('QUEUED','RUNNING') AND due<=timezone('UTC',statement_timestamp())
 AND (until IS NULL OR until<=timezone('UTC',statement_timestamp()))
 AND (SELECT count(*) FROM "Job" active
      WHERE active.state='RUNNING' AND active.provider=j.provider
      AND active.until>timezone('UTC',statement_timestamp())) < CASE WHEN ${mail} THEN 1 ELSE 2 END
 AND (j.kind NOT LIKE 'pay:%' OR NOT EXISTS (
   SELECT 1 FROM "Job" poll WHERE poll.provider=j.provider AND poll.kind LIKE 'pay:%'
   AND poll.state='RUNNING' AND poll.until>timezone('UTC',statement_timestamp())))
 ORDER BY due,kind FOR UPDATE SKIP LOCKED LIMIT 1`
      if (!row) return
      return tx.job.update({
        where: row,
        data: {
          attempts: { increment: 1 },
          lease,
          state: 'RUNNING',
          until: new Date(Date.now() + 90000),
        },
      })
    })
    if (!job) return false
    const [type, id, event, subscription] = job.kind.split(':')
    let next: Date | void = undefined
    let attempts = 0
    try {
      if (job.attempts > 5) throw Error('Lease expired repeatedly')
      if (type === 'mail') await sendUpdate(id, event, subscription)
      if (type === 'event') await processEvent(id)
      if (type === 'send') next = await deliver(id, job.manual, job.lease!)
      if (type === 'refund') await checkRefund(id)
      if (type === 'pay') next = await reconcile(id)
    } catch {
      attempts = job.attempts
      if (attempts < 5) next = new Date(Date.now() + minute)
    }
    await db.$transaction(async (tx) => {
      const failed = attempts >= 5
      const done = await tx.job.updateMany({
        where: { kind: job.kind, lease, until: { gt: new Date() } },
        data: {
          state: failed ? 'FAILED' : next ? 'QUEUED' : 'DONE',
          manual: false,
          due: next || job.due,
          lease: null,
          until: null,
          attempts,
        },
      })
      if (done.count && failed) {
        if (type === 'mail') {
          await tx.customer.updateMany({
            where: {
              orders: { some: { id } },
              emailSubscription: subscription,
            },
            data: { emailSubscription: null, emailFailed: true },
          })
        } else if (type === 'event')
          await review(tx, 'EVENT_FAILED', undefined, id)
        else await review(tx, 'JOB_FAILED', await locked(tx, id))
      }
    })
    return true
  }
}
