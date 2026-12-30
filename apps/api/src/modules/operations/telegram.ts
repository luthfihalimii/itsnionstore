import { providerStats, health } from './suppliers'
import { Injectable } from '@nestjs/common'
import { Interval } from '@nestjs/schedule'
import { randomUUID } from 'node:crypto'
import { db, setting } from '../../db'
import { minute } from '../../jobs/state'
import { fixture } from '../catalog/provider'
import { balance } from '../catalog/rules'
import { pending } from './reports'

@Injectable()
export class Telegram {
  @Interval(minute)
  async tick() {
    const token = process.env.TELEGRAM_BOT_TOKEN
    const chat = process.env.TELEGRAM_ADMIN_CHAT_ID
    if (!token && !chat) return
    if (fixture()) return
    if (
      !token ||
      !/^\d+:[\w-]+$/.test(token) ||
      !chat ||
      !/^-?[1-9]\d{0,18}$/.test(chat)
    ) {
      console.warn('Konfigurasi Telegram admin tidak valid.')
      return
    }

    const now = new Date()
    const kind = 'telegram'
    const lease = randomUUID()
    await db.job.createMany({
      data: [{ kind, due: now }],
      skipDuplicates: true,
    })
    const [job] = await db.job.updateManyAndReturn({
      where: {
        kind,
        due: { lte: now },
        OR: [{ until: null }, { until: { lt: now } }],
      },
      data: { lease, until: new Date(+now + minute), state: 'RUNNING' },
    })
    if (!job) return
    const where = { kind, lease }
    let stage = 'pembacaan data'
    try {
      const cutoff = new Date(+now - 15 * minute)
      const [funds, { rows, overdue }, stuck] = await db.$transaction(
        async (tx) =>
          [
            await balance(tx),
            await providerStats(tx, now),
            await tx.order.count({
              where: {
                ...pending,
                OR: [
                  { delivery: { started: { lte: cutoff } } },
                  {
                    payment: {
                      receipts: {
                        some: { primary: true, paidAt: { lte: cutoff } },
                      },
                    },
                  },
                ],
              },
            }),
          ] as const,
        { isolationLevel: 'RepeatableRead' },
      )

      const problems = []
      const delayed = overdue.has(funds.supplier)
      const status = health(
        funds,
        rows.find((r) => r.supplier === funds.supplier),
        delayed,
      )
      const previous = job.result as {
        state: string
        sent: number
        recoveryPending?: boolean
      } | null
      if (status === 'Terganggu') problems.push('DigiFlazz terganggu')
      else if (funds.enabled && !stuck && delayed)
        problems.push('DigiFlazz perlu verifikasi')
      if (!funds.valid) problems.push('Saldo belum terverifikasi')
      if (funds.low)
        problems.push(
          funds.valid
            ? 'Saldo supplier menipis'
            : 'Saldo terakhir tercatat rendah',
        )
      if (!funds.catalogValid) problems.push('Katalog belum diperbarui')
      if (stuck) problems.push('Transaksi macet')
      const state = problems.join(', ')
      const changed = state !== (previous?.state ?? '')
      const reminder = state && +now - (previous?.sent ?? 0) >= 15 * minute
      const pendingRecovery =
        previous?.recoveryPending ??
        previous?.state?.includes('DigiFlazz') ??
        false
      const recovered = pendingRecovery && status === 'Normal'
      const recoveryPending =
        !recovered && (pendingRecovery || state.includes('DigiFlazz'))
      const notify = changed || reminder || recovered
      if (notify) {
        const cleared = recoveryPending
          ? 'Status DigiFlazz · ' + status
          : 'Layanan pulih'
        const text = [
          'ItsNionStore · ' + (state || cleared),
          recovered && state ? 'DigiFlazz pulih' : '',
          stuck ? stuck + ' pesanan terbayar menunggu hasil ≥15 menit.' : '',
          changed && previous?.state && state
            ? 'Sebelumnya · ' + previous.state
            : '',
          setting('WEB_ORIGIN') + '/admin',
        ]
          .filter(Boolean)
          .join('\n')
        stage = 'jaringan'
        const response = await fetch(
          'https://api.telegram.org/bot' + token + '/sendMessage',
          {
            method: 'POST',
            redirect: 'error',
            signal: AbortSignal.timeout(5000),
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              chat_id: chat,
              text,
              link_preview_options: { is_disabled: true },
            }),
          },
        )
        stage = 'respons Telegram'
        if (!response.ok || (await response.json()).ok !== true) throw Error()
      }
      stage = 'penyimpanan status'
      await db.job.updateMany({
        where,
        data: {
          state: 'DONE',
          lease: null,
          until: null,
          attempts: 0,
          due: new Date(+now + minute),
          ...(notify ? { result: { state, sent: +now, recoveryPending } } : {}),
        },
      })
    } catch {
      await db.job.updateMany({
        where,
        data: {
          state: 'FAILED',
          lease: null,
          until: null,
          attempts: { increment: 1 },
          due: new Date(
            +now + minute * Math.min(15, 2 ** Math.min(4, job.attempts)),
          ),
        },
      })
      // Never log the fetch error because its URL may contain the bot token.
      console.warn(
        `Telegram admin gagal pada tahap ${stage}. Akan dicoba kembali.`,
      )
    }
  }
}
