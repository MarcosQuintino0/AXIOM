import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

import { compareRegression } from '../../scripts/knowledge-benchmark/regression.js'

const protocol = 'knowledge-regression/1'
const canary = 'private-canary'
const makeId = (index: number) => index.toString(16).padStart(64, '0')
const makeRows = (results: boolean[]) =>
  results.map((passed, index) => ({ id: makeId(index), passed }))

const run = {
  revision: 'a'.repeat(40),
  corpus: 'b'.repeat(64),
  policy: 'c'.repeat(64),
  rows: makeRows([true, false]),
}
const input = { protocol, baseline: run, candidate: { ...run, revision: 'd'.repeat(40) } }

test('the CLI separates preserved results, individual losses and malformed evidence', () => {
  const execute = (data: string, ...flags: string[]) =>
    spawnSync(
      process.execPath,
      ['--import', 'tsx', 'scripts/knowledge-benchmark/index.ts', ...flags],
      {
        input: data,
        encoding: 'utf8',
        timeout: 30000,
      },
    )
  const payload = JSON.stringify(input)
  const same = execute(payload, '--regression')
  assert.equal(same.status, 0, same.stderr)
  assert.deepEqual(JSON.parse(same.stdout), compareRegression(input))
  const swap = { ...input, candidate: { ...input.candidate, rows: makeRows([false, true]) } }
  const loss = execute(JSON.stringify(swap), '--regression')
  assert.equal(loss.status, 2, loss.stderr)
  assert.deepEqual(JSON.parse(loss.stdout), compareRegression(swap))
  const repeated = payload.replace('"passed":true', '"passed":false,"passed":true')
  for (const invalid of [
    execute(repeated, '--regression'),
    execute(payload, '--regression', '--sentinel'),
    execute(canary, '--regression'),
  ]) {
    assert.equal(invalid.status, 1)
    assert.equal(invalid.stdout, '')
    assert.ok(!invalid.stderr.includes(canary))
  }
})

function compare(before: boolean[], after: boolean[]) {
  return compareRegression({
    protocol,
    baseline: { ...run, rows: makeRows(before) },
    candidate: { ...input.candidate, rows: makeRows(after) },
  })
}

/** Refuse with one exact fixed message, so no part of the input can leak through it. */
function assertRefused(value: unknown, message: string) {
  assert.throws(() => compareRegression(value), { name: 'Error', message })
}

/** Refuse the same malformed run on either side. */
function assertRunRefused(bad: unknown, message: string) {
  assertRefused({ ...input, baseline: bad }, message)
  assertRefused({ ...input, candidate: bad }, message)
}

test('a gain without losses is not a regression', () => {
  assert.deepEqual(compare([true, false, false], [true, true, false]), {
    protocol,
    total: 3,
    before: 1,
    after: 2,
    gains: 1,
    losses: 0,
    regressed: false,
  })
})

test('a tie that swaps one case for another is a regression', () => {
  assert.deepEqual(compare([true, false], [false, true]), {
    protocol,
    total: 2,
    before: 1,
    after: 1,
    gains: 1,
    losses: 1,
    regressed: true,
  })
})

test('a higher total does not hide a single loss', () => {
  assert.deepEqual(compare([true, false, false, false], [false, true, true, true]), {
    protocol,
    total: 4,
    before: 1,
    after: 3,
    gains: 3,
    losses: 1,
    regressed: true,
  })
})

test('the same revision can be compared with itself as a control', () => {
  assert.deepEqual(compareRegression({ protocol, baseline: run, candidate: run }), {
    protocol,
    total: 2,
    before: 1,
    after: 1,
    gains: 0,
    losses: 0,
    regressed: false,
  })
})

test('cases are paired by id and not by position', () => {
  const candidate = { ...input.candidate, rows: [...run.rows].reverse() }
  const { gains, losses, regressed } = compareRegression({ ...input, candidate })
  assert.deepEqual({ gains, losses, regressed }, { gains: 0, losses: 0, regressed: false })
})

test('the input needs the exact protocol and fields', () => {
  const { candidate, ...withoutCandidate } = input
  for (const bad of [
    undefined,
    null,
    canary,
    [],
    {},
    withoutCandidate,
    { ...input, [canary]: 1 },
    { ...withoutCandidate, [canary]: candidate },
    { ...input, protocol: 'knowledge-regression/2' },
    { ...input, protocol: undefined },
  ])
    assertRefused(bad, 'Invalid regression input')
})

