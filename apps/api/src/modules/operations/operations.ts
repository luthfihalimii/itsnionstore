import { NoContactDetails } from './note'
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  HttpException,
  Param,
  ParseIntPipe,
  NotFoundException,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common'
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger'
import {
  Equals,
  IsInt,
  Length,
  Matches,
  Min,
  ValidateIf,
} from 'class-validator'
import { randomUUID } from 'node:crypto'
import type { Response } from 'express'
import type { Order, Delivery } from '@prisma/client'
import { db, audit } from '../../db'
import { locked, minute, protect, reveal } from '../../jobs/state'
import type { AdminRequest } from '../auth/auth'
import { deliveryDue } from '../fulfillment/delivery'
import { fixture, isVoucher, localSuppliers } from '../catalog/provider'
import { compareStatement, Statement } from './statements'
import {
  today,
  aged,
  pending,
  range,
  openRefund,
  type Filters,
} from './reports'

class Note {
  @NoContactDetails()
  @ApiProperty()
  @Length(3, 300)
  @Matches(/\S/)
  note!: string
}
class ArchiveRetry extends Note {
  @ApiProperty() @Equals(true) verified!: boolean
}
class Assignment extends Note {
  @ApiProperty() @Length(2, 80) @Matches(/\S/) assignee!: string
}
function revision({
  assignee,
  note,
  summary,
}: {
  assignee: string | null
  note: string | null
  summary?: string | null
}) {
  return protect(JSON.stringify({ assignee, note, summary: summary ?? null }))
}
class NewCase extends Assignment {
  @ApiPropertyOptional()
  @ValidateIf((_, v) => v !== undefined)
  @Matches(/^INV-[A-F0-9]{20}$/)
  invoice?: string
}
class UpdateCase extends Assignment {
  @ApiProperty() @IsInt() @Min(1) version!: number
  @ApiPropertyOptional()
  @ValidateIf((_, v) => v !== undefined)
  @Length(3, 300)
  @Matches(/\S/)
  @NoContactDetails()
  summary?: string
  @ApiPropertyOptional()
  @ValidateIf((_, v) => v !== undefined)
  @Length(3, 160)
  @Matches(/\S/)
  proof?: string
}
const fields = {
  invoice: true,
  createdAt: true,
  total: true,
  product: true,
  category: true,
  destinationMasked: true,
  paymentStatus: true,
  fulfillmentStatus: true,
} as const
const mask = (s: string | null) => (s ? '…' + s.slice(-8) : null)
const proofLabel = (s: string | null) =>
  s ? '••••' + reveal(s).slice(2).slice(-3) : null
const receiptFields = {
  id: true,
  primary: true,
  reference: true,
  gateway: true,
  channel: true,
  amount: true,
  currency: true,
  paidAt: true,
} as const
function checkTime(o: Order & { delivery: Delivery | null }) {
  if (o.paymentStatus === 'PENDING' && o.paymentStartedAt)
    return new Date(+(o.lastCheck ?? o.paymentStartedAt) + minute)
  if (
    o.delivery &&
    !o.delivery.finished &&
    o.fulfillmentStatus === 'PROCESSING'
  )
    return new Date(deliveryDue(o.delivery))
  return null
}
const tooOld = (d: Delivery | null) =>
  !!d && !d.finished && Date.now() - +d.started >= 1440 * minute
