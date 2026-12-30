import { projectPilot, seedOffers } from './offers'
import { Injectable } from '@nestjs/common'
import { Interval } from '@nestjs/schedule'
import { randomUUID } from 'node:crypto'
import { db, audit, type Tx } from '../../db'
import { lock } from './rules'
import { adapterFor } from '../fulfillment/adapters'
import { read, row, localPayments, localSuppliers } from './provider'
import { evaluateRules } from './automation'

async function publish(tx: Tx, rows: ReturnType<typeof row>[], at: Date) {
  const pilot = await projectPilot(tx, rows)
  const [counts] = await tx.$queryRaw<{ added: number; changed: number }[]>`
 WITH updated AS (
 INSERT INTO "Sku" (id,code,name,brand,category,cost,buyer,seller,stock,start,"end",synced)
 SELECT gen_random_uuid()::text,code,name,brand,category,cost,buyer,seller,stock,start,"end",${at}
 FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
 AS r(code text,name text,brand text,category text,cost bigint,buyer boolean,seller boolean,stock int,start text,"end" text)
 ON CONFLICT(code) DO UPDATE SET
 spec=CASE WHEN ("Sku".name,"Sku".brand,"Sku".category) IS DISTINCT FROM (excluded.name,excluded.brand,excluded.category) THEN NULL ELSE "Sku".spec END,
 active=CASE WHEN "Sku".category<>excluded.category THEN false ELSE "Sku".active END,
 name=excluded.name,brand=excluded.brand,category=excluded.category,
 cost=excluded.cost,buyer=excluded.buyer,seller=excluded.seller,stock=excluded.stock,start=excluded.start,
 "end"=excluded."end",synced=excluded.synced,present=true,version="Sku".version+1
 WHERE ("Sku".name,"Sku".brand,"Sku".category,"Sku".cost,"Sku".buyer,"Sku".seller,"Sku".stock,"Sku".start,"Sku"."end","Sku".present)
 IS DISTINCT FROM (excluded.name,excluded.brand,excluded.category,excluded.cost,excluded.buyer,excluded.seller,excluded.stock,excluded.start,excluded."end",true)
 RETURNING version)
 SELECT count(*) FILTER (WHERE version=1)::int AS added,count(*) FILTER (WHERE version>1)::int AS changed FROM updated`
  if (pilot) await seedOffers(tx, at)
  const missing =
    await tx.$executeRaw`UPDATE "Sku" SET present=false,version=version+1 WHERE present AND code NOT IN (SELECT jsonb_array_elements_text(${JSON.stringify(rows.map((r) => r.code))}::jsonb))`
  await tx.sku.updateMany({ where: { present: true }, data: { synced: at } })
  await tx.account.update({ where: { id: 1 }, data: { catalogAt: at } })
  return { ...counts, missing, problems: missing }
}
export async function enqueue(actor: string) {
  return db.$transaction(async (tx) => {
    await lock(tx)
    const current = await tx.job.findUnique({ where: { kind: 'catalog' } })
    if (current && ['QUEUED', 'RUNNING'].includes(current.state)) return current
    const job = await tx.job.upsert({
      where: { kind: 'catalog' },
      create: { kind: 'catalog', due: new Date() },
      update: { run: randomUUID(), state: 'QUEUED', due: new Date() },
    })
    await audit(tx, actor, 'SYNC', job.run)
    return job
  })
}
@Injectable()
export class Scheduler {
  @Interval(60000) async automation() {
    if (!localPayments()) return
    await db.$transaction(async (tx) => {
      await lock(tx)
      await evaluateRules(tx)
    })
  }
  @Interval(3000) async tick() {
    for (const kind of ['balance', 'catalog']) await this.work(kind)
    if (localSuppliers()) await this.work('balance:nusademo')
    await db.session.deleteMany({ where: { expires: { lt: new Date() } } })
  }
  async work(kind: string) {
    const supplier = kind === 'balance:nusademo' ? 'nusademo' : 'digiflazz'
    const adapter = adapterFor(supplier)
    if (!adapter) return
    const lease = randomUUID()
    const job = await db.$transaction(async (tx) => {
      await tx.job.createMany({
        data: [{ kind, due: new Date() }],
        skipDuplicates: true,
      })
      const ready =
        (await tx.$queryRaw`SELECT kind FROM "Job" WHERE kind=${kind} AND due<=timezone('UTC',statement_timestamp()) AND (until IS NULL OR until<timezone('UTC',statement_timestamp())) FOR UPDATE SKIP LOCKED`) as unknown[]
      if (!ready.length) return
      const current = await tx.job.findUniqueOrThrow({ where: { kind } })
      return tx.job.update({
        where: { kind },
        data: {
          state: 'RUNNING',
          run: ['QUEUED', 'RUNNING'].includes(current.state)
            ? current.run
            : randomUUID(),
          lease,
          until: new Date(Date.now() + 90000),
        },
      })
    })
    if (!job) return
    const at = new Date()
    const done = {
      lease: null,
      until: null,
      due: new Date(+at + (kind === 'catalog' ? 15 : 5) * 60000),
    }
    async function finish(
      ok: boolean,
      apply?: (tx: Tx) => Promise<Record<string, number>>,
    ) {
      await db.$transaction(
        async (tx) => {
          await lock(tx)
          const claim = await tx.job.updateMany({
            where: { kind, lease, until: { gt: new Date() } },
            data: { ...done, state: ok ? 'DONE' : 'FAILED' },
          })
          if (!claim.count) return
          const result = apply
            ? await apply(tx)
            : { added: 0, changed: 0, missing: 0, problems: 1 }
          if (ok) await evaluateRules(tx)
          if (!ok && kind !== 'catalog')
            await tx.account.update({
              where: { supplier },
              data: { verified: false },
            })
          await tx.job.update({ where: { kind }, data: { result } })
          await audit(
            tx,
            'scheduler',
            kind + (ok ? '_OK' : '_FAILED'),
            job!.run,
            result,
          )
        },
        { timeout: 30000 },
      )
    }
    try {
      if (kind === 'catalog') {
        const data = await read(kind)
        if (!Array.isArray(data) || !data.length) throw Error('Katalog kosong')
        const rows = data.map(row)
        if (new Set(rows.map((r) => r.code)).size !== rows.length)
          throw Error('SKU duplikat')
        await finish(true, (tx) => publish(tx, rows, at))
      } else {
        const deposit = await adapter.balance()
        await finish(true, async (tx) => {
          const settled = await tx.delivery.updateManyAndReturn({
            where: {
              order: { supplier },
              debitPending: true,
              finished: { lt: at },
            },
            data: { debitPending: false },
            select: { actualCost: true },
          })
          const components = await tx.orderLine.updateManyAndReturn({
            where: {
              order: { supplier },
              debitPending: true,
              finished: { lt: at },
            },
            data: { debitPending: false },
            select: { actualCost: true },
          })
          const debit = [...settled, ...components].reduce(
            (sum, r) => sum + (r.actualCost ?? 0n),
            0n,
          )
          const account = await tx.account.findUniqueOrThrow({
            where: { supplier },
          })
          const value =
            'snapshot' in deposit
              ? deposit.snapshot
              : (account.balance ?? deposit.opening) - debit
          await tx.account.update({
            where: { supplier },
            data: {
              balance: value,
              verified: true,
              observed: at,
              debit: { decrement: debit },
            },
          })
          return { updated: 1 }
        })
      }
    } catch {
      await finish(false)
    }
  }
}