test('each run needs exact fields and lowercase digests of the right length', () => {
  const { policy, ...withoutPolicy } = run
  for (const bad of [
    null,
    [],
    withoutPolicy,
    { ...run, [canary]: 1 },
    { ...withoutPolicy, [canary]: policy },
    { ...run, revision: 'a'.repeat(39) },
    { ...run, revision: 'a'.repeat(64) },
    { ...run, revision: 'A'.repeat(40) },
    { ...run, revision: 1 },
    { ...run, corpus: 'b'.repeat(63) },
    { ...run, corpus: 'g'.repeat(64) },
    { ...run, corpus: null },
    { ...run, policy: 'c'.repeat(65) },
    { ...run, policy: `${policy}\n` },
    { ...run, policy: [policy] },
  ])
    assertRunRefused(bad, 'Invalid regression run')
})

test('each row needs an exact digest and a boolean result', () => {
  const id = makeId(0)
  for (const row of [
    null,
    [],
    {},
    { id },
    { passed: true },
    { id, passed: true, [canary]: 1 },
    { id: canary, passed: true },
    { id: 'A'.repeat(64), passed: true },
    { id: [id], passed: true },
    { id, passed: 1 },
    { id, passed: 'true' },
    { id, passed: null },
  ])
    assertRunRefused({ ...run, rows: [row] }, 'Invalid regression row')
})

test('rows must form a dense list without extra fields', () => {
  for (const rows of [
    undefined,
    null,
    {},
    canary,
    new Array<unknown>(1),
    Object.assign(makeRows([true]), { [canary]: 1 }),
  ])
    assertRunRefused({ ...run, rows }, 'Invalid regression rows')
})

test('a run has 1 to 10000 rows', () => {
  const makeRun = (length: number) => ({
    ...run,
    rows: makeRows(Array.from({ length }, () => true)),
  })
  for (const length of [1, 10_000]) {
    const full = makeRun(length)
    assert.equal(compareRegression({ protocol, baseline: full, candidate: full }).total, length)
  }
  for (const length of [0, 10_001]) assertRunRefused(makeRun(length), 'Invalid regression rows')
})

test('a repeated case is refused whether or not its results agree', () => {
  const id = makeId(0)
  for (const passed of [true, false]) {
    const rows = [
      { id, passed: true },
      { id, passed },
    ]
    assertRunRefused({ ...run, rows }, 'Repeated regression case')
  }
})

test('both runs need the same population', () => {
  const message = 'Mismatched regression population'
  const [first] = run.rows
  assertRunRefused({ ...run, rows: [first] }, message)
  assertRunRefused({ ...run, rows: makeRows([true, false, true]) }, message)
  assertRunRefused({ ...run, rows: [first, { id: makeId(9), passed: false }] }, message)
})

test('both runs need the same corpus and policy', () => {
  for (const patch of [{ corpus: 'e'.repeat(64) }, { policy: 'e'.repeat(64) }])
    assertRunRefused({ ...run, ...patch }, 'Incomparable regression runs')
})

test('getters and proxies are refused without running their code', () => {
  const explode = () => {
    throw new Error(canary)
  }
  const traps = { get: explode, ownKeys: explode, getPrototypeOf: explode }
  const getter = { enumerable: true, get: explode }
  assertRefused(new Proxy(input, traps), 'Invalid regression input')
  assertRunRefused(new Proxy(run, traps), 'Invalid regression run')
  assertRunRefused(Object.defineProperty({ ...run }, 'corpus', getter), 'Invalid regression run')
  for (const rows of [
    new Proxy(makeRows([true]), traps),
    Object.defineProperty(makeRows([true]), 0, getter),
  ])
    assertRunRefused({ ...run, rows }, 'Invalid regression rows')
})

test('the summary contains no id, revision or digest from the input', () => {
  const output = JSON.stringify(compareRegression(input))
  const secrets = [run.revision, input.candidate.revision, run.corpus, run.policy]
  for (const secret of [...secrets, ...run.rows.map(({ id }) => id)])
    assert.equal(output.includes(secret), false)
})
