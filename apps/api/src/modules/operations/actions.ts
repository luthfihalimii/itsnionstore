import { NoContactDetails } from './note'
import { refreshEdition } from './editions'
import { cancelBenefits } from '../loyalty/rewards'
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Headers,
  Param,
  Post,
  Req,
} from '@nestjs/common'
import { ApiProperty, ApiHeader } from '@nestjs/swagger'
import {
  Equals,
  IsISO8601,
  IsUUID,
  Length,
  Matches,
  isUUID,
} from 'class-validator'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { lock } from '../catalog/rules'
import { db, audit } from '../../db'
import { locked, protect, minute } from '../../jobs/state'
import { limit, type AdminRequest } from '../auth/auth'
import { hash, passwordKey } from '../auth/security'
import { queueEmail } from '../customers/mailketing'

class Reauth {
  @ApiProperty() @Length(1, 128) password!: string
}
class Verified extends Reauth {
  @NoContactDetails()
  @ApiProperty() @Length(3, 300) @Matches(/\S/) reason!: string
  @ApiProperty() @Equals(true) verified!: true
}
class RequestRefund extends Verified {
  @ApiProperty() @IsUUID() receiptId!: string
  @ApiProperty() @Matches(/^[\w .-]{2,60}$/) @Matches(/\S/) channel!: string
}
class Confirm extends Reauth {
  @ApiProperty() @Length(3, 160) @Matches(/\S/) proof!: string
  @ApiProperty()
  @Matches(/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/)
  @IsISO8601({ strict: true })
  returned!: string
}
class Fee extends Confirm {
  @ApiProperty() @Matches(/^\d{1,16}$/) fee!: string
}
async function verify(actor: string, password: string) {
  limit('reauth:' + actor, 20)
  const admin = await db.admin.findUniqueOrThrow({ where: { id: actor } })
  const [salt, digest] = admin.password.split(':')
  if (
    !timingSafeEqual(
      await passwordKey(password, salt),
      Buffer.from(digest, 'hex'),
    )
  )
    throw new ForbiddenException('Sandi tidak sesuai.')
}
function date(value: string, min: Date) {
  const d = new Date(value)
  if (!Number.isFinite(+d) || d > new Date() || +d < +min - minute)
    throw new BadRequestException('Periksa waktu bukti.')
  return d
}
const ineligible = () =>
  new ConflictException({
    code: 'REFUND_NOT_ELIGIBLE',
    message:
      'Dana belum dapat dikembalikan. Periksa penerimaan dan hasil akhir pengiriman.',
  })
