import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scrypt,
  createHash,
} from 'node:crypto'
import { promisify } from 'node:util'
import { setting } from '../../db'
export function key(name = 'MFA_KEY') {
  const hex = setting(name)
  if (!/^[a-f0-9]{64}$/i.test(hex)) throw Error('Periksa ' + name)
  return Buffer.from(hex, 'hex')
}
export function seal(secret: string, encryptionKey = key()) {
  const iv = randomBytes(12),
    cipher = createCipheriv('aes-256-gcm', encryptionKey, iv)
  return Buffer.concat([
    iv,
    cipher.update(secret),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString('base64')
}
export function open(value: string, encryptionKey = key()) {
  const data = Buffer.from(value, 'base64')
  const cipher = createDecipheriv(
    'aes-256-gcm',
    encryptionKey,
    data.subarray(0, 12),
  )
  cipher.setAuthTag(data.subarray(-16))
  return Buffer.concat([
    cipher.update(data.subarray(12, -16)),
    cipher.final(),
  ]).toString()
}
export const hash = (s: string) => createHash('sha256').update(s).digest('hex')
const derive = promisify(scrypt)
export async function passwordKey(password: string, salt: string) {
  return (await derive(password, salt, 64)) as Buffer
}
