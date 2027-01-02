import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient, Prisma } from '@prisma/client'

const connectionString = setting('DATABASE_URL')
if (
  !URL.canParse(connectionString) ||
  !/^postgres(?:ql)?:\/\//.test(connectionString)
)
  throw Error('DATABASE_URL harus berupa URL PostgreSQL')
const schema = new URL(connectionString).searchParams.get('schema') || 'public'
const adapter = new PrismaPg(
  {
    connectionString,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 300000,
    // Raw queries must use the same schema as Prisma model queries.
    async onConnect(client) {
      await client.query(
        "SELECT set_config('search_path', quote_ident($1), false)",
        [schema],
      )
    },
  },
  { schema },
)
export const db = new PrismaClient({ adapter })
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
