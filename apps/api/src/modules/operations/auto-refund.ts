import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Req,
  Param,
  ParseUUIDPipe,
  NotFoundException,
} from '@nestjs/common'
import { ApiProperty } from '@nestjs/swagger'
import { IsBoolean, IsInt, Max, Min } from 'class-validator'
import { audit, db, type Tx } from '../../db'
import { change, locked, protect, queue, review } from '../../jobs/state'
import { Version } from '../catalog/dto'
import { localSuppliers } from '../catalog/provider'
import { conflict, lock } from '../catalog/rules'
import type { AdminRequest } from '../auth/auth'
import { queueEmail } from '../customers/mailketing'
import { cancelBenefits } from '../loyalty/rewards'
import { refreshEdition } from './editions'
import { range, today } from './reports'

const channel = 'QRIS_DOKU'
class Limits extends Version {
  @ApiProperty() @IsBoolean() enabled!: boolean
  @ApiProperty() @IsInt() @Min(1) @Max(500000) perRefund!: number
  @ApiProperty() @IsInt() @Min(1) @Max(5000000) daily!: number
}

async function spent(tx: Tx, at: Date) {
  const sum = await tx.refund.aggregate({
    where: { automatic: true, channel, requested: range({}, today(at)) },
    _sum: { amount: true },
  })
  return sum._sum.amount ?? 0n
}
@Controller('admin/auto-refund')
export class AutoRefund {
  @Get() async policy() {
    if (!localSuppliers()) return { available: false }
    const policy = await db.refundPolicy.findUniqueOrThrow({
      where: { channel },
    })
    return { available: true, ...policy, spent: await spent(db, new Date()) }
  }
  @Post(':id/check') async reconcile(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AdminRequest,
  ) {
    if (!localSuppliers())
      throw new BadRequestException('Khusus simulasi lokal.')
    const refund = await db.refund.findUnique({
      where: { id, automatic: true },
      select: { receipt: { select: { orderId: true } } },
    })
    if (!refund?.receipt.orderId) throw new NotFoundException()
    return checkRefund(refund.receipt.orderId, req.actor)
  }
  @Post() save(@Req() req: AdminRequest, @Body() b: Limits) {
    if (!localSuppliers() || b.daily < b.perRefund)
      throw new BadRequestException('Periksa mode simulasi dan batas refund.')
    return db.$transaction(async (tx) => {
      await lock(tx)
      const { version, enabled, perRefund, daily } = b
      const result = await tx.refundPolicy.updateMany({
        where: { channel, version },
        data: { enabled, perRefund, daily, version: { increment: 1 } },
      })
      if (!result.count) conflict()
      await audit(tx, req.actor, 'REFUND_POLICY', channel, {
        enabled,
        perRefund,
        daily,
        version: version + 1,
      })
      return { version: version + 1 }
    })
  }
}

