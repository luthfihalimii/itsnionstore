import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  HttpCode,
  Param,
  Patch,
  Post,
  Req,
} from '@nestjs/common'
import { IsBoolean, IsInt, IsUUID, Matches, Max, Min } from 'class-validator'
import { createHmac } from 'node:crypto'
import type { Sku } from '@prisma/client'
import { amount, audit, db, type Tx } from '../../db'
import { minute } from '../../jobs/state'
import type { AdminRequest } from '../auth/auth'
import { key } from '../auth/security'
import { Version } from './dto'
import { localPayments } from './provider'
import { balance, conflict, lock, price, view } from './rules'
import { category } from './categories'

class Rules extends Version {
  @IsInt() @Min(0) @Max(2147483647) autoMargin!: number
  @IsInt() @Min(1) @Max(2147483647) autoStep!: number
  @IsInt() @Min(0) @Max(2147483647) autoLimit!: number
  @IsInt() @Min(0) @Max(100) failRate!: number
  @IsInt() @Min(2) @Max(10000) failSamples!: number
  @IsInt() @Min(1) @Max(1440) waitMinutes!: number
}
class Apply extends Rules {
  @Matches(/^\d{13}\.[a-f0-9]{64}$/) proof!: string
}
class Failure extends Version {
  @IsUUID() ref!: string
  @IsBoolean() supplier!: boolean
}

type Funds = Awaited<ReturnType<typeof balance>>
type Settings = Omit<Rules, 'version'>
function settings(s: Rules): Settings {
  const {
    autoMargin,
    autoStep,
    autoLimit,
    failRate,
    failSamples,
    waitMinutes,
  } = s
  return { autoMargin, autoStep, autoLimit, failRate, failSamples, waitMinutes }
}
function proposal(cost: bigint, r: Settings) {
  const step = BigInt(r.autoStep)
  const floor = amount('MIN_MARGIN')
  const margin = BigInt(r.autoMargin)
  const base = cost + amount('CHANNEL_FEE') + (margin > floor ? margin : floor)
  return ((base + step - 1n) / step) * step
}
function exceeds(a: bigint, b: bigint, limit: number) {
  return (a > b ? a - b : b - a) > BigInt(limit)
}

async function recent(tx: Tx, s: Sku, now: Date) {
  const finished = { gte: new Date(+now - 60 * minute), lte: now }
  const result = { ref: true, finished: true, supplierFailure: true } as const
  const values = {
    cost: true,
    total: true,
    discount: true,
    invoice: true,
  } as const
  const singles = await tx.delivery.findMany({
    where: {
      finished,
      order: {
        supplier: s.supplier,
        supplierCode: s.code,
        lines: { none: {} },
        fulfillmentStatus: { in: ['SUCCESS', 'FAILED'] },
      },
    },
    select: {
      ...result,
      order: { select: { ...values, fulfillmentStatus: true } },
    },
  })
  const lines = await tx.orderLine.findMany({
    where: { skuId: s.id, finished, status: { in: ['SUCCESS', 'FAILED'] } },
    select: {
      ...result,
      cost: true,
      discount: true,
      total: true,
      status: true,
      order: { select: { invoice: true } },
    },
  })
  return [
    ...singles.map(({ order, ...d }) => ({
      ...d,
      ...order,
      status: order.fulfillmentStatus,
      line: false,
    })),
    ...lines.map((l) => ({ ...l, invoice: l.order.invoice, line: true })),
  ].sort((a, b) => +b.finished! - +a.finished! || a.ref.localeCompare(b.ref))
}
type Results = Awaited<ReturnType<typeof recent>>

function decide(
  s: Sku,
  r: Settings,
  rows: Results,
  now: Date,
  reviewing: boolean,
) {
  const before = price(s).total
  const manual = price({ cost: s.cost, markup: s.markup, mode: s.mode }).total
  const proposed = r.autoMargin ? proposal(s.cost, r) : manual
  const priceHeld =
    !!r.autoMargin &&
    ((!reviewing &&
      (s.priceHeld || exceeds(s.cost, s.autoCost ?? s.cost, r.autoLimit))) ||
      exceeds(proposed, before, r.autoLimit) ||
      proposed > amount('MAX_TOTAL'))
  const after = priceHeld ? before : proposed
  const failed = rows.filter(
    (l) => l.status === 'FAILED' && l.supplierFailure === true,
  ).length
  const samples = failed + rows.filter((l) => l.status === 'SUCCESS').length
  const incident =
    failed >= 2 &&
    samples >= r.failSamples &&
    failed * 100 >= samples * r.failRate
  let heldUntil = r.failRate ? s.heldUntil : null
  if (r.failRate && incident && !heldUntil)
    heldUntil = new Date(+now + r.waitMinutes * minute)
  if (
    heldUntil &&
    heldUntil <= now &&
    !failed &&
    s.synced >= heldUntil &&
    s.present &&
    s.buyer &&
    s.seller &&
    s.stock !== 0
  )
    heldUntil = null
  return {
    before: String(before),
    after: String(after),
    proposed: String(proposed),
    samples,
    failed,
    data: {
      autoTotal: r.autoMargin ? after : null,
      autoCost: r.autoMargin ? s.cost : null,
      priceHeld,
      heldUntil,
    },
  }
}
type Decision = ReturnType<typeof decide>
async function save(
  tx: Tx,
  s: Sku,
  r: Settings,
  d: Decision,
  actor: string,
  reason: string,
) {
  const saved = await tx.sku.update({
    where: { id: s.id },
    data: { ...r, ...d.data, version: { increment: 1 } },
  })
  await audit(tx, actor, 'SKU_AUTOMATION', s.id, {
    ...r,
    reason,
    before: d.before,
    after: d.after,
    proposed: d.proposed,
    cost: String(s.cost),
    samples: d.samples,
    failed: d.failed,
    priceHeld: d.data.priceHeld,
    heldUntil: d.data.heldUntil?.toISOString() ?? null,
  })
  return saved
}
export async function evaluateRules(tx: Tx) {
  if (!localPayments()) return
  const skus = await tx.sku.findMany({
    where: { OR: [{ autoMargin: { gt: 0 } }, { failRate: { gt: 0 } }] },
  })
  if (!skus.length) return
  const funds = await balance(tx)
  if (!funds.valid || !funds.catalogValid) return
  const now = new Date()
  for (const s of skus) {
    const r = settings(s)
    const d = decide(
      s,
      r,
      s.failRate ? await recent(tx, s, now) : [],
      now,
      false,
    )
    const { autoTotal, autoCost, priceHeld, heldUntil } = d.data
    if (
      autoTotal === s.autoTotal &&
      autoCost === s.autoCost &&
      priceHeld === s.priceHeld &&
      heldUntil === s.heldUntil
    )
      continue
    const reason =
      heldUntil !== s.heldUntil
        ? heldUntil
          ? 'Ambang gangguan tercapai'
          : 'Supplier pulih'
        : priceHeld
          ? 'Batas perubahan terlampaui'
          : 'Penyesuaian harga'
    await save(tx, s, r, d, 'scheduler', reason)
  }
}

