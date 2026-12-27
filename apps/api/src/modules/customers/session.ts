import {
  ConflictException,
  UnauthorizedException,
  ServiceUnavailableException,
} from '@nestjs/common'
import type { Request, Response } from 'express'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { db, type Tx } from '../../db'
import { cookies, opts } from '../auth/auth'
import { hash, passwordKey } from '../auth/security'

export const customerCookie = '__Host-customer'
export const random = () => randomBytes(32).toString('hex')
export const sessionWhere = (req: Request) => ({
  hash: hash(cookies(req)[customerCookie] || ''),
  expires: { gt: new Date() },
})
export async function requireCustomer(
  req: Request,
  tx: Tx = db,
  accountId?: string,
) {
  const session = await tx.customerSession.findFirst({
    where: sessionWhere(req),
  })
  if (!session) throw new UnauthorizedException()
  if (accountId !== undefined && session.customerId !== accountId)
    throw new ConflictException('Akun berubah. Muat ulang halaman.')
  return session.customerId
}
export function minutes(name: string) {
  const value = Number(process.env[name])
  if (
    !Number.isInteger(value) ||
    value < 1 ||
    value > (name === 'CUSTOMER_CODE_MINUTES' ? 60 : 525600)
  )
    throw new ServiceUnavailableException('Layanan akun belum tersedia.')
  return value
}
export async function checkPassword(password: string, stored?: string | null) {
  const [salt, expected] = (
    stored || random() + ':' + random() + random()
  ).split(':')
  const actual = await passwordKey(password, salt)
  if (!timingSafeEqual(actual, Buffer.from(expected, 'hex')) || !stored)
    throw new UnauthorizedException()
}
export async function signIn(
  req: Request,
  res: Response,
  id: string,
  credentials: { password: string } | { googleSub: string },
) {
  const raw = random(),
    maxAge = minutes('CUSTOMER_SESSION_MINUTES') * 60000
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Customer" WHERE id=${id} FOR UPDATE`
    if (!(await tx.customer.findFirst({ where: { id, ...credentials } })))
      throw new UnauthorizedException()
    await tx.customerSession.deleteMany({
      where: {
        OR: [
          { hash: sessionWhere(req).hash },
          { expires: { lte: new Date() } },
        ],
      },
    })
    await tx.customerSession.create({
      data: {
        customerId: id,
        hash: hash(raw),
        expires: new Date(Date.now() + maxAge),
      },
    })
  })
  res.cookie(customerCookie, raw, { ...opts, maxAge })
  return { ok: true }
}
