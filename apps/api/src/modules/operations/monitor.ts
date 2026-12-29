import { Injectable } from '@nestjs/common'
import { Interval } from '@nestjs/schedule'
import { audit, db } from '../../db'
import { minute } from '../../jobs/state'

@Injectable()
export class Monitor {
  @Interval(minute)
  async tick() {
    const now = new Date()
    const start = new Date(
      Math.floor(+now / (10 * minute)) * 10 * minute - 10 * minute,
    )
    await db.$transaction(async (tx) => {
      const signals = await tx.$queryRaw<
        { id: string; attempts: number; targets: number }[]
      >`
        SELECT (array_agg(id ORDER BY "createdAt",id))[1] AS id,
          count(*)::int AS attempts, count(DISTINCT "destinationHash")::int AS targets
        FROM "Order" WHERE "createdAt">=${start.toISOString()}::timestamp AND "createdAt"<=${now.toISOString()}::timestamp
        GROUP BY "customerId" IS NULL, coalesce("customerId","guestId"),
          floor(extract(epoch FROM "createdAt")/600)
        HAVING count(*)>=5 OR count(DISTINCT "destinationHash")>=3`
      for (const { id, attempts, targets } of signals) {
        const reason = 'UNUSUAL_ACTIVITY'
        const result = await tx.review.createMany({
          skipDuplicates: true,
          data: [
            {
              identity: reason + ':' + id,
              orderId: id,
              reason,
              blocks: false,
              opened: now,
              note:
                attempts +
                ' invoice dan ' +
                targets +
                ' tujuan utama dalam satu interval 10 menit. Periksa riwayat pesanan.',
            },
          ],
        })
        if (result.count)
          await audit(tx, 'scheduler', reason, id, { attempts, targets })
      }
    })
  }
}