async function withSku<T>(
  id: string,
  version: number,
  run: (tx: Tx, s: Sku, funds: Funds, rows: Results, now: Date) => Promise<T>,
) {
  if (!localPayments()) throw new ForbiddenException()
  return db.$transaction(async (tx) => {
    await lock(tx)
    const s = await tx.sku.findUniqueOrThrow({ where: { id } })
    if (s.version !== version) conflict()
    if (
      s.routePriority !== 'manual' ||
      s.supplier !== 'digiflazz' ||
      !s.productId ||
      !['Game', 'Pulsa', 'Paket data', 'Token PLN'].includes(
        category(s.category) ?? '',
      )
    )
      throw new ConflictException('Pilih SKU prabayar yang sudah dipetakan.')
    const now = new Date()
    return run(tx, s, await balance(tx), await recent(tx, s, now), now)
  })
}

@Controller('admin/skus/:id/automation')
export class Automation {
  @Post()
  @HttpCode(200)
  preview(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() input: Rules,
  ) {
    return this.review(req.actor, id, input)
  }
  @Patch()
  apply(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() input: Apply,
  ) {
    return this.review(req.actor, id, input, input.proof)
  }
  private review(actor: string, id: string, input: Rules, proof?: string) {
    return withSku(id, input.version, async (tx, s, funds, rows, now) => {
      const r = settings(input)
      const d = decide(s, r, rows, now, true)
      const history = { count: 0, higher: 0, lower: 0, held: 0 }
      if (r.autoMargin)
        for (const l of rows) {
          const old = l.total + l.discount
          const offer = proposal(l.cost, r)
          history.count++
          if (exceeds(old, offer, r.autoLimit) || offer > amount('MAX_TOTAL'))
            history.held++
          else if (offer > old) history.higher++
          else if (offer < old) history.lower++
        }
      const failures = rows
        .filter((l) => l.status === 'FAILED')
        .map(({ invoice, ref, supplierFailure, finished }) => ({
          invoice,
          ref,
          supplierFailure,
          finished,
        }))
      const preview = {
        version: s.version,
        before: d.before,
        after: d.after,
        proposed: d.proposed,
        priceHeld: d.data.priceHeld,
        held: !!d.data.heldUntil,
        failed: d.failed,
        samples: d.samples,
        failures,
        history,
      }
      const issued = proof ? Number(proof.split('.')[0]) : +now
      const signature = createHmac('sha256', key())
        .update(JSON.stringify(['sku', actor, id, issued, r, preview]))
        .digest('hex')
      const token = issued + '.' + signature
      if (!proof) return { ...preview, proof: token, at: now }
      if (token !== proof || issued > +now || +now - issued >= 5 * minute)
        conflict()
      if ((r.autoMargin || r.failRate) && (!funds.valid || !funds.catalogValid))
        throw new ConflictException(
          'Perbarui saldo dan katalog sebelum mengaktifkan aturan.',
        )
      const saved = await save(tx, s, r, d, actor, 'Aturan ditinjau admin')
      return view(saved, funds)
    })
  }
  @Post('failure')
  @HttpCode(200)
  classify(
    @Req() req: AdminRequest,
    @Param('id') id: string,
    @Body() input: Failure,
  ) {
    return withSku(id, input.version, async (tx, s, funds, rows, now) => {
      const row = rows.find((l) => l.ref === input.ref && l.status === 'FAILED')
      if (!row) conflict()
      const where = { ref: row.ref },
        data = { supplierFailure: input.supplier }
      if (row.line) await tx.orderLine.update({ where, data })
      else await tx.delivery.update({ where, data })
      await audit(tx, req.actor, 'SKU_FAILURE', id, {
        ref: row.ref,
        previous: row.supplierFailure,
        supplier: input.supplier,
      })
      row.supplierFailure = input.supplier
      const r = settings(s)
      const d = decide(s, r, rows, now, false)
      if (!funds.valid || !funds.catalogValid) {
        await tx.sku.update({
          where: { id },
          data: { version: { increment: 1 } },
        })
        return view({ ...s, version: s.version + 1 }, funds)
      }
      return view(
        await save(tx, s, r, d, req.actor, 'Penyebab gagal ditinjau'),
        funds,
      )
    })
  }
}
