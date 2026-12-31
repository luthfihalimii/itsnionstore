import { Body, Controller, Get, Post, Req } from '@nestjs/common'
import { ApiProperty } from '@nestjs/swagger'
import { IsIn, IsInt, Min } from 'class-validator'
import { serviceCategories, serviceNames, serviceStates } from '@topup/shared'
import { audit, db } from '../../db'
import { minute } from '../../jobs/state'
import { Storefront, type AdminRequest } from '../auth/auth'
import { paused } from '../catalog/campaigns'
import { conflict, lock } from '../catalog/rules'

class Notice {
  @ApiProperty() @IsIn(serviceCategories) category!: string
  @ApiProperty()
  @IsIn(Object.keys(serviceNames))
  service!: keyof typeof serviceNames
  @ApiProperty()
  @IsIn(Object.keys(serviceStates))
  state!: keyof typeof serviceStates
  @ApiProperty() @IsInt() @Min(0) version!: number
}

const fields = { category: true, service: true, state: true, at: true }
const latest = () => db.$queryRaw<
  { category: string; service: string; state: string; at: Date }[]
>`
  SELECT DISTINCT ON (category,service) category,service,state,at
  FROM "ServiceNotice" ORDER BY category,service,id DESC`
async function delayedCategories(at: Date) {
  const delayed = await db.order.groupBy({
    by: ['category'],
    where: {
      paymentStatus: 'PAID',
      fulfillmentStatus: { in: ['QUEUED', 'PROCESSING', 'WAITING_PAYMENT'] },
      payment: {
        receipts: {
          some: { primary: true, paidAt: { lt: new Date(+at - 15 * minute) } },
        },
      },
    },
  })
  return new Set(delayed.map((r) => r.category))
}
@Storefront()
@Controller('service-status')
export class PublicStatus {
  private delayed?: {
    until: number
    result: ReturnType<typeof delayedCategories>
  }

  private async signals(at: Date) {
    // Share the expensive query across visitors, but read maintenance switches live.
    if (!this.delayed || +at >= this.delayed.until) {
      const result = delayedCategories(at)
      this.delayed = { until: +at + 30000, result }
      result.catch(() => {
        if (this.delayed?.result === result) this.delayed = undefined
      })
    }
    const [delayed, checkout] = await Promise.all([
      this.delayed.result,
      paused(db),
    ])
    return { delayed, paused: checkout }
  }

  @Get() async report() {
    const at = new Date()
    const [current, history, monitor] = await Promise.all([
      latest(),
      db.serviceNotice.findMany({
        orderBy: { id: 'desc' },
        take: 20,
        select: fields,
      }),
      this.signals(at).catch(() => null),
    ])
    const rows = serviceCategories.map((category) => {
      function status(service: keyof typeof serviceNames) {
        const manual = current.find(
          (r) => r.category === category && r.service === service,
        )
        if (manual && manual.state !== 'auto')
          return serviceStates[manual.state as keyof typeof serviceStates]
        if (!monitor) return 'Belum diketahui'
        if (
          service === 'payment'
            ? monitor.paused
            : process.env.DELIVERY_PAUSED === 'true'
        )
          return serviceStates.maintenance
        if (service === 'delivery' && monitor.delayed.has(category))
          return serviceStates.degraded
        return 'Tidak ada laporan gangguan'
      }
      return {
        category,
        payment: status('payment'),
        delivery: status('delivery'),
      }
    })
    return { at, rows, monitoring: !!monitor, history }
  }
}

@Controller('admin/service-status')
export class StatusAdmin {
  @Get() async list() {
    const notices = await db.serviceNotice.findMany({
      orderBy: { id: 'desc' },
      take: 20,
    })
    return { version: notices[0]?.id ?? 0, notices }
  }
  @Post() publish(@Req() req: AdminRequest, @Body() b: Notice) {
    return db.$transaction(async (tx) => {
      await lock(tx)
      const last = await tx.serviceNotice.findFirst({ orderBy: { id: 'desc' } })
      if ((last?.id ?? 0) !== b.version) conflict()
      const { category, service, state } = b
      const saved = await tx.serviceNotice.create({
        data: { category, service, state },
      })
      await audit(tx, req.actor, 'SERVICE_NOTICE', String(saved.id), {
        category,
        service,
        state,
      })
      return saved
    })
  }
}
