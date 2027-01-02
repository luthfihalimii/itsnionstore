import { liveProviders } from '../../provider-mode'
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Req,
} from '@nestjs/common'
import { IsBoolean, IsInt, Min, Max } from 'class-validator'
import type { GatewayPolicy } from '@prisma/client'
import { amount, audit, db, type Tx } from '../../db'
import type { AdminRequest } from '../auth/auth'
import { conflict } from '../catalog/rules'
import { localPayments } from '../catalog/provider'

class Policy {
  @IsInt() @Min(1) @Max(2147483646) version!: number
  @IsBoolean() dokuEnabled!: boolean
  @IsInt() @Min(0) @Max(2147483647) dokuFixed!: number
  @IsInt() @Min(0) @Max(10000) dokuBps!: number
  @IsBoolean() mayarEnabled!: boolean
  @IsInt() @Min(0) @Max(2147483647) mayarFixed!: number
  @IsInt() @Min(0) @Max(10000) mayarBps!: number
}
class Simulation extends Policy {
  @IsInt() @Min(1) @Max(Number.MAX_SAFE_INTEGER) total!: number
}
export const mayarAvailable = () =>
  localPayments() || process.env.MAYAR_ENABLED === 'true'
export function quote(
  p: Omit<GatewayPolicy, 'id'>,
  total: bigint,
  budget: bigint,
) {
  const fee = (fixed: bigint, bps: number) =>
    fixed + (total * BigInt(bps) + 9999n) / 10000n
  const dokuFee = fee(BigInt(p.dokuFixed ?? amount('CHANNEL_FEE')), p.dokuBps)
  const mayarFee = fee(BigInt(p.mayarFixed), p.mayarBps)
  const doku = p.dokuEnabled && dokuFee <= budget
  const mayar = p.mayarEnabled && mayarAvailable() && mayarFee <= budget
  const gateway =
    mayar && (!doku || mayarFee < dokuFee) ? 'mayar' : doku ? 'doku' : null
  return { gateway, dokuFee, mayarFee, budget, policyVersion: p.version }
}
export const policy = (tx: Tx) =>
  tx.gatewayPolicy.findUniqueOrThrow({ where: { id: 1 } })

@Controller('admin/gateways')
export class Gateways {
  @Get() async read() {
    const { id: _, ...p } = await policy(db)
    const [stats] = await db.$queryRaw<
      { paid: bigint; mayar: bigint; difference: bigint }[]
    >`
      SELECT COUNT(*) AS paid, COUNT(*) FILTER (WHERE p.gateway='mayar') AS mayar,
             COALESCE(SUM(p."dokuFee"-p."estimatedFee"),0)::bigint AS difference
      FROM "Payment" p JOIN "Order" o ON o.id=p."orderId"
      WHERE o."paymentStatus"='PAID' AND p."estimatedFee" IS NOT NULL`
    return {
      policy: { ...p, dokuFixed: p.dokuFixed ?? Number(amount('CHANNEL_FEE')) },
      stats,
      available: mayarAvailable(),
      local: localPayments(),
      live: liveProviders(),
    }
  }
  @Post('simulate') simulate(@Body() body: Simulation) {
    return quote(body, BigInt(body.total), amount('CHANNEL_FEE'))
  }
  @Post() async save(@Body() body: Policy, @Req() req: AdminRequest) {
    if (body.mayarEnabled && !mayarAvailable())
      throw new BadRequestException('Mayar belum dikonfigurasi.')
    const { version, ...fields } = body
    return db.$transaction(async (tx) => {
      const result = await tx.gatewayPolicy.updateMany({
        where: { id: 1, version },
        data: { ...fields, version: { increment: 1 } },
      })
      if (!result.count) conflict()
      await audit(tx, req.actor, 'GATEWAY_POLICY', '1', { ...body })
      return { version: version + 1 }
    })
  }
}