@Controller('admin')
export class Actions {
  @Post('orders/:invoice/recover-access')
  async issue(
    @Req() req: AdminRequest,
    @Param('invoice') invoice: string,
    @Body() b: Verified,
  ) {
    await verify(req.actor, b.password)
    const code = randomBytes(16).toString('hex'),
      expires = new Date(Date.now() + 10 * minute)
    return db.$transaction(async (tx) => {
      const o = await tx.order.update({
        where: { invoice, customerId: null },
        data: { recoveryHash: hash(code), recoveryExpires: expires },
      })
      await audit(tx, req.actor, 'RECOVERY_ISSUED', o.id, {
        reasonProtected: protect(b.reason),
        expires: expires.toISOString(),
      })
      return { code, expires }
    })
  }
  @Post('receipts/:id/settlements')
  async settle(
    @Req() req: AdminRequest,
    @Param('id') receiptId: string,
    @Body() b: Fee,
  ) {
    await verify(req.actor, b.password)
    return db.$transaction(async (tx) => {
      const r = await tx.receipt.findUniqueOrThrow({ where: { id: receiptId } })
      if (!r.orderId || r.currency !== 'IDR' || BigInt(b.fee) > r.amount)
        throw new BadRequestException()
      const o = await locked(tx, r.orderId)
      const prior = await tx.settlement.findFirst({
        where: { receiptId },
        orderBy: { id: 'desc' },
      })
      const estimate = r.primary ? (o.payment?.estimatedFee ?? o.fee) : 0n
      const fee = BigInt(b.fee),
        settledAt = date(b.returned, r.paidAt)
      const row = await tx.settlement.create({
        data: {
          receiptId,
          fee,
          settledAt,
          proof: protect(b.proof),
          actor: req.actor,
        },
      })
      await tx.job.create({
        data: {
          kind: 'edition:' + row.id,
          result: [
            r.paidAt,
            settledAt,
            prior?.settledAt,
            o.delivery?.finished,
          ].flatMap((d) => (d ? [d.toISOString()] : [])),
        },
      })
      await audit(tx, req.actor, 'SETTLEMENT', o.id, {
        receiptId,
        from: String(prior?.fee ?? estimate),
        fee: String(fee),
        entry: row.id,
      })
      if (fee !== estimate) {
        const open = await tx.review.findFirst({
          where: { receiptId, reason: 'FEE_DIFFERENCE', resolved: null },
        })
        if (!open)
          await tx.review.create({
            data: {
              identity: 'FEE_DIFFERENCE:' + row.id,
              reason: 'FEE_DIFFERENCE',
              orderId: o.id,
              receiptId,
              blocks: false,
              opened: new Date(),
            },
          })
      }
      return { id: row.id }
    })
  }
  @Post('orders/:invoice/refunds')
  @ApiHeader({ name: 'Idempotency-Key' })
  request(
    @Req() req: AdminRequest,
    @Param('invoice') invoice: string,
    @Body() b: RequestRefund,
    @Headers('idempotency-key') key: string,
  ) {
    return this.record(req.actor, key, invoice, 'REQUESTED', b)
  }
  @Post('refunds/:id/start')
  @ApiHeader({ name: 'Idempotency-Key' })
  start(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() b: Reauth,
    @Headers('idempotency-key') key: string,
  ) {
    return this.record(req.actor, key, id, 'IN_PROGRESS', b)
  }
  @Post('refunds/:id/confirm')
  @ApiHeader({ name: 'Idempotency-Key' })
  confirm(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() b: Confirm,
    @Headers('idempotency-key') key: string,
  ) {
    return this.record(req.actor, key, id, 'REFUNDED', b)
  }
  private async record(
    actor: string,
    key: string,
    target: string,
    status: string,
    b: Reauth | RequestRefund | Confirm,
  ) {
    if (!isUUID(key, '4'))
      throw new BadRequestException('Kunci upaya wajib diisi.')
    await verify(actor, b.password)
    const fingerprint = hash(
      JSON.stringify([
        actor,
        target,
        status,
        'receiptId' in b
          ? [b.receiptId, b.reason, b.channel]
          : 'proof' in b
            ? [b.proof, b.returned]
            : null,
      ]),
    )
    return db.$transaction(async (tx) => {
      const receiptId =
        'receiptId' in b
          ? b.receiptId
          : (await tx.refund.findUniqueOrThrow({ where: { id: target } }))
              .receiptId
      const receipt = await tx.receipt.findUniqueOrThrow({
        where: { id: receiptId },
      })
      if (!receipt.orderId) throw ineligible()
      await lock(tx)
      const o = await locked(tx, receipt.orderId)
      await tx.$queryRaw`SELECT id FROM "Receipt" WHERE id=${receiptId} FOR UPDATE`
      const r = await tx.receipt.findUniqueOrThrow({
        where: { id: receiptId },
        include: { refund: true },
      })
      const prior = await tx.refundAttempt.findUnique({ where: { key } })
      if (prior) {
        if (prior.fingerprint !== fingerprint)
          throw new ConflictException({
            code: 'IDEMPOTENCY_CONFLICT',
            message: 'Isi upaya berbeda.',
          })
        return {
          id: prior.refundId,
          status: prior.status,
          amount: r.refund?.amount ?? r.amount,
        }
      }
      if (r.refund?.automatic) throw ineligible()
      if (r.currency !== 'IDR' || ('receiptId' in b && target !== o.invoice))
        throw ineligible()
      const failed = r.primary
        ? o.lines.filter((l) => l.status === 'FAILED' && l.finished)
        : []
      const amount =
        r.primary && o.lines.length
          ? failed.reduce((total, l) => total + l.total, 0n)
          : r.amount
      if (
        r.primary &&
        (o.paymentStatus !== 'PAID' ||
          !['FAILED', 'PARTIAL'].includes(o.fulfillmentStatus) ||
          !amount ||
          amount > r.amount ||
          (o.fulfillmentStatus === 'PARTIAL' &&
            (amount === r.amount || failed.length !== 1)) ||
          (o.fulfillmentStatus === 'FAILED' && amount !== r.amount) ||
          o.lines.some((l) => !l.finished) ||
          (r.refund?.amount != null && r.refund.amount !== amount) ||
          !o.delivery?.finished ||
          o.cases.length ||
          r.amount !== o.total)
      )
        throw ineligible()
      if (
        !r.primary &&
        !(await tx.review.findFirst({
          where: {
            receiptId,
            reason: {
              in: ['EXTRA_PAYMENT', 'LATE_PAYMENT', 'PAYMENT_MISMATCH'],
            },
          },
        }))
      )
        throw ineligible()
      const now = new Date()
      let refund
      if ('receiptId' in b) {
        if (
          r.refund ||
          (b.channel !== r.gateway.toUpperCase() && b.channel !== r.channel)
        )
          throw ineligible()
        refund = await tx.refund.create({
          data: {
            receiptId,
            amount,
            status,
            requested: now,
            reason: b.reason,
            channel: b.channel,
          },
        })
        if (failed.length)
          await tx.orderLine.updateMany({
            where: { orderId: o.id, status: 'FAILED' },
            data: { refundId: refund.id },
          })
      } else {
        if (
          r.refund?.status !==
          (status === 'IN_PROGRESS' ? 'REQUESTED' : 'IN_PROGRESS')
        )
          throw ineligible()
        refund = await tx.refund.update({
          where: { receiptId },
          data:
            'proof' in b
              ? {
                  status,
                  confirmed: now,
                  returned: date(b.returned, r.refund.started!),
                  proof: protect(b.proof),
                }
              : { status, started: now },
        })
      }
      if (
        status === 'REFUNDED' &&
        r.primary &&
        o.lines[0]?.status !== 'SUCCESS'
      )
        await cancelBenefits(tx, o.id)
      if (refund.confirmed) {
        await refreshEdition(tx, refund.confirmed)
        await queueEmail(tx, o, refund.id)
      }
      await tx.refundAttempt.create({
        data: { key, fingerprint, refundId: refund.id, status },
      })
      await tx.order.update({
        where: { id: o.id },
        data: {
          updatedAt: now,
          version: { increment: 1 },
          refundStartedAt:
            r.primary && status === 'REQUESTED' ? now : undefined,
        },
      })
      await audit(tx, actor, 'REFUND_' + status, o.id, {
        receiptId,
        refundId: refund.id,
        amount: String(amount),
        lines: failed.map((l) => l.position),
        channel: refund.channel,
      })
      return { id: refund.id, status, amount }
    })
  }
}
