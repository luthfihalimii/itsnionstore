import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Post,
  Req,
  Res,
  ServiceUnavailableException,
} from '@nestjs/common'
import { isEmail, IsUUID, Length, Matches, ValidateIf } from 'class-validator'
import type { Request, Response } from 'express'
import { createHash } from 'node:crypto'
import { db, setting } from '../../db'
import { cookies, limit, opts, Storefront } from '../auth/auth'
import { hash } from '../auth/security'
import {
  checkPassword,
  random,
  requireCustomer,
  sessionWhere,
  signIn,
} from './session'

class GoogleStart {
  @ValidateIf((b, v) => !!b.password || v !== undefined)
  @IsUUID()
  accountId?: string
  @ValidateIf((_, v) => v !== undefined) @Length(1, 128) password?: string
}
class GoogleResult {
  @Matches(/^[a-f0-9]{64}$/) state!: string
  @Length(0, 2048) code!: string
}
const cookie = '__Host-google'
const redirect = () => setting('WEB_ORIGIN') + '/akun/google'
async function identity(code: string, verifier: string) {
  try {
    const token = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      body: new URLSearchParams({
        code,
        code_verifier: verifier,
        client_id: setting('GOOGLE_CLIENT_ID'),
        client_secret: setting('GOOGLE_CLIENT_SECRET'),
        redirect_uri: redirect(),
        grant_type: 'authorization_code',
      }),
    })
    const access = (await token.json()).access_token
    if (!token.ok || typeof access !== 'string' || !access) throw Error()
    const user = await fetch(
      'https://openidconnect.googleapis.com/v1/userinfo',
      {
        headers: { Authorization: 'Bearer ' + access },
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      },
    )
    const { sub, email, email_verified } = await user.json()
    if (
      !user.ok ||
      typeof sub !== 'string' ||
      !sub ||
      sub.length > 255 ||
      email_verified !== true ||
      typeof email !== 'string' ||
      !isEmail(email)
    )
      throw Error()
    return { googleSub: sub, email: email.toLowerCase() as string }
  } catch {
    throw new ServiceUnavailableException(
      'Google belum bisa memverifikasi akun. Coba masuk dengan email.',
    )
  }
}
async function recheck(req: Request, password: string, accountId?: string) {
  const id = await requireCustomer(req, db, accountId)
  const c = await db.customer.findUniqueOrThrow({ where: { id } })
  if (!c.password)
    throw new ConflictException('Buat kata sandi sebelum melepas Google.')
  await checkPassword(password, c.password)
  return c
}
@Storefront()
@Controller('customer/google')
export class Google {
  @Post('start') async start(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() b: GoogleStart,
  ) {
    limit('google:' + req.ip, 20)
    if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET)
      throw new ServiceUnavailableException('Google belum tersedia.')
    const session = await db.customerSession.findFirst({
      where: sessionWhere(req),
    })
    if (session && !b.password)
      throw new BadRequestException(
        'Konfirmasi kata sandi untuk menautkan Google.',
      )
    if (b.password) {
      const c = await recheck(req, b.password, b.accountId)
      if (c.googleSub) throw new ConflictException('Google sudah ditautkan.')
    }
    const verifier = random(),
      state = random(),
      maxAge = 600000
    const binding = b.password ? sessionWhere(req).hash : 'login'
    res.cookie(cookie, verifier, { ...opts, maxAge })
    const email = hash(verifier)
    await db.customerCode.create({
      data: {
        email,
        purpose: 'google:' + binding,
        hash: hash(state + verifier),
        expires: new Date(Date.now() + maxAge),
      },
    })
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
    url.search = new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID,
      redirect_uri: redirect(),
      response_type: 'code',
      scope: 'openid email',
      prompt: 'select_account',
      state,
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    }).toString()
    return { url: url.href }
  }
  @Post('finish') async finish(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() b: GoogleResult,
  ) {
    limit('google-finish:' + req.ip, 20)
    const verifier = cookies(req)[cookie]
    res.clearCookie(cookie, opts)
    const invalid = new BadRequestException(
      'Masuk dengan Google dibatalkan atau kedaluwarsa.',
    )
    if (!verifier) throw invalid
    const challenge = await db.customerCode
      .delete({
        where: { hash: hash(b.state + verifier), expires: { gt: new Date() } },
      })
      .catch((e) => {
        if (e.code === 'P2025') throw invalid
        throw e
      })
    if (!b.code) throw invalid
    const linking = challenge.purpose === 'google:' + sessionWhere(req).hash
    if (!linking && challenge.purpose !== 'google:login') throw invalid
    const { email, googleSub } = await identity(b.code, verifier)
    if (linking) {
      const id = await requireCustomer(req)
      await db.customer.update({
        where: {
          id,
          AND: { googleSub: null },
          sessions: { some: sessionWhere(req) },
        },
        data: { googleSub },
      })
      return { ok: true }
    }
    let customer = await db.customer.findUnique({ where: { googleSub } })
    if (!customer) {
      if (
        (await db.customer.findUnique({ where: { email } })) ||
        !email.endsWith('@gmail.com')
      )
        throw new ConflictException(
          'Masuk atau daftar dengan email terlebih dahulu, lalu tautkan Google dari akun.',
        )
      customer = await db.customer.create({ data: { email, googleSub } })
    }
    return signIn(req, res, customer.id, { googleSub })
  }
  @Post('unlink') async unlink(@Req() req: Request, @Body() b: GoogleStart) {
    limit('google:' + req.ip, 20)
    if (!b.password) throw new BadRequestException()
    const c = await recheck(req, b.password, b.accountId)
    await db.customer.update({
      where: {
        id: c.id,
        password: c.password,
        AND: { googleSub: { not: null } },
      },
      data: { googleSub: null },
    })
    return { ok: true }
  }
}
