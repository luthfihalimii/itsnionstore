import { PrismaClient, Prisma } from '@prisma/client'
export const db = new PrismaClient()
export type Tx = Prisma.TransactionClient
export function audit(
  tx: Tx,
  actor: string,
  action: string,
  target: string,
  changes: Prisma.InputJsonValue = {},
) {
  return tx.audit.create({
    data: { actor, action, target, changes, at: new Date() },
  })
}
export function setting(key: string) {
  const value = process.env[key]
  if (!value) throw Error('Konfigurasi wajib ' + key)
  return value
}
export function amount(key: string) {
  const value = setting(key)
  if (!/^\d{1,16}$/.test(value)) throw Error(key)
  return BigInt(value)
}
