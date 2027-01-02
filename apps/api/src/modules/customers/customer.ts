import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpException,
  Logger,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common'
import { IsBoolean, IsEmail, IsUUID, Length, Matches } from 'class-validator'
import type { Request, Response } from 'express'
import { randomBytes } from 'node:crypto'
import { db, audit } from '../../db'
import { Storefront, cookies, limit, opts } from '../auth/auth'
import { hash, passwordKey } from '../auth/security'
import { sendCode } from './mailketing'
import {
  checkPassword,
  customerCookie,
  minutes,
  random,
  requireCustomer,
  sessionWhere,
  signIn,
} from './session'

class Address {
  @IsEmail() @Length(3, 254) email!: string
}
class EmailPreference {
  @IsUUID() accountId!: string
  @IsBoolean() enabled!: boolean
}
class CustomerLogin extends Address {
  @Length(1, 128) password!: string
}
class CustomerConfirm {
  @Matches(/^[a-f0-9]{32}$/) code!: string
  @Length(12, 128) @Matches(/\S/) password!: string
}
let registering = 0
let pendingResets = 0
let resetQueue = Promise.resolve()
async function issue(
  req: Request,
  address: string,
  purpose: 'register' | 'reset',
) {
  const email = address.toLowerCase()
  limit('customer-mail:' + req.ip, 10)
  const recipient = hash(email)
  limit('customer-email:' + recipient, 3)
  const busy = new HttpException('Tunggu satu menit sebelum mencoba lagi.', 429)
  const reset = purpose === 'reset'
  if (!reset && registering >= 2) throw busy
  if (!reset) registering++
  try {
    const recovery = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(782908)`
      const sent = new Date()
      await tx.codeRequest.deleteMany({
        where: { sent: { lte: new Date(+sent - 60000) } },
      })
      if (await tx.codeRequest.findUnique({ where: { recipient } })) throw busy
      if (
        !reset &&
        (await tx.codeRequest.count({
          where: { reset: false, charged: true },
        })) >= 20
      )
        throw busy
      await tx.codeRequest.create({
        data: { recipient, sent, reset, charged: !reset },
      })
      if (!reset) return null
      const account = await tx.customer.findUnique({
        where: { email },
        select: { id: true },
      })
      return account && { sent, id: account.id }
    })
    if (!reset) await deliverCode(email, purpose)
    else if (recovery && pendingResets < 10) {
      // Only admission and cooldown affect the public reset response.
      pendingResets++
      resetQueue = resetQueue
        .then(() => deliverReset(email, recovery.id, recovery.sent))
        .catch(() => Logger.warn('Pengiriman kode pemulihan gagal.'))
        .finally(() => {
          pendingResets--
        })
    }
    return { ok: true }
  } finally {
    if (!reset) registering--
  }
}
async function deliverReset(email: string, id: string, sent: Date) {
  // A queued email must still belong to the same account at dispatch.
  if (
    !(await db.customer.findUnique({
      where: { id, email },
      select: { id: true },
    }))
  )
    return
  const charged = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(782908)`
    const cutoff = new Date(Date.now() - 60000)
    if (
      sent <= cutoff ||
      (await tx.codeRequest.count({
        where: { reset: true, charged: true, sent: { gt: cutoff } },
      })) >= 10
    )
      return false
    // A delayed send must not extend the publicly visible address cooldown.
    await tx.codeRequest.create({
      data: {
        recipient: 'reset:' + random(),
        sent: new Date(),
        reset: true,
        charged: true,
      },
    })
    return true
  })
  if (charged) await deliverCode(email, 'reset')
}
async function deliverCode(email: string, purpose: 'register' | 'reset') {
  const ttl = minutes('CUSTOMER_CODE_MINUTES')
  const code = randomBytes(16).toString('hex')
  const data = {
    hash: hash(code),
    expires: new Date(Date.now() + ttl * 60000),
  }
  await db.customerCode.deleteMany({
    where: { expires: { lte: new Date() } },
  })
  await sendCode(email, purpose, code, ttl)
  await db.customerCode.upsert({
    where: { email_purpose: { email, purpose } },
    create: { email, purpose, ...data },
    update: data,
  })
}
async function confirm(
  req: Request,
  b: CustomerConfirm,
  purpose: 'register' | 'reset',
) {
  limit('customer-code:' + req.ip, 15)
  const where = { hash: hash(b.code), purpose, expires: { gt: new Date() } }
  const invalid = new BadRequestException(
    'Kode tidak berlaku. Periksa kode dan jenis permintaan.',
  )
  const record = await db.customerCode.findFirst({ where })
  if (!record) throw invalid
  const salt = random()
  const password =
    salt + ':' + (await passwordKey(b.password, salt)).toString('hex')
  const email = record.email
  return db.$transaction(async (tx) => {
    if (
      !(
        await tx.customerCode.deleteMany({
          where: { ...where, expires: { gt: new Date() } },
        })
      ).count
    )
      throw invalid
    const current = await tx.customer.findUnique({ where: { email } })
    if (purpose === 'register') {
      if (current)
        throw new BadRequestException('Email sudah terdaftar. Silakan masuk.')
      const customer = await tx.customer.create({ data: { email, password } })
      await audit(tx, customer.id, 'CUSTOMER_REGISTERED', customer.id)
    } else {
      if (!current) throw invalid
      await tx.customer.update({ where: { email }, data: { password } })
      await tx.customerSession.deleteMany({ where: { customerId: current.id } })
      await audit(tx, current.id, 'CUSTOMER_PASSWORD_RESET', current.id)
    }
    await tx.customerCode.deleteMany({ where: { email } })
    return { ok: true }
  })
}
@Storefront()
@Controller('customer')
export class Customers {
  @Get() async profile(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const session = await db.customerSession.findFirst({
      where: sessionWhere(req),
      select: {
        customer: {
          select: {
            id: true,
            email: true,
            password: true,
            googleSub: true,
            emailSubscription: true,
            emailFailed: true,
            favorites: {
              select: { product: { select: { slug: true } } },
              orderBy: { createdAt: 'desc' },
            },
          },
        },
      },
    })
    const c = session?.customer
    if (!c && cookies(req)[customerCookie])
      res.clearCookie(customerCookie, opts)
    return {
      googleEnabled: !!(
        process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
      ),
      id: c?.id,
      email: c?.email,
      hasPassword: !!c?.password,
      linked: !!c?.googleSub,
      emailUpdates: !!c?.emailSubscription,
      emailFailed: !!c?.emailFailed,
      favorites: c?.favorites.map((f) => f.product.slug) ?? [],
    }
  }
  @Post('email-updates') async emailUpdates(
    @Req() req: Request,
    @Body() b: EmailPreference,
  ) {
    const id = await requireCustomer(req, db, b.accountId)
    await db.customer.updateMany({
      where: { id, ...(b.enabled ? { emailSubscription: null } : {}) },
      data: {
        emailSubscription: b.enabled ? random() : null,
        emailFailed: false,
      },
    })
    return { ok: true }
  }
  @Post('register') register(@Req() req: Request, @Body() b: Address) {
    return issue(req, b.email, 'register')
  }
  @Post('verify') verify(@Req() req: Request, @Body() b: CustomerConfirm) {
    return confirm(req, b, 'register')
  }
  @Post('forgot') forgot(@Req() req: Request, @Body() b: Address) {
    return issue(req, b.email, 'reset')
  }
  @Post('reset') reset(@Req() req: Request, @Body() b: CustomerConfirm) {
    return confirm(req, b, 'reset')
  }
  @Post('login') async login(
    @Req() req: Request,
    @Body() b: CustomerLogin,
    @Res({ passthrough: true }) res: Response,
  ) {
    const email = b.email.toLowerCase()
    limit('customer-login:' + req.ip, 20)
    limit('customer-password:' + hash(email))
    const customer = await db.customer.findUnique({ where: { email } })
    await checkPassword(b.password, customer?.password)
    if (!customer?.password) throw new UnauthorizedException()
    return signIn(req, res, customer.id, { password: customer.password })
  }
  @Post('logout') async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await db.customerSession.deleteMany({
      where: { hash: sessionWhere(req).hash },
    })
    res.clearCookie(customerCookie, opts)
    return { ok: true }
  }
}
