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
