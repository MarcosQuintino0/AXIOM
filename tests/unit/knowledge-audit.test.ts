import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'

import { auditPilot } from '../../scripts/knowledge-benchmark/audit.js'

function counts(both: number, onlyControl: number, onlyCandidate: number, neither: number) {
  return { both, onlyControl, onlyCandidate, neither }
}

const healthy = counts(40, 10, 10, 40)

test('computes the reference sample sizes', () => {
  const references: [number, number][] = [
    [10, 77],
    [20, 155],
    [30, 234],
    [40, 312],
  ]
  for (const [discordant, expected] of references) {
    const result = auditPilot({ pairs: counts(50, 0, discordant, 50 - discordant), effect: 0.1 })
    assert.equal(result.discordance, discordant / 100)
    assert.equal(result.requiredObserved, expected)
  }
})

test('vetoes a saturated pilot with no discordance', () => {
  const result = auditPilot({ pairs: counts(29, 0, 0, 1) })
  assert.equal(result.headroom, 1 / 30)
  assert.equal(result.requiredObserved, null)
  assert.equal(result.requiredUpper, null)
  assert.deepEqual(result.vetoes, [
    'HEADROOM_BELOW_GAIN',
    'HEADROOM_BELOW_EFFECT',
    'ZERO_DISCORDANCE',
    'DISCORDANCE_BELOW_EFFECT',
    'DISCORDANCE_UPPER_BELOW_EFFECT',
  ])
})

test('returns the full contract without vetoes for a healthy pilot', () => {
  const { discordanceUpper, ...result } = auditPilot({ pairs: healthy })
  assert.ok(Math.abs(discordanceUpper - 0.273311) < 1e-5)
  assert.deepEqual(result, {
    protocol: 'knowledge-audit/1',
    n: 100,
    pairs: healthy,
    headroom: 0.5,
    discordance: 0.2,
    requiredObserved: 155,
    requiredUpper: 213,
    vetoes: [],
    warnings: [],
  })
})

test('compares sample limits inclusively', () => {
  const vetoesAt = (maxFamilies: number) => auditPilot({ pairs: healthy, maxFamilies }).vetoes
  assert.deepEqual(vetoesAt(213), [])
  assert.deepEqual(vetoesAt(212), ['UPPER_SAMPLE_ABOVE_LIMIT'])
  assert.deepEqual(vetoesAt(155), ['UPPER_SAMPLE_ABOVE_LIMIT'])
  assert.deepEqual(vetoesAt(154), ['SAMPLE_ABOVE_LIMIT', 'UPPER_SAMPLE_ABOVE_LIMIT'])
  assert.deepEqual(auditPilot({ pairs: healthy, maxFamilies: 212 }).warnings, [
    'UPPER_SAMPLE_ABOVE_LIMIT',
  ])
})

test('accepts rates exactly at each decimal boundary', () => {
  for (let count = 1; count < 100; count += 1) {
    const rate = Number(`0.${String(count).padStart(2, '0')}`)
    const options = { minGain: rate, effect: rate }
    const room = auditPilot({ pairs: counts(100 - count, 0, 0, count), ...options })
    assert.ok(!room.vetoes.includes('HEADROOM_BELOW_GAIN'))
    assert.ok(!room.vetoes.includes('HEADROOM_BELOW_EFFECT'))
    const discordant = auditPilot({ pairs: counts(100 - count, count, 0, 0), ...options })
    assert.ok(!discordant.vetoes.includes('DISCORDANCE_BELOW_EFFECT'))
    assert.notEqual(discordant.requiredObserved, null)
  }
})

test('separates the gain and effect headroom checks', () => {
  const result = auditPilot({ pairs: counts(75, 20, 5, 0) })
  assert.ok(!result.vetoes.includes('HEADROOM_BELOW_GAIN'))
  assert.ok(result.vetoes.includes('HEADROOM_BELOW_EFFECT'))
})

test('handles the maximum effect and discordance', () => {
  const result = auditPilot({ pairs: counts(0, 0, 10, 0), effect: 1 })
  assert.equal(result.discordanceUpper, 1)
  assert.equal(result.requiredObserved, 4)
  assert.equal(result.requiredUpper, 4)
  assert.deepEqual(result.vetoes, [])
})

