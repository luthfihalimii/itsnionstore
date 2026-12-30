import { paused } from '../catalog/campaigns'
import {
  Body,
  ConflictException,
  Controller,
  Headers,
  HttpCode,
  NotFoundException,
  Post,
  Req,
  Res,
  BadRequestException,
  ServiceUnavailableException,
} from '@nestjs/common'
import type { Request, Response } from 'express'
import {
  ApiProperty,
  ApiHeader,
  ApiCookieAuth,
  ApiResponse,
} from '@nestjs/swagger'
import { Matches, isUUID } from 'class-validator'
import { randomUUID } from 'node:crypto'
import { db } from '../../db'
import { Storefront, limit } from '../auth/auth'
import { currentBill, billChanged } from '../orders/bills'
import { target } from '../fulfillment/digiflazz'
import { owned } from '../orders/orders'
import { localPayments } from '../catalog/provider'
import {
  canPay,
  locked,
  minute,
  protect,
  reveal,
  queue,
  change,
  type Locked,
} from '../../jobs/state'
import { policy, quote } from './gateways'
import * as mayar from './mayar'
import * as doku from './doku'
import { record } from './webhooks'

class Pay {
  @ApiProperty() @Matches(/^INV-[0-9A-F]{20}$/) invoice!: string
}
function ready(o: Locked) {
  if (!canPay(o))
    throw new ConflictException('Pembayaran tidak tersedia. Periksa invoice.')
  return o.payment?.url
    ? {
        url: (o.payment.gateway === 'mayar' ? mayar : doku).safeUrl(
          reveal(o.payment.url),
          o.invoice,
        ),
        expiresAt: o.expiresAt,
      }
    : null
}
@Storefront()
@ApiCookieAuth('__Host-guest')
@Controller('payments')
export class Payments {
  @ApiResponse({
    status: 200,
    description: 'URL Checkout terverifikasi untuk sesi aktif',
  })
  @ApiResponse({
    status: 202,
    description: 'PAYMENT_VERIFYING, periksa invoice yang sama',
  })
  @Post()
  @HttpCode(200)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async pay(
    @Body() body: Pay,
    @Headers('idempotency-key') attempt: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!isUUID(attempt, '4'))
      throw new BadRequestException('Kunci upaya tidak valid.')
    limit('pay:' + req.ip, 60)
    const start = await db.$transaction(async (tx) => {
      const found = await tx.order.findFirstOrThrow({
        where: { invoice: body.invoice, ...owned(req) },
      })
      const o = await locked(tx, found.id)
      if (o.accessId !== found.accessId || o.customerId !== found.customerId)
        throw new NotFoundException()
      if (!o.payment && (await paused(tx)))
        throw new ServiceUnavailableException({
          code: 'CHECKOUT_PAUSED',
          message: 'Pembayaran baru sedang dihentikan.',
        })
      const url = ready(o)
      if (o.billId && !currentBill(o, target(o), 'pay')) {
        if (localPayments() && !o.payment)
          await change(tx, o, 'BILL_QUOTE_INVALIDATED', {
            expiresAt: new Date(),
          })
        return { invalidBill: true }
      }
      const guestId = o.accessId ?? o.guestId
      await tx.paymentAttempt.createMany({
        data: [{ guestId, attempt, orderId: o.id }],
        skipDuplicates: true,
      })
      const prior = await tx.paymentAttempt.findUniqueOrThrow({
        where: { guestId_attempt: { guestId, attempt } },
      })
      if (prior.orderId !== o.id)
        throw new ConflictException('Isi upaya berbeda.')
      if (o.payment) return { o, url }
      const requestId = randomUUID()
      const { gateway, policyVersion, dokuFee, mayarFee } = quote(
        await policy(tx),
        o.total,
        o.fee,
      )
      if (!gateway)
        throw new ServiceUnavailableException(
          'Tidak ada kanal pembayaran yang memenuhi batas biaya.',
        )
      await tx.payment.create({
        data: {
          orderId: o.id,
          requestId,
          gateway,
          policyVersion,
          dokuFee,
          estimatedFee: gateway === 'mayar' ? mayarFee : dokuFee,
        },
      })
      await change(tx, o, 'CHECKOUT_STARTED', { paymentStartedAt: new Date() })
      await queue(tx, 'pay:' + o.id, gateway, new Date(Date.now() + minute))
      return { o, requestId, gateway }
    })
    if (start.invalidBill) throw billChanged()
    if (start.url) return start.url
    if (start.requestId) {
      const session: {
        url: string
        expiresAt: Date
        linkId?: string
        transactionId?: string
      } | null = await (start.gateway === 'mayar' ? mayar : doku)
        .createSession(start.o, start.requestId)
        .catch(() => null)
      if (session) {
        const accessible = await db.$transaction(async (tx) => {
          const o = await locked(tx, start.o.id)
          if (
            !canPay(o) ||
            session.expiresAt <= new Date() ||
            (o.payment?.linkId &&
              (o.payment.linkId !== session.linkId ||
                o.payment.transactionId !== session.transactionId))
          )
            throw new ConflictException('Periksa status invoice.')
          await tx.payment.update({
            where: { orderId: o.id },
            data: {
              url: protect(session.url),
              linkId: session.linkId,
              transactionId: session.transactionId,
            },
          })
          await change(tx, o, 'CHECKOUT_READY', {
            expiresAt: session.expiresAt,
          })
          return tx.order.findFirst({
            where: { id: o.id, ...owned(req) },
            select: { id: true },
          })
        })
        if (!accessible) throw new NotFoundException()
        return { url: session.url, expiresAt: session.expiresAt }
      }
    }
    res.status(202)
    return { code: 'PAYMENT_VERIFYING', invoice: body.invoice }
  }
  @HttpCode(200)
  @Post('simulate')
  async simulate(@Req() req: Request, @Body() body: Pay) {
    if (!localPayments()) throw new NotFoundException()
    limit('simulation:' + req.ip, 30)
    const o = await db.order.findFirstOrThrow({
      where: { invoice: body.invoice, ...owned(req) },
      include: { payment: true },
    })
    if (
      !o.payment?.url ||
      o.paymentStatus !== 'PENDING' ||
      o.expiresAt <= new Date()
    )
      throw new ConflictException()
    if (o.billId && !currentBill(o, target(o), 'pay')) throw billChanged()
    const payload = {
      service: { id: 'QRIS' },
      channel: {
        id: o.payment.gateway === 'mayar' ? 'QRIS_MAYAR' : 'QRIS_DOKU',
      },
      order: {
        invoice_number: o.invoice,
        currency: 'IDR',
        amount: String(o.total),
      },
      transaction: { status: 'SUCCESS', date: doku.timestamp() },
      emoney_payment: { approval_code: o.payment.requestId },
    }
    await record(
      o.payment.gateway === 'mayar' ? 'mayar' : 'doku',
      Buffer.from(JSON.stringify(payload)),
    )
    return { ok: true }
  }
}
