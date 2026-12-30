import { randomUUID } from 'node:crypto'
import { audit, type Tx } from '../../db'
import { change, review, type Locked } from '../../jobs/state'
import { pilot } from '../catalog/offers'
import { localSuppliers } from '../catalog/provider'
import { overview, rankOffers } from '../operations/suppliers'

// Called under the account and order locks, only before the first request.
export async function prepareRoute(tx: Tx, o: Locked) {
  const route = o.route!
  const block = async () => {
    await review(tx, 'ROUTING_BLOCKED', o)
    return 'hold' as const
  }
  if (
    !localSuppliers() ||
    o.lines.length ||
    o.supplierCode !== pilot ||
    o.category !== 'Game' ||
    o.reservation.supplier !== o.supplier ||
    o.reservation.amount !== o.maxCost ||
    (await tx.refund.count({ where: { receipt: { orderId: o.id } } }))
  )
    return block()
  const report = await overview(tx, o)
  if (
    !report.policy ||
    report.policy.priority === 'manual' ||
    (route.rejectedRef && !report.policy.failover)
  )
    return block()
  const options = rankOffers(report.offers, route.priority)
  const current = options.find(
    (r) =>
      r.provider === o.supplier && r.code === o.offerCode && r.cost === o.cost,
  )
  const other = options.find((r) => r.provider !== o.supplier)
  // The local fixture rejects before accepting a request or debiting. A provider response never grants this proof.
  const reject =
    current &&
    [o.supplier, 'both'].includes(process.env.FIXTURE_GAME170_REJECT ?? '')
  if (current && !reject) return 'send'
  if (
    route.switchedAt ||
    !other ||
    (reject && (!route.failover || !report.policy.failover))
  )
    return reject ? 'reject' : block()
  const reason = reject ? 'FIXTURE_NOT_DELIVERED' : 'UNAVAILABLE_BEFORE_SEND'
  const now = new Date()
  await tx.supplierRoute.update({
    where: { orderId: o.id },
    data: {
      switchedAt: now,
      reason,
      rejectedRef: reject ? randomUUID() : null,
    },
  })
  await tx.reservation.update({
    where: { orderId: o.id },
    data: { supplier: other.provider },
  })
  await change(tx, o, 'SUPPLIER_SWITCHED', {
    supplier: other.provider,
    offerCode: other.code,
    cost: other.cost,
  })
  await audit(tx, 'system', reason, o.id, {
    from: o.supplier,
    to: other.provider,
    cost: String(other.cost),
    limit: String(o.maxCost),
    reasons:
      report.offers.find((r) => r.provider === o.supplier)?.reasons ?? [],
  })
  // Reclaim under the alternate provider's concurrency limit. The previous lease can no longer finish this job.
  await tx.job.update({
    where: { kind: 'send:' + o.id },
    data: {
      provider: other.provider,
      state: 'QUEUED',
      due: now,
      lease: null,
      until: null,
      attempts: 0,
      manual: false,
    },
  })
  return 'hold'
}
