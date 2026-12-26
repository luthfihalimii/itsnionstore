import {
  Controller,
  Post,
  Req,
  HttpCode,
  ForbiddenException,
  BadRequestException,
  SetMetadata,
  type RawBodyRequest,
} from '@nestjs/common'
import { createHmac } from 'node:crypto'
import type { Request } from 'express'
import { db } from '../../db'
import { protect, queue } from '../../jobs/state'
import { hash } from '../auth/security'
import { client, equal, secret, signature } from './doku'

export async function record(provider: 'doku' | 'digiflazz', raw: Buffer) {
  const id = provider + '-' + hash(raw.toString())
  await db.$transaction(async (tx) => {
    const created = await tx.providerEvent.createMany({
      data: [
        { id, provider, body: protect(raw.toString()), received: new Date() },
      ],
      skipDuplicates: true,
    })
    if (created.count) await queue(tx, 'event:' + id)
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