const auditOrder = [{ at: 'desc' }, { id: 'desc' }] as const
@Controller('admin')
export class Operations {
  @Get('orders') async orders(@Query() q: Filters) {
    const createdAt = range(q)
    const page = Number(q.page || 1)
    if (!Number.isInteger(page) || page < 1 || page > 100000)
      throw new BadRequestException()
    const data = await db.order.findMany({
      where: {
        createdAt,
        invoice: q.invoice ? { contains: q.invoice.toUpperCase() } : undefined,
        category: q.category || undefined,
        paymentStatus: q.payment || undefined,
        fulfillmentStatus: q.delivery || undefined,
        AND: q.filter === 'pending' ? [pending] : undefined,
        ...(q.filter === 'reserved'
          ? { reservation: { releasedAt: null } }
          : {}),
        ...(q.filter === 'cases'
          ? { cases: { some: { resolved: null } } }
          : {}),
      },
      select: {
        ...fields,
        cases: { where: { resolved: null }, select: { reason: true } },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 21,
      skip: (page - 1) * 20,
    })
    return { items: data.slice(0, 20), more: data.length > 20, page }
  }
  @Get('orders/:invoice') async detail(@Param('invoice') invoice: string) {
    const o = await db.order.findUniqueOrThrow({
      where: { invoice },
      include: {
        delivery: true,
        lines: {
          orderBy: { position: 'asc' },
          select: {
            position: true,
            product: true,
            status: true,
            finished: true,
            fee: true,
            total: true,
            discount: true,
            destinationMasked: true,
            ref: true,
            cost: true,
            actualCost: true,
            refundId: true,
          },
        },
        cases: {
          select: { id: true, reason: true, resolved: true, blocks: true },
        },
        payment: {
          select: {
            requestId: true,
            gateway: true,
            estimatedFee: true,
            policyVersion: true,
            receipts: {
              orderBy: { paidAt: 'asc' },
              select: {
                ...receiptFields,
                eventId: true,
                refund: true,
                settlements: { orderBy: { id: 'desc' } },
              },
            },
          },
        },
      },
    })
    const history = await db.audit.findMany({
      where: { target: o.id },
      orderBy: [...auditOrder],
    })
    const events = await db.providerEvent.findMany({
      where: {
        OR: [
          { orderId: o.id },
          { id: { in: o.payment?.receipts.map((r) => r.eventId) || [] } },
        ],
      },
      select: {
        provider: true,
        received: true,
        processed: true,
        duplicates: true,
      },
      orderBy: { received: 'desc' },
    })
    const job = await db.job.findUnique({
      where: { kind: (o.delivery ? 'send:' : 'pay:') + o.id },
    })
    const due = checkTime(o)
    const attempts = await db.paymentAttempt.findMany({
      where: { orderId: o.id },
      select: { createdAt: true, attempt: true },
      orderBy: [
        { createdAt: { sort: 'desc', nulls: 'last' } },
        { attempt: 'asc' },
      ],
      take: 20,
    })
    return {
      invoice,
      claimed: !!o.customerId,
      lines: o.lines.map(({ ref, ...l }) => ({
        ...l,
        status: l.finished ? l.status : o.fulfillmentStatus,
        reference: mask(ref),
      })),
      createdAt: o.createdAt,
      product: o.product,
      total: o.total,
      destinationMasked: o.destinationMasked,
      paymentStatus: o.paymentStatus,
      fulfillmentStatus: o.fulfillmentStatus,
      fee: o.fee,
      cost: o.cost,
      actualCost: o.delivery?.actualCost,
      gateway: o.payment?.gateway,
      estimatedFee: o.payment?.estimatedFee,
      policyVersion: o.payment?.policyVersion,
      paymentAttempts: attempts.map(({ createdAt, attempt }) => ({
        createdAt,
        reference: mask(attempt),
      })),
      request: mask(o.payment?.requestId ?? null),
      supplierName: o.supplier === 'nusademo' ? 'Nusa Demo' : 'DigiFlazz',
      offerCode: o.offerCode ?? o.supplierCode,
      supplier: mask(o.delivery?.ref ?? null),
      cases: o.cases,
      history,
      events,
      blocked: tooOld(o.delivery),
      next: due && job?.state === 'QUEUED' && job.due > due ? job.due : due,
      receipts:
        o.payment?.receipts.map((row) => {
          const { eventId: _, reference, refund, settlements, ...r } = row
          return {
            ...r,
            reference: mask(reference),
            refundable:
              refund?.amount ??
              (r.primary && o.lines.length
                ? o.lines
                    .filter((l) => l.status === 'FAILED')
                    .reduce((s, l) => s + l.total, 0n)
                : r.amount),
            refund: refund && { ...refund, proof: proofLabel(refund.proof) },
            settlements: settlements.map((s) => ({
              ...s,
              proof: proofLabel(s.proof),
            })),
          }
        }) || [],
    }
  }
  @Post('orders/:invoice/check')
  @HttpCode(202)
  check(
    @Param('invoice') invoice: string,
    @Body() b: Note,
    @Req() req: AdminRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    return db.$transaction(async (tx) => {
      const { id } = await tx.order.findUniqueOrThrow({ where: { invoice } })
      const o = await locked(tx, id)
      if (tooOld(o.delivery))
        throw new ConflictException(
          'Hubungi dukungan supplier. Batas cek 24 jam terlewati.',
        )
      const next = checkTime(o)
      if (
        !next ||
        o.refundStartedAt ||
        o.reservation.releasedAt ||
        (o.delivery && o.cases.some((c) => c.reason !== 'DELIVERY_PENDING'))
      )
        throw new ConflictException('Pemeriksaan tidak tersedia.')
      const kind = (o.delivery ? 'send:' : 'pay:') + id
      const job = await tx.job.findUniqueOrThrow({ where: { kind } })
      const wait = Math.ceil(
        (Math.max(
          +next,
          job.state === 'QUEUED' ? +job.due : 0,
          +(job.until ?? 0),
        ) -
          Date.now()) /
          1000,
      )
      if (wait > 0) {
        res.setHeader('Retry-After', wait)
        throw new HttpException(
          'Tunggu ' + wait + ' detik sebelum memeriksa lagi.',
          429,
        )
      }
      const changed = await tx.job.updateMany({
        where: { kind, state: { not: 'RUNNING' } },
        data: { state: 'QUEUED', manual: true, due: new Date(), attempts: 0 },
      })
      if (!changed.count) throw new ConflictException('Cek sedang berjalan.')
      await audit(tx, req.actor, 'CHECK_SCHEDULED', id, {
        noteProtected: protect(b.note),
      })
      return { scheduled: true }
    })
  }
  @Get('refunds') refunds() {
    return db.refund.findMany({
      where: openRefund,
      orderBy: { requested: 'asc' },
      select: {
        id: true,
        status: true,
        requested: true,
        amount: true,
        channel: true,
        receipt: {
          select: {
            amount: true,
            payment: { select: { order: { select: { invoice: true } } } },
          },
        },
      },
    })
  }
  @Get('audit') log(@Query() q: Filters) {
    const at = range(q)
    if (
      q.importId !== undefined &&
      (!/^[1-9]\d{0,9}$/.test(q.importId) || Number(q.importId) > 2147483647)
    )
      throw new BadRequestException('Nomor impor tidak valid.')
    return db.audit.findMany({
      where: {
        at,
        target: q.target || undefined,
        ...(q.importId
          ? { id: Number(q.importId), action: 'STATEMENT_IMPORT' }
          : {}),
      },
      orderBy: [...auditOrder],
      take: 200,
    })
  }
  @Post('audit/:id/note')
  @HttpCode(200)
  async auditNote(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AdminRequest,
    @Query('snapshot') snapshot?: string,
  ) {
    if (id < 1 || id > 2147483647) throw new BadRequestException()
    const entry = await db.audit.findUnique({ where: { id } })
    if (!entry) throw new NotFoundException()
    const changes = entry.changes as Record<string, unknown> | null
    if (snapshot !== undefined) {
      if (snapshot !== 'previous' && snapshot !== 'revision')
        throw new BadRequestException()
      if (!['CASE_OPEN', 'CASE_UPDATED', 'CASE_CLOSED', 'CASE_CORRECTED'].includes(entry.action))
        throw new NotFoundException()
      const encrypted = snapshot === 'previous'
        ? changes?.previousProtected
        : changes?.revisionProtected
      if (typeof encrypted !== 'string') throw new NotFoundException()
      const { assignee, note, summary } = JSON.parse(reveal(encrypted))
      await audit(db, req.actor, 'AUDIT_NOTE_READ', entry.target, {
        auditId: id,
        snapshot,
      })
      return { assignee, note, summary }
    }
    const encrypted =
      entry.action === 'RECOVERY_ISSUED'
        ? changes?.reasonProtected
        : ['CHECK_SCHEDULED', 'EDITION_RETRY'].includes(entry.action)
          ? changes?.noteProtected
          : undefined
    if (typeof encrypted !== 'string') throw new NotFoundException()
    const note = reveal(encrypted)
    await audit(db, req.actor, 'AUDIT_NOTE_READ', entry.target, { auditId: id })
    return { note }
  }
  @Get('cases') cases(@Query() q: Filters) {
    return this.list(q, false)
  }
  @Post('reconciliation/import')
  importStatement(@Body() b: Statement, @Req() req: AdminRequest) {
    return compareStatement(b, req)
  }
  @Post('reconciliation/archives/:run/retry')
  retryArchive(
    @Param('run') run: string,
    @Body() body: ArchiveRetry,
    @Req() req: AdminRequest,
  ) {
    return db.$transaction(async (tx) => {
      const job = await tx.job.findUnique({ where: { run } })
      if (
        !job ||
        job.state !== 'FAILED' ||
        !/^edition:(day:\d{4}-\d{2}-\d{2}|[1-9]\d*)$/.test(job.kind)
      )
        throw new ConflictException('Arsip tidak lagi dalam karantina.')
      const day = job.kind.startsWith('edition:day:')
        ? job.kind.slice(12)
        : null
      const dates = day ? [range({}, day)!.gte.toISOString()] : job.result
      if (
        !Array.isArray(dates) ||
        !dates.length ||
        dates.some(
          (d) => typeof d !== 'string' || !Number.isFinite(Date.parse(d)),
        )
      )
        throw new ConflictException('Periksa sumber tanggal arsip.')
      const next = randomUUID()
      const updated = await tx.job.updateMany({
        where: { run, state: 'FAILED' },
        data: {
          run: next,
          state: 'QUEUED',
          attempts: 0,
          lease: null,
          until: null,
          due: new Date(),
          result: dates,
        },
      })
      if (!updated.count) throw new ConflictException('Arsip sudah diantrekan.')
      await audit(tx, req.actor, 'EDITION_RETRY', run, {
        next,
        kind: job.kind,
        noteProtected: protect(body.note),
      })
      return { scheduled: true }
    })
  }
  @Get('reconciliation/queue')
  queue() {
    return db.$queryRaw`
      SELECT split_part(kind,':',1) AS task, provider,
        count(*) FILTER (WHERE (state='QUEUED' OR (state='RUNNING' AND (until IS NULL OR until<=timezone('UTC',now())))) AND due<=timezone('UTC',now()))::int AS waiting,
        count(*) FILTER (WHERE state='RUNNING' AND until>timezone('UTC',now()))::int AS running,
        count(*) FILTER (WHERE state='FAILED')::int AS failed,
        jsonb_agg(jsonb_build_object('kind',kind,'run',run) ORDER BY kind)
          FILTER (WHERE state='FAILED' AND kind LIKE 'edition:%') AS archives,
        greatest(0,extract(epoch FROM timezone('UTC',now()) - min(due) FILTER (WHERE state IN ('QUEUED','RUNNING'))))::int AS age
      FROM "Job" WHERE state IN ('QUEUED','RUNNING','FAILED')
        AND split_part(kind,':',1) IN ('pay','send','refund','event','mail','edition')
        AND (kind NOT LIKE 'edition:day:%' OR kind < ${'edition:day:' + today()})
      GROUP BY task, provider ORDER BY task, provider`
  }
  @Get('reconciliation') discrepancies(@Query() q: Filters) {
    return this.list(q, true)
  }
  private async list(q: Filters, discrepancies: boolean) {
    const period = range(q)
    const rows = await db.review.findMany({
      where: {
        id: q.id || undefined,
        reason: discrepancies
          ? { notIn: ['MANUAL', 'UNUSUAL_ACTIVITY'] }
          : q.state === 'risk'
            ? 'UNUSUAL_ACTIVITY'
            : undefined,
        opened: period,
        resolved: q.id
          ? undefined
          : q.state === 'closed'
            ? { not: null }
            : null,
        ...(q.state === 'aged' ? aged(new Date()) : {}),
      },
      include: {
        statement: {
          select: {
            local: true,
            amount: true,
            source: true,
            referenceHint: true,
            importId: true,
            rowNumber: true,
          },
        },
        order: {
          select: {
            invoice: true,
            total: true,
            fee: true,
            payment: { select: { estimatedFee: true } },
            cost: true,
            delivery: { select: { actualCost: true } },
          },
        },
        receipt: {
          select: {
            ...receiptFields,
            settlements: {
              orderBy: { id: 'desc' },
              select: { id: true, fee: true, proof: true },
            },
          },
        },
      },
      orderBy: [{ opened: 'asc' }, { id: 'asc' }],
    })
    return rows.map((row) => {
      const {
        identity,
        eventId,
        proof,
        statement,
        order: o,
        receipt: r,
        ...c
      } = row
      const s =
          r?.settlements.find(
            (item) => 'FEE_DIFFERENCE:' + item.id === identity,
          ) ?? r?.settlements[0],
        fee = c.reason === 'FEE_DIFFERENCE',
        cost = c.reason === 'SUPPLIER_COST'
      const late = c.reason === 'SETTLEMENT_LATE'
      const local = late
          ? null
          : statement
            ? statement.local
            : fee
              ? r?.primary
                ? (o?.payment?.estimatedFee ?? o?.fee)
                : 0n
              : cost
                ? o?.cost
                : o?.total,
        provider = late
          ? null
          : statement
            ? statement.amount
            : fee
              ? s?.fee
              : cost
                ? o?.delivery?.actualCost
                : r?.amount
      return {
        ...c,
        invoice: o?.invoice,
        importId: statement?.importId,
        rowNumber: statement?.rowNumber,
        proof: proofLabel(proof),
        reference: statement
          ? statement.referenceHint
          : mask(r?.reference || eventId),
        channel: statement?.source ?? r?.channel,
        currency: r?.currency,
        paidAt: r?.paidAt,
        local,
        provider,
        difference: local != null && provider != null ? provider - local : null,
        settlement: proofLabel(s?.proof ?? null),
      }
    })
  }
  @Post('cases') create(@Body() b: NewCase, @Req() req: AdminRequest) {
    return db.$transaction(async (tx) => {
      const order = b.invoice
        ? await tx.order.findUniqueOrThrow({ where: { invoice: b.invoice } })
        : null
      const { id } = await tx.review.create({
        data: {
          identity: randomUUID(),
          reason: 'MANUAL',
          orderId: order?.id,
          assignee: b.assignee,
          note: b.note,
          editor: req.email,
          blocks: false,
          opened: new Date(),
        },
      })
      await audit(tx, req.actor, 'CASE_OPEN', order?.id ?? id, {
        id,
        version: 1,
        revisionProtected: revision(b),
      })
      return { id }
    })
  }
  @Patch('cases/:id') update(
    @Param('id') id: string,
    @Body() b: UpdateCase,
    @Req() req: AdminRequest,
  ) {
    return db.$transaction(async (tx) => {
      const c = await tx.review.findUniqueOrThrow({ where: { id } })
      const risk = c.reason === 'UNUSUAL_ACTIVITY'
      if (c.version !== b.version)
        throw new ConflictException('VERSION_CONFLICT')
      if (risk && c.resolved) {
        if (b.proof !== undefined)
          throw new BadRequestException('Bukti asli tidak dapat diganti.')
      } else if (!!b.summary !== !!b.proof)
        throw new BadRequestException(
          'Ringkasan dan bukti harus diisi bersama.',
        )
      if (
        risk &&
        (b.summary || c.resolved) &&
        !['Salah deteksi', 'Aktivitas terkonfirmasi'].includes(b.summary ?? '')
      )
        throw new BadRequestException('Pilih hasil peninjauan.')
      const o = c.orderId && !risk ? await locked(tx, c.orderId) : null
      if (b.summary && c.reason === 'WAITING_NOTIFICATION')
        throw new ConflictException('Tunggu notifikasi pembayaran yang cocok.')
      if (
        b.summary &&
        c.reason === 'MISSING_RESULT' &&
        o &&
        isVoucher(o.category) &&
        !o.delivery?.serial
      )
        throw new ConflictException(
          'Tunggu kode voucher yang valid dari supplier.',
        )
      if (
        b.summary &&
        [
          'ROUTING_BLOCKED',
          'WALLET_SIMULATION_ONLY',
          'VOUCHER_SIMULATION_ONLY',
          'BILL_SIMULATION_ONLY',
        ].includes(c.reason) &&
        o
      ) {
        if (!fixture() || (c.reason === 'ROUTING_BLOCKED' && !localSuppliers()))
          throw new ConflictException(
            'Pulihkan mode simulasi sebelum menutup kasus.',
          )
        const resumed = await tx.job.updateMany({
          where: { kind: 'send:' + o.id, state: 'DONE' },
          data: {
            state: 'QUEUED',
            due: new Date(),
            manual: false,
            attempts: 0,
          },
        })
        if (!resumed.count)
          throw new ConflictException(
            'Antrean belum siap. Periksa kembali kasus.',
          )
      }
      if (
        b.summary &&
        ['DELIVERY_PENDING', 'CHECK_BLOCKED'].includes(c.reason) &&
        !o?.delivery?.finished
      )
        throw new ConflictException('Tunggu hasil akhir supplier.')
      const now = new Date()
      const result = await tx.review.updateMany({
        where: { id, version: b.version, resolved: risk ? c.resolved : null },
        data: {
          assignee: b.assignee,
          note: b.note,
          editor: req.email,
          summary: b.summary,
          proof: b.proof ? protect(b.proof) : undefined,
          resolved: b.summary ? now : undefined,
          version: { increment: 1 },
        },
      })
      if (!result.count) throw new ConflictException('VERSION_CONFLICT')
      if (o && b.summary)
        await tx.order.update({
          where: { id: o.id },
          data: { version: { increment: 1 }, updatedAt: now },
        })
      await audit(
        tx,
        req.actor,
        c.resolved
          ? 'CASE_CORRECTED'
          : b.summary
            ? 'CASE_CLOSED'
            : 'CASE_UPDATED',
        c.orderId ?? id,
        {
          id,
          version: b.version + 1,
          hasProof: !!b.proof,
          previousProtected: revision(c),
          revisionProtected: revision({
            ...b,
            summary: b.summary ?? c.summary,
          }),
        },
      )
      return { id, version: b.version + 1 }
    })
  }
}
