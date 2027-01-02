import {
  SetMetadata,
  Body,
  Controller,
  Get,
  Post,
  Req,
  Res,
  UnauthorizedException,
  ForbiddenException,
  HttpException,
  CanActivate,
  ExecutionContext,
  Injectable,
} from '@nestjs/common'
import { ApiProperty } from '@nestjs/swagger'
import { IsEmail, Length, Matches } from 'class-validator'
import type { Request, Response } from 'express'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { parse } from 'cookie'
import { verifySync } from 'otplib'
import { db, audit, setting, amount } from '../../db'
import { passwordKey, open, hash } from './security'
import { verifyTurnstile } from './turnstile'

export const Storefront = () => SetMetadata('storefront', true)
class Login {
  @ApiProperty() @Length(1, 2048) turnstileToken!: string
  @ApiProperty() @IsEmail() @Length(3, 254) email!: string
  @ApiProperty() @Length(1, 128) password!: string
}
class Code {
  @ApiProperty() @Matches(/^\d{6}$/) code!: string
}
const random = () => randomBytes(32).toString('hex')
export const opts = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax' as const,
  path: '/',
}
export const cookies = (r: Request) => parse(r.headers.cookie || '')
export function issueCsrf(req: Request, res: Response) {
  const token = cookies(req)['__Host-csrf'] || random()
  res.cookie('__Host-csrf', token, opts)
  return { token }
}
const sessionHash = (r: Request) => hash(cookies(r)['__Host-admin'] || '')
const attempts = new Map<string, number[]>()
export function limit(id: string, max = 8) {
  const now = Date.now()
  const recent = (attempts.get(id) || []).filter((t) => now - t < 60000)
  if (recent.length >= max)
    throw new HttpException('Tunggu satu menit sebelum mencoba lagi.', 429)
  // Maintain last-use order so cleanup never scans active buckets.
  attempts.delete(id)
  attempts.set(id, [...recent, now])
  if (attempts.size > 1000) {
    let removed = 0
    for (const [k, v] of attempts) {
      if (v.at(-1)! > now - 60000) break
      attempts.delete(k)
      if (++removed === 32) break
    }
  }
}
export type AdminRequest = Request & { actor: string; email: string }
@Injectable()
export class Guard implements CanActivate {
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<AdminRequest>()
    if (Reflect.getMetadata('providerWebhook', ctx.getClass())) return true
    if (req.method !== 'GET') {
      const token = cookies(req)['__Host-csrf']
      if (
        req.headers.origin !== setting('WEB_ORIGIN') ||
        !token ||
        token !== req.headers['x-csrf-token']
      )
        throw new ForbiddenException()
    }
    if (Reflect.getMetadata('storefront', ctx.getClass())) return true
    if (
      ctx.getClass() === Auth &&
      ['csrf', 'login', 'mfa', 'logout'].includes(ctx.getHandler().name)
    )
      return true
    const session = await db.session.findUnique({
      where: { hash: sessionHash(req) },
      include: { admin: true },
    })
    if (
      !session?.verified ||
      session.expires <= new Date() ||
      session.admin.role !== 'ADMIN'
    )
      throw new UnauthorizedException()
    req.actor = session.adminId
    req.email = session.admin.email
    return true
  }
}
function issue(res: Response, verified: boolean) {
  const raw = random(),
    maxAge =
      Number(amount(verified ? 'SESSION_MINUTES' : 'CHALLENGE_MINUTES')) * 60000
  res.cookie('__Host-admin', raw, { ...opts, maxAge })
  return { hash: hash(raw), expires: new Date(Date.now() + maxAge), verified }
}
@Controller('admin')
export class Auth {
  @Get('auth/csrf') csrf(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return issueCsrf(req, res)
  }
  @Post('auth/login') async login(
    @Body() b: Login,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const email = b.email.toLowerCase()
    limit('ip:' + req.ip)
    limit('mail:' + hash(email))
    await verifyTurnstile(b.turnstileToken)
    const admin = await db.admin.findUnique({ where: { email } })
    const [salt, expected] = admin?.password.split(':') || [random(), '']
    const actual = await passwordKey(b.password, salt)
    if (!admin || !timingSafeEqual(actual, Buffer.from(expected, 'hex')))
      throw new UnauthorizedException()
    const data = issue(res, false)
    await db.$transaction([
      db.session.deleteMany({
        where: {
          OR: [{ expires: { lte: new Date() } }, { hash: sessionHash(req) }],
        },
      }),
      db.session.create({ data: { ...data, adminId: admin.id } }),
      audit(db, admin.id, 'LOGIN_CHALLENGE', admin.id),
    ])
    return { mfa: true }
  }
  @Post('auth/mfa') async mfa(
    @Body() b: Code,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const digest = sessionHash(req)
    limit('mfa:' + digest)
    const challenge = await db.session.findUnique({
      where: { hash: digest },
      include: { admin: true },
    })
    if (!challenge || challenge.verified || challenge.expires <= new Date())
      throw new UnauthorizedException()
    const result = verifySync({
      secret: open(challenge.admin.secret),
      token: b.code,
    })
    if (!result.valid || !('timeStep' in result))
      throw new UnauthorizedException()
    const adminId = challenge.adminId
    const data = issue(res, true)
    await db.$transaction(async (tx) => {
      const used = await tx.session.deleteMany({
        where: { hash: digest, verified: false, expires: { gt: new Date() } },
      })
      const changed = await tx.admin.updateMany({
        where: {
          id: adminId,
          lastStep: { lt: result.timeStep },
          role: 'ADMIN',
        },
        data: { lastStep: result.timeStep },
      })
      if (!used.count || !changed.count) throw new UnauthorizedException()
      await tx.session.create({ data: { ...data, adminId } })
      await audit(tx, adminId, 'LOGIN', adminId)
    })
    return { expires: data.expires }
  }
  @Get('me') me(@Req() req: AdminRequest) {
    return { email: req.email }
  }
  @Post('auth/logout') async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const digest = sessionHash(req)
    await db.$transaction(async (tx) => {
      const session = await tx.session.findUnique({ where: { hash: digest } })
      if (session) {
        await tx.session.deleteMany({ where: { hash: digest } })
        await audit(tx, session.adminId, 'LOGOUT', session.adminId)
      }
    })
    res.clearCookie('__Host-admin', opts)
    return { ok: true }
  }
}
