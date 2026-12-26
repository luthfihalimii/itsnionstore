import { randomBytes } from 'node:crypto'
import { generateSecret } from 'otplib'
import { isEmail } from 'class-validator'
import { db, audit } from './db'
import { passwordKey, seal } from './modules/auth/security'
async function create() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase(),
    password = process.env.ADMIN_PASSWORD
  if (
    !email ||
    !isEmail(email) ||
    !password ||
    password.length < 14 ||
    password.length > 128
  )
    throw Error('Periksa ADMIN_EMAIL dan ADMIN_PASSWORD (14–128 karakter)')
  const salt = randomBytes(16).toString('hex'),
    secret = generateSecret()
  const encoded =
    salt + ':' + (await passwordKey(password, salt)).toString('hex')
  await db.$transaction(async (tx) => {
    const admin = await tx.admin.create({
      data: { email, password: encoded, secret: seal(secret) },
    })
    await audit(tx, 'cli', 'CREATE_ADMIN', admin.id)
  })
  console.log('Masukkan sekali ke aplikasi autentikator (TOTP):', secret)
}
create()
  .catch(() => {
    console.error(
      'Gagal membuat admin. Periksa konfigurasi, email unik dan panjang sandi.',
    )
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())