// Only the local pre-acceptance rejection can call this, inside the delivery transaction.
export async function refundRejected(tx: Tx, id: string) {
  if (!localSuppliers()) return
  const policy = await tx.refundPolicy.findUniqueOrThrow({ where: { channel } })
  if (!policy.enabled) return
  const o = await locked(tx, id)
  if (
    !o.route ||
    o.supplierCode !== 'GAME170' ||
    o.lines.length ||
    o.refundStartedAt ||
    o.paymentStatus !== 'PAID' ||
    o.payment?.gateway !== 'doku' ||
    o.fulfillmentStatus !== 'FAILED' ||
    !o.delivery?.finished ||
    !o.delivery.supplierFailure ||
    o.delivery.serial ||
    o.delivery.actualCost !== null ||
    !o.reservation.releasedAt ||
    o.total <= 0n
  )
    return
  const receipts = await tx.receipt.findMany({
    where: { orderId: id },
    include: { refund: true },
    take: 2,
  })
  const r = receipts[0]
  if (
    receipts.length !== 1 ||
    !r.primary ||
    r.gateway !== 'doku' ||
    r.channel !== channel ||
    r.currency !== 'IDR' ||
    r.amount !== o.total ||
    r.refund
  )
    return
  const now = new Date()
  const open = await tx.review.findFirst({
    where: {
      orderId: id,
      resolved: null,
      reason: { not: 'ROUTING_EXHAUSTED' },
    },
  })
  if (
    open ||
    o.total > policy.perRefund ||
    (await spent(tx, now)) + o.total > policy.daily
  ) {
    await review(tx, 'REFUND_MANUAL', o, undefined, r.id, false)
    return
  }
  // The fixture commits the provider result with the request. A lost reply never resubmits it.
  const refund = await tx.refund.create({
    data: {
      receiptId: r.id,
      automatic: true,
      requested: now,
      started: now,
      channel,
      status: 'IN_PROGRESS',
      amount: r.amount,
      reason: 'Penolakan final GAME170 tanpa pengiriman atau debit',
      fixture: {
        create: { receiptRef: r.reference, amount: r.amount, returned: now },
      },
    },
  })
  await change(tx, o, 'REFUND_AUTO_STARTED', { refundStartedAt: now })
  await audit(tx, 'system', 'REFUND_SUBMITTED', id, {
    refundId: refund.id,
    receiptId: r.id,
    amount: String(r.amount),
    channel,
    version: policy.version,
  })
  await queue(tx, 'refund:' + id, 'doku')
}

// Read the simulated gateway ledger by the original refund ID, even after a lease expires.
export async function checkRefund(id: string, actor = 'system') {
  return db.$transaction(async (tx) => {
    await lock(tx)
    const o = await locked(tx, id)
    const refund = await tx.refund.findFirstOrThrow({
      where: { automatic: true, receipt: { orderId: id, primary: true } },
      include: { receipt: true, fixture: true },
    })
    if (refund.confirmed) return { status: refund.status }
    if (actor !== 'system')
      await audit(tx, actor, 'REFUND_CHECK', id, { refundId: refund.id })
    const proof = refund.fixture
    const r = refund.receipt
    if (
      !localSuppliers() ||
      !proof ||
      proof.receiptRef !== r.reference ||
      proof.amount !== refund.amount ||
      refund.amount !== r.amount ||
      r.amount !== o.total ||
      r.gateway !== 'doku' ||
      r.channel !== channel ||
      r.currency !== 'IDR' ||
      !refund.started ||
      proof.returned < refund.started ||
      proof.returned > new Date() ||
      refund.channel !== channel ||
      refund.status !== 'IN_PROGRESS' ||
      o.paymentStatus !== 'PAID' ||
      o.fulfillmentStatus !== 'FAILED' ||
      !o.delivery?.finished ||
      o.lines.length ||
      o.cases.length
    ) {
      await review(tx, 'REFUND_UNCERTAIN', o, undefined, r.id, false)
      return { status: refund.status }
    }
    const now = new Date()
    await tx.refund.update({
      where: { id: refund.id },
      data: {
        status: 'REFUNDED',
        returned: proof.returned,
        confirmed: now,
        proof: protect('Simulasi QRIS DOKU ' + refund.id),
      },
    })
    await tx.review.updateMany({
      where: {
        orderId: id,
        receiptId: r.id,
        reason: 'REFUND_UNCERTAIN',
        resolved: null,
      },
      data: { resolved: now, summary: 'Bukti refund simulasi terverifikasi' },
    })
    await cancelBenefits(tx, id)
    await refreshEdition(tx, now)
    await queueEmail(tx, o, refund.id)
    await tx.order.update({
      where: { id },
      data: { updatedAt: now, version: { increment: 1 } },
    })
    await audit(tx, 'system', 'REFUND_REFUNDED', id, {
      refundId: refund.id,
      receiptId: r.id,
      amount: String(r.amount),
      channel,
    })
    return { status: 'REFUNDED' }
  })
}
