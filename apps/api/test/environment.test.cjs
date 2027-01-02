const { test } = require('node:test')
const assert = require('node:assert/strict')
const { randomBytes } = require('node:crypto')
const { readFileSync } = require('node:fs')
const { parseEnv } = require('node:util')
const { spawnSync } = require('node:child_process')

const local = {
  ...parseEnv(readFileSync('.env.example', 'utf8')),
  DATABASE_URL: 'postgresql://store_api@localhost/store_test',
  MFA_KEY: randomBytes(32).toString('hex'),
  DESTINATION_KEY: randomBytes(32).toString('hex'),
  PROVIDER_DATA_KEY: randomBytes(32).toString('hex'),
}
Object.assign(process.env, local)
const { validateEnvironment } = require('../dist/environment')

test('Template lokal dan staging privat valid tanpa koneksi database', () => {
  assert.equal(validateEnvironment().source, 'fixture')
  try {
    process.env.APP_ENV = 'staging'
    assert.throws(validateEnvironment, /HTTPS/)
    process.env.WEB_ORIGIN = 'https://shop.example.test'
    assert.equal(validateEnvironment().origin, process.env.WEB_ORIGIN)
  } finally {
    Object.assign(process.env, local)
  }
})

test('Konfigurasi tidak aman ditolak sebelum membuka API', () => {
  for (const [name, value, reason] of [
    ['APP_ENV', 'prod', /APP_ENV/],
    ['NODE_ENV', 'staging', /NODE_ENV/],
    ['APP_ENV', 'production', /Produksi diblokir/],
    ['NODE_ENV', 'production', /Produksi diblokir/],
    ['PORT', '65536', /PORT/],
    ['CUSTOMER_CODE_MINUTES', '61', /CUSTOMER_CODE_MINUTES/],
    ['CUSTOMER_SESSION_MINUTES', '', /CUSTOMER_SESSION_MINUTES/],
    ['UNPAID_CAP_RP', '', /UNPAID_CAP_RP/],
    ['WORKER_VISITOR_KEY', local.MFA_KEY, /Pisahkan WORKER/],
  ]) {
    try {
      process.env.TRUSTED_PROXY_IP = '127.0.0.1'
      process.env[name] = value
      assert.throws(validateEnvironment, reason)
    } finally {
      delete process.env[name]
      Object.assign(process.env, local)
    }
  }
})

test('URL database tidak valid ditolak tanpa mencetak kredensial', () => {
  const result = spawnSync(process.execPath, ['dist/main.js'], {
    env: { ...local, DATABASE_URL: 'invalid-private-token' },
    encoding: 'utf8',
  })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /DATABASE_URL/)
  assert.doesNotMatch(result.stderr, /invalid-private-token/)
})
