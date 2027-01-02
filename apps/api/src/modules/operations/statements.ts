import { BadRequestException } from '@nestjs/common'
import { ApiProperty } from '@nestjs/swagger'
import { Length } from 'class-validator'
import { randomUUID } from 'node:crypto'
import type { Prisma } from '@prisma/client'
import { audit, db, type Tx } from '../../db'
import type { AdminRequest } from '../auth/auth'
import { hash } from '../auth/security'
import { localSuppliers } from '../catalog/provider'
import { receiptReference } from '../payments/receipts'

export class Statement {
  @ApiProperty() @Length(1, 10000) rows!: string
}

function parse(line: string, index: number) {
  const match =
    /^(doku|mayar|digiflazz|nusademo),(receipt|fee|net|refund|delivery),([A-Za-z0-9_.:-]{1,128}),(0|[1-9]\d{0,17})$/.exec(
      line,
    )
  if (
    !match ||
    (match[1] === 'nusademo' && !localSuppliers()) ||
    ['digiflazz', 'nusademo'].includes(match[1]) !== (match[2] === 'delivery')
  )
    throw new BadRequestException(
      'Format laporan salah pada baris ' + (index + 1),
    )
  const [, provider, type, code, value] = match
  const reference =
    type === 'delivery'
      ? code
      : receiptReference(provider, 'QRIS_' + provider.toUpperCase(), code)
  const source = provider + '/' + type
  return {
    index,
    referenceHint: '…' + code.slice(-Math.min(8, Math.floor(code.length / 2))),
    provider,
    type,
    reference,
    source,
    amount: BigInt(value),
    id: hash(JSON.stringify([source, reference, value])),
  }
}

type Entry = ReturnType<typeof parse>

async function loadMatches(tx: Tx, entries: Entry[]) {
  const refs = entries
    .filter((e) => e.type === 'delivery')
    .map((e) => e.reference)
  const lines = await tx.orderLine.findMany({
    where: { ref: { in: refs } },
    select: { ref: true, orderId: true, status: true, actualCost: true },
  })
  const rejected = await tx.supplierRoute.findMany({
    where: { rejectedRef: { in: refs } },
    select: { initial: true, rejectedRef: true, orderId: true },
  })
  const deliveries = await tx.delivery.findMany({
    where: { ref: { in: refs } },
    select: {
      ref: true,
      orderId: true,
      actualCost: true,
      order: {
        select: { supplier: true, category: true, fulfillmentStatus: true },
      },
    },
  })
  const receipts = await tx.receipt.findMany({
    where: {
      reference: {
        in: entries
          .filter((e) => e.type !== 'delivery')
          .map((e) => e.reference),
      },
      currency: 'IDR',
      orderId: { not: null },
    },
    select: {
      reference: true,
      id: true,
      gateway: true,
      orderId: true,
      amount: true,
      refund: { select: { confirmed: true, amount: true } },
      settlements: {
        orderBy: { id: 'desc' },
        take: 1,
        select: { id: true, fee: true },
      },
    },
  })
  return ({ reference, provider, type }: Entry) => {
    if (type === 'delivery') {
      const line = lines.find((l) => l.ref === reference)
      const delivery = deliveries.find((d) => d.ref === reference)
      const old = rejected.find((r) => r.rejectedRef === reference)
      if (old)
        return !line && !delivery && provider === old.initial
          ? { orderId: old.orderId, local: 0n }
          : undefined
      // A bundle shares its parent reference with its first line.
      if (provider !== (line ? 'digiflazz' : delivery?.order.supplier)) return
      if (line && delivery && line.orderId !== delivery.orderId) return
      if (line)
        return {
          orderId: line.orderId,
          local: line.status === 'SUCCESS' ? line.actualCost : null,
        }
      if (delivery && delivery.order.category !== 'Bundel')
        return {
          orderId: delivery.orderId,
          local:
            delivery.order.fulfillmentStatus === 'SUCCESS'
              ? delivery.actualCost
              : null,
        }
      return
    }
    const receipt = receipts.find(
      (r) => r.reference === reference && r.gateway === provider,
    )
    if (!receipt) return
    const settlement = receipt.settlements[0]
    if (type === 'net')
      return {
        orderId: receipt.orderId,
        receiptId: receipt.id,
        settlementId: settlement?.id,
        local: settlement ? receipt.amount - settlement.fee : null,
      }
    const local =
      type === 'receipt'
        ? receipt.amount
        : type === 'fee'
          ? settlement?.fee
          : receipt.refund?.confirmed
            ? (receipt.refund.amount ?? receipt.amount)
            : null
    return { orderId: receipt.orderId, receiptId: receipt.id, local }
  }
}

export function compareStatement(b: Statement, req: AdminRequest) {
  const lines = b.rows.trim().split(/\r?\n/)
  if (lines.length > 100) throw new BadRequestException('Maksimal 100 baris.')
  const entries = lines.map(parse).sort((a, b) => a.id.localeCompare(b.id))
  return db.$transaction(async (tx) => {
    // Serialize imports only, so overlapping reports share one set of cases.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(782907)`
    const lookup = await loadMatches(tx, entries)
    // A corrected settlement needs a new comparison. Preserve all earlier imports.
    const comparisons = entries.map((entry) => {
      const match = lookup(entry)
      const id =
        entry.type === 'net' && match?.settlementId
          ? hash(JSON.stringify([entry.id, match.settlementId]))
          : entry.id
      return { entry, match, id }
    })
    const existing = await tx.statementEntry.findMany({
      where: { id: { in: comparisons.map((e) => e.id) } },
      select: { id: true },
    })
    const seen = new Set(existing.map((e) => e.id))
    const reviews: Prisma.ReviewCreateManyInput[] = []
    const rows: Prisma.StatementEntryCreateManyInput[] = []
    for (const { entry, match, id } of comparisons) {
      const { source, amount, referenceHint } = entry
      if (seen.has(id)) continue
      seen.add(id)
      const local = match?.local ?? null
      const reviewId = local === amount ? null : randomUUID()
      if (reviewId)
        reviews.push({
          id: reviewId,
          identity: 'STATEMENT:' + id,
          reason: local === null ? 'STATEMENT_UNMATCHED' : 'STATEMENT_AMOUNT',
          orderId: match?.orderId,
          receiptId: match?.receiptId,
          blocks: false,
          opened: new Date(),
          assignee: req.email,
          note: source + ' · baris ' + (entry.index + 1),
        })
      rows.push({
        id,
        source,
        referenceHint,
        rowNumber: entry.index + 1,
        amount,
        local,
        reviewId,
        actor: req.actor,
      })
    }
    if (reviews.length) await tx.review.createMany({ data: reviews })
    const counts = {
      matched: rows.length - reviews.length,
      discrepancies: reviews.length,
      duplicates: entries.length - rows.length,
    }
    const { id: importId } = await audit(
      tx,
      req.actor,
      'STATEMENT_IMPORT',
      hash(comparisons.map((e) => e.id).join()),
      counts,
    )
    if (rows.length)
      await tx.statementEntry.createMany({
        data: rows.map((row) => ({ ...row, importId })),
      })
    return { ...counts, importId }
  })
}
