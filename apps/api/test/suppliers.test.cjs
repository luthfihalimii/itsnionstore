const assert = require('node:assert/strict')
require('node:test').test(
  'F85 gangguan, bukti pulih dan penutupan manual',
  () => {
    const { health } = require('../dist/modules/operations/suppliers')
    const funds = { enabled: true, valid: true, catalogValid: true }
    const failed = { recent: [false, false, false, true, true], oldestMs: 0 }
    const ok = { recent: Array(5).fill(true), oldestMs: 0 }
    assert.equal(health(funds, failed), 'Terganggu')
    assert.equal(
      health(funds, { ...failed, recent: [false, false, false] }),
      'Terganggu',
    )
    assert.equal(
      health(funds, { ...failed, recent: [false, false] }),
      'Data belum cukup',
    )
    assert.equal(health(funds, ok), 'Normal')
    assert.equal(health(funds, ok, true), 'Perlu verifikasi')
    assert.equal(health(funds, undefined, true), 'Perlu verifikasi')
    assert.equal(health(funds, { ...ok, recent: [true] }), 'Data belum cukup')
    assert.equal(
      health({ ...funds, enabled: false }, ok),
      'Dihentikan sementara',
    )
    assert.equal(health({ ...funds, valid: false }, ok), 'Perlu verifikasi')
  },
)

require('node:test').test(
  'F83 prioritas layanan, modal dan penolakan deterministik',
  () => {
    const { rankOffers } = require('../dist/modules/operations/suppliers')
    const a = {
      provider: 'digiflazz',
      cost: 33000n,
      status: 'Normal',
      reasons: [],
    }
    const b = {
      provider: 'nusademo',
      cost: 32000n,
      status: 'Normal',
      reasons: [],
    }
    assert.equal(rankOffers([a, b], 'cost')[0], b)
    assert.equal(rankOffers([b, a], 'digiflazz')[0], a)
    assert.equal(
      rankOffers([a, { ...b, status: 'Data belum cukup' }], 'nusademo')[0],
      a,
    )
    for (const reason of ['Terganggu', 'Saldo kurang', 'Harga usang']) {
      assert.deepEqual(
        rankOffers([{ ...b, reasons: [reason] }, a], 'nusademo'),
        [a],
      )
    }
    assert.deepEqual(rankOffers([], 'cost'), [])
  },
)

require('node:test').test(
  'F83 hanya pratinjau berbagi statistik, saldo tetap dibaca ulang',
  async () => {
    Object.assign(process.env, {
      NODE_ENV: 'test',
      SUPPLIER: 'fixture',
      DOKU_SANDBOX: 'false',
      WEB_ORIGIN: 'http://localhost:3000',
      BALANCE_BUFFER: '0',
      BALANCE_WARNING: '30000',
    })
    const { overview } = require('../dist/modules/operations/suppliers')
    let queries = 0,
      reads = 0
    const tx = {
      account: {
        findMany: async () => {
          reads++
          return ['digiflazz', 'nusademo'].map((supplier) => ({
            supplier,
            balance: null,
          }))
        },
      },
      reservation: { groupBy: async () => [] },
      sku: { findUnique: async () => null },
      $queryRaw: async () => {
        queries++
        return []
      },
    }
    await Promise.all([overview(tx, 'preview'), overview(tx, 'preview')])
    assert.equal(queries, 2)
    await overview(tx)
    assert.equal(queries, 4)
    assert.equal(reads, 3)
  },
)
