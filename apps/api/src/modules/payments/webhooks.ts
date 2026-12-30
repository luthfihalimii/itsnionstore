import {
  Controller,
  Post,
  Req,
  HttpCode,
  ForbiddenException,
  BadRequestException,
  ServiceUnavailableException,
  SetMetadata,
  type RawBodyRequest,
} from '@nestjs/common'
import { createHmac } from 'node:crypto'
import type { Request } from 'express'
import { isUUID } from 'class-validator'
import { localPayments } from '../catalog/provider'
import { callback } from './mayar'
import { db, setting } from '../../db'
import { protect, queue } from '../../jobs/state'
import { hash } from '../auth/security'
import { client, equal, secret, signature } from './doku'

export async function record(
  provider: 'doku' | 'mayar' | 'digiflazz',
  raw: Buffer,
) {
  const id = provider + '-' + hash(raw.toString())
  await db.$transaction(async (tx) => {
    const created = await tx.providerEvent.createMany({
      data: [
        { id, provider, body: protect(raw.toString()), received: new Date() },
      ],
      skipDuplicates: true,
    })
    if (created.count) await queue(tx, 'event:' + id, provider)
    else
      await tx.providerEvent.update({
        where: { id },
        data: { duplicates: { increment: 1 } },
      })
  })
}
@SetMetadata('providerWebhook', true)
@Controller('webhooks')
export class Webhooks {
  @HttpCode(200)
  @Post('mayar')
  async mayar(@Req() req: Request) {
    if (
      localPayments() ||
      process.env.MAYAR_ENABLED !== 'true' ||
      !equal(req.get('x-callback-token') || '', setting('MAYAR_WEBHOOK_TOKEN'))
    )
      throw new ForbiddenException()
    const { event, data } = req.body ?? {}
    if (event !== 'payment.received') return { ok: true }
    const { transactionId, productId, merchantId } = data ?? {}
    if (
      merchantId !== setting('MAYAR_MERCHANT_ID') ||
      (transactionId != null && !isUUID(transactionId)) ||
      (productId != null && !isUUID(productId)) ||
      (!transactionId && !productId)
    )
      throw new BadRequestException()
    // Persist only the provider-verified receipt, never the callback's customer fields.
    let recorded = false
    for await (const receipt of callback(transactionId, productId)) {
      await record('mayar', Buffer.from(JSON.stringify(receipt)))
      recorded = true
    }
    if (!recorded)
      throw new ServiceUnavailableException('Status Mayar belum final.')
    return { ok: true }
  }
  @HttpCode(200)
  @Post('doku')
  async doku(@Req() req: RawBodyRequest<Request>) {
    const raw = req.rawBody,
      id = req.get('request-id'),
      date = req.get('request-timestamp')
    if (
      !raw ||
      !id ||
      !date ||
      !Number.isFinite(Date.parse(date)) ||
      Date.parse(date) > Date.now() + 300000 ||
      req.get('client-id') !== client() ||
      !equal(
        req.get('signature') || '',
        signature(id, date, req.originalUrl, raw),
      )
    )
      throw new ForbiddenException()
    if (!req.body?.order || !req.body?.transaction)
      throw new BadRequestException()
    await record('doku', raw)
    return { ok: true }
  }
  @HttpCode(200)
  @Post('digiflazz')
  async digi(@Req() req: RawBodyRequest<Request>) {
    const raw = req.rawBody,
      event = req.get('x-digiflazz-event')
    if (
      !raw ||
      !equal(
        req.get('x-hub-signature') || '',
        'sha1=' +
          createHmac('sha1', secret('digiflazz')).update(raw).digest('hex'),
      )
    )
      throw new ForbiddenException()
    if (event === 'ping') return { ok: true }
    if (
      !['create', 'update'].includes(event || '') ||
      req.get('user-agent') !== 'Digiflazz-Hookshot' ||
      !req.body?.data?.ref_id
    )
      throw new BadRequestException()
    await record('digiflazz', raw)
    return { ok: true }
  }
}