test('keeps the upper estimate when observed discordance is below the effect', () => {
  const result = auditPilot({ pairs: counts(14, 0, 1, 5) })
  assert.equal(result.requiredObserved, null)
  assert.notEqual(result.requiredUpper, null)
  assert.deepEqual(result.vetoes, ['DISCORDANCE_BELOW_EFFECT'])
})

test('vetoes a pilot where neither side succeeds', () => {
  assert.deepEqual(auditPilot({ pairs: counts(0, 0, 0, 10) }).vetoes, [
    'ZERO_DISCORDANCE',
    'DISCORDANCE_BELOW_EFFECT',
    'NO_SUCCESS',
  ])
})

test('refuses invalid pairs and totals', () => {
  const invalid: unknown[] = [
    undefined,
    null,
    [],
    {},
    { both: 1, onlyControl: 1, onlyCandidate: 1 },
    { ...healthy, extra: 1 },
    { ...healthy, both: -1 },
    { ...healthy, both: 1.5 },
    { ...healthy, both: '40' },
    { ...healthy, both: Number.NaN },
  ]
  for (const pairs of invalid) assert.throws(() => auditPilot({ pairs }), /Invalid audit pairs/)
  for (const both of [0, 1_000_001])
    assert.throws(() => auditPilot({ pairs: counts(both, 0, 0, 0) }), /Invalid audit total/)
  assert.equal(auditPilot({ pairs: counts(1_000_000, 0, 0, 0) }).n, 1_000_000)
})

test('refuses invalid options with fixed messages', () => {
  for (const input of [undefined, null, [], 'private', { pairs: healthy, private: 1 }])
    assert.throws(() => auditPilot(input), /Invalid audit (input|pairs)/)
  for (const rate of [0, 0.0009, 1.01, -1, Number.NaN, '0.1', null]) {
    assert.throws(() => auditPilot({ pairs: healthy, minGain: rate }), /Invalid audit rate/)
    assert.throws(() => auditPilot({ pairs: healthy, effect: rate }), /Invalid audit rate/)
  }
  assert.throws(
    () => auditPilot({ pairs: healthy, minGain: 0.2, effect: 0.1 }),
    /Audit gain exceeds effect/,
  )
  for (const maxFamilies of [0, -1, 1.5, '240', null])
    assert.throws(() => auditPilot({ pairs: healthy, maxFamilies }), /Invalid audit limit/)
})

function run(input: string, ...flags: string[]) {
  return spawnSync(
    process.execPath,
    [
      '--disable-warning=ExperimentalWarning',
      '--import',
      'tsx',
      'scripts/knowledge-benchmark/index.ts',
      '--audit',
      ...flags,
    ],
    { input, encoding: 'utf8', timeout: 30000 },
  )
}

test('the audit command distinguishes an infeasible pilot from a malformed input', () => {
  const valid = run(JSON.stringify({ pairs: healthy }))
  assert.equal(valid.status, 0, valid.stderr)
  assert.deepEqual(JSON.parse(valid.stdout), auditPilot({ pairs: healthy }))
  const pilot = { pairs: counts(29, 0, 0, 1) }
  const blocked = run(JSON.stringify(pilot))
  assert.equal(blocked.status, 2, blocked.stderr)
  assert.deepEqual(JSON.parse(blocked.stdout), auditPilot(pilot))
  for (const invalid of [
    run('private-query'),
    run(JSON.stringify({ ...pilot, answer: 'private-answer' })),
    run('{}', '--study'),
    run('{}', '--parity'),
  ]) {
    assert.equal(invalid.status, 1)
    assert.equal(invalid.stdout, '')
    assert.doesNotMatch(invalid.stderr, /private/)
  }
})

test('the direct interface refuses executable properties without running them', () => {
  let called = false
  const trap = (): never => {
    called = true
    throw new Error('private')
  }
  const active = Object.defineProperty({}, 'pairs', { enumerable: true, get: trap })
  const nested = Object.defineProperty({ ...healthy }, 'both', { enumerable: true, get: trap })
  const handler = { getPrototypeOf: trap, get: trap, ownKeys: trap }
  for (const input of [
    active,
    { pairs: nested },
    new Proxy({}, handler),
    { pairs: new Proxy(healthy, handler) },
    Object.create({ pairs: healthy }),
  ])
    assert.throws(() => auditPilot(input), /Invalid audit/)
  assert.equal(called, false)
})
