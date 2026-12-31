import type { Order, Prisma } from '@prisma/client'
import { audit, type Tx } from '../db'
import { key, seal, open } from '../modules/auth/security'

export const protect = (s: string) => seal(s, key('PROVIDER_DATA_KEY'))
export const reveal = (s: string) => open(s, key('PROVIDER_DATA_KEY'))
export const minute = 60000
export async function locked(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT id FROM "Order" WHERE id=${id} FOR UPDATE`
  return tx.order.findUniqueOrThrow({
    where: { id },
    include: {
      lines: { orderBy: { position: 'asc' } },
      payment: true,
      delivery: true,
      route: true,
      reservation: true,
      cases: { where: { resolved: null, blocks: true } },
    },
  })
}
export type Locked = Awaited<ReturnType<typeof locked>>
export async function change(
  tx: Tx,
  o: Order,
  action: string,
  fields: Prisma.OrderUpdateInput = {},
) {
  await tx.order.update({
    where: { id: o.id },
    data: { ...fields, updatedAt: new Date(), version: { increment: 1 } },
  })
  const changes: Record<string, string> = {}
  if (typeof fields.paymentStatus === 'string')
    changes.paymentStatus = o.paymentStatus + ' → ' + fields.paymentStatus
  if (typeof fields.fulfillmentStatus === 'string') {
    changes.fulfillmentStatus =
      o.fulfillmentStatus + ' → ' + fields.fulfillmentStatus
    if (o.category === 'Bundel')
      await tx.orderLine.updateMany({
        where: { orderId: o.id, finished: null },
        data: { status: fields.fulfillmentStatus },
      })
  }
  await audit(tx, 'system', action, o.id, changes)
}
export async function review(
  tx: Tx,
  reason: string,
  o?: Order,
  eventId?: string,
  receiptId?: string,
  blocks = true,
) {
  // A requeued demo order can reach a worker that still has the wrong mode.
  const identity = [
    reason,
    o?.id,
    reason.endsWith('_SIMULATION_ONLY') || reason === 'ROUTING_BLOCKED'
      ? o?.version
      : receiptId || eventId,
  ].join(':')
  const created = await tx.review.createMany({
    data: [
      {
        identity,
        orderId: o?.id,
        eventId,
        receiptId,
        reason,
        blocks,
        opened: new Date(),
      },
    ],
    skipDuplicates: true,
  })
  if (created.count && o) await change(tx, o, reason)
  if (created.count && !o) {
    const item = await tx.review.findUniqueOrThrow({ where: { identity } })
    await audit(tx, 'system', reason, item.id, { receiptId: receiptId ?? null })
  }
}
export async function queue(
  tx: Tx,
  kind: string,
  provider: string,
  due = new Date(),
) {
  await tx.job.createMany({
    data: [{ kind, provider, due }],
    skipDuplicates: true,
  })
}
export function canPay(o: Locked) {
  return (
    o.paymentStatus === 'PENDING' &&
    !o.refundStartedAt &&
    !o.cases.length &&
    !o.reservation.releasedAt &&
    o.expiresAt > new Date() &&
    (!!o.payment || process.env.CHECKOUT_PAUSED === 'false')
  )
}
