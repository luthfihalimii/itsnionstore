import { ConflictException, UnprocessableEntityException } from '@nestjs/common'
import type { Order, Sku } from '@prisma/client'
import type { DiscountInput } from '@topup/shared'
import { IsUUID, Matches, ValidateIf } from 'class-validator'
import { createHmac } from 'node:crypto'
import { key } from '../auth/security'
import { billCategories, demoBill, fixture } from '../catalog/provider'
import { balance, price } from '../catalog/rules'
import { amount, type Tx } from '../../db'
import { selection } from '../operations/suppliers'
import { today } from '../operations/reports'

export const billProofPattern = /^\d{13}\.[a-f0-9]{64}$/
export class DiscountQuote implements DiscountInput {
  @IsUUID() skuId!: string
  @ValidateIf((_, v) => v !== undefined)
  @Matches(/^\d{10}$/)
  billNumber?: string
  @ValidateIf((_, v) => v !== undefined)
  @Matches(billProofPattern)
  billProof?: string
}

export async function discountBase(tx: Tx, input: DiscountQuote) {
  const { skuId, billNumber, billProof } = input
  const sku = await tx.sku.findUniqueOrThrow({
    where: { id: skuId, active: true },
  })
  if (!billCategories.includes(sku.category)) {
    if (billNumber || billProof) throw billChanged()
    if (sku.routePriority !== 'manual') {
      const chosen = await selection(tx, sku, 'preview')
      if (!chosen) throw new ConflictException('SKU_UNAVAILABLE')
      return { sku, base: price({ ...sku, ...chosen.projection }) }
    }
    return { sku, base: price(sku) }
  }
  if (!billNumber || !billProof) throw billChanged()
  const { effective } = await balance(tx)
  const bill = await checkBill(tx, sku, billNumber, effective, billProof)
  return { sku, base: bill.pricing }
}

export function billChanged() {
  return new ConflictException({
    code: 'BILL_CHANGED',
    message:
      'Hasil cek berubah atau kedaluwarsa. Cek dan konfirmasi kembali tagihan.',
  })
}
function sign(fields: (string | number)[]) {
  return createHmac('sha256', key('DESTINATION_KEY'))
    .update(JSON.stringify(['bill', ...fields]))
    .digest('hex')
}

function inquiry(code: string, number: string) {
  const b = demoBill(code)
  if (!fixture() || !b || !/^\d{10}$/.test(number)) throw billChanged()
  const period = today().slice(0, 7)
  return {
    billId: sign([code, number, period]),
    billPeriod: period,
    billPenalty: BigInt(b.penalty),
    cost: BigInt(b.cost),
  }
}

export async function checkBill(
  tx: Tx,
  sku: Sku,
  number: string,
  available: bigint | null,
  proof?: string,
) {
  const bill = inquiry(sku.code, number)
  const errors: Record<string, string> = {
    '001': 'Tagihan tidak ditemukan.',
    '002': 'Tagihan sudah dibayar.',
    '003': 'Layanan sibuk. Coba lagi nanti.',
    '004': 'Periode atau nominal belum pasti. Hubungi penyedia.',
  }
  const error = errors[number.slice(-3)]
  if (error) throw new UnprocessableEntityException(error)
  const prior = await tx.order.findFirst({
    where: { billId: bill.billId },
    orderBy: { createdAt: 'desc' },
    select: {
      paymentStatus: true,
      fulfillmentStatus: true,
      cost: true,
      id: true,
    },
  })
  if (prior && prior.paymentStatus !== 'EXPIRED') {
    if (prior.fulfillmentStatus !== 'FAILED')
      throw new ConflictException(
        prior.fulfillmentStatus === 'SUCCESS'
          ? 'Tagihan sudah dibayar.'
          : 'Tagihan sedang diproses. Jangan bayar ulang.',
      )
    if (
      !(await tx.receipt.findFirst({
        where: {
          orderId: prior.id,
          primary: true,
          refund: { confirmed: { not: null } },
        },
      }))
    )
      throw new ConflictException(
        'Tunggu konfirmasi pengembalian dana sebelum memesan kembali.',
      )
  }
  // The demo supplier raises the first quote once, before payment (005) or settlement (006).
  if (
    prior &&
    (number.endsWith('005') ||
      (number.endsWith('006') &&
        (prior.paymentStatus === 'PAID' || prior.cost > bill.cost)))
  )
    bill.cost += 1000n
  const expires = proof ? Number(proof.split('.')[0]) : Date.now() + 300000
  const pricing = price({ ...sku, cost: bill.cost })
  const total = pricing.total
  if (
    available === null ||
    available < pricing.maxCost ||
    pricing.shortfall ||
    total > amount('MAX_TOTAL')
  )
    throw new ConflictException('Layanan tagihan sedang tidak tersedia.')
  const signature =
    expires +
    '.' +
    sign([
      bill.billId,
      sku.id,
      sku.version,
      String(bill.cost),
      String(bill.billPenalty),
      String(total),
      expires,
    ])
  if (expires <= Date.now() || (proof && proof !== signature))
    throw billChanged()
  const { billId, billPeriod, billPenalty } = bill
  const billExpiresAt = new Date(expires)
  return {
    snapshot: { billId, billPeriod, billPenalty, billExpiresAt },
    cost: bill.cost,
    pricing,
    quote: {
      proof: signature,
      period: billPeriod,
      penalty: billPenalty,
      expiresAt: billExpiresAt,
      principal: bill.cost - billPenalty,
      serviceFee: total - bill.cost,
      total,
      priceVersion: sku.version,
    },
  }
}
export function currentBill(o: Order, number: string, stage: 'pay' | 'settle') {
  // Receipt validation already checked paidAt against the invoice deadline.
  if (
    !fixture() ||
    !o.billExpiresAt ||
    (stage === 'pay' && o.billExpiresAt <= new Date())
  )
    return false
  const b = inquiry(o.supplierCode, number)
  if (
    number.endsWith('005') ||
    (number.endsWith('006') && (stage === 'settle' || o.cost > b.cost))
  )
    b.cost += 1000n
  return (
    b.billId === o.billId &&
    b.billPeriod === o.billPeriod &&
    b.cost === o.cost &&
    b.billPenalty === o.billPenalty
  )
}
