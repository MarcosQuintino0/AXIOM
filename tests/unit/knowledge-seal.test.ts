import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import test from 'node:test'

import { sealBatch } from '../../scripts/knowledge-benchmark/seal.js'

const secret = 'PRIVATE-MARKER'

function hash(text: string) {
  return createHash('sha256').update(text).digest('hex')
}

function makeBatch(pairs: number) {
  const assignments = Array.from({ length: pairs }, (_, index) =>
    ['control', 'candidate'].map((side) => ({
      pair: hash(`pair-${index}`),
      side,
      attempt: hash(`attempt-${index}-${side}`),
      scenario: hash(`scenario-${index}`),
    })),
  ).flat()
  const receipts = assignments.map(({ attempt, scenario }, index) => ({
    attempt,
    scenario,
    delivery: hash(`delivery-${index}`),
    status: index === 0 ? 'failed' : 'completed',
  }))
  return { assignments, receipts }
}

function patchFirst(list: object[], patch: object): object[] {
  return list.map((item, index) => (index === 0 ? { ...item, ...patch } : item))
}

function omitFirst(list: object[], key: string): object[] {
  return list.map((item, index) =>
    index === 0 ? Object.fromEntries(Object.entries(item).filter(([name]) => name !== key)) : item,
  )
}

function assertRefused(input: unknown, message: string) {
  assert.throws(
    () => sealBatch(input),
    (error) => {
      assert.ok(error instanceof Error)
      assert.ok(error.message.includes(message), `Expected "${message}", got "${error.message}"`)
      assert.doesNotMatch(error.message, /[0-9a-f]{64}|PRIVATE-MARKER/i)
      return true
    },
  )
}

const { assignments, receipts } = makeBatch(2)

test('seals a complete batch and counts failures', () => {
  const { digest, ...counts } = sealBatch({ assignments, receipts })
  assert.deepEqual(counts, {
    protocol: 'knowledge-seal/1',
    pairs: 2,
    sessions: 4,
    completed: 3,
    failed: 1,
  })
  assert.match(digest, /^[0-9a-f]{64}$/)
})

test('accepts a batch where every attempt failed', () => {
  const failures = receipts.map((receipt) => ({ ...receipt, status: 'failed' }))
  const seal = sealBatch({ assignments, receipts: failures })
  assert.equal(seal.completed, 0)
  assert.equal(seal.failed, 4)
})

test('uses the documented digest format', () => {
  const lines = assignments.map(({ attempt, pair, side, scenario }, index) => {
    const status = index === 0 ? 'failed' : 'completed'
    return `${attempt} ${pair} ${side} ${scenario} ${hash(`delivery-${index}`)} ${status}`
  })
  const expected = hash(`knowledge-seal/1\n${lines.sort().join('\n')}\n`)
  assert.equal(sealBatch({ assignments, receipts }).digest, expected)
})

test('ignores list order and field order', () => {
  const expected = sealBatch({ assignments, receipts })
  const reorder = (item: object) => Object.fromEntries(Object.entries(item).reverse())
  for (let shift = 0; shift < assignments.length; shift += 1) {
    const rotated = [...assignments.slice(shift), ...assignments.slice(0, shift)]
    const reversed = [...receipts].reverse()
    assert.deepEqual(sealBatch({ receipts: reversed, assignments: rotated }), expected)
    assert.deepEqual(
      sealBatch({ assignments: rotated.map(reorder), receipts: receipts.map(reorder) }),
      expected,
    )
  }
})

test('changes the digest when any sealed field changes', () => {
  const swapSides = assignments.map((item, index) => ({
    ...item,
    side: index > 1 ? item.side : item.side === 'control' ? 'candidate' : 'control',
  }))
  const rename = (list: object[], key: string, from: string) =>
    list.map((item) =>
      Object.fromEntries(
        Object.entries(item).map(([name, value]) => [
          name,
          name === key && value === from ? hash('renamed') : value,
        ]),
      ),
    )
  const attempt = hash('attempt-0-control')
  const scenario = hash('scenario-0')
  const variants = [
    { assignments, receipts },
    { assignments, receipts: patchFirst(receipts, { delivery: hash('changed') }) },
    { assignments, receipts: patchFirst(receipts, { status: 'completed' }) },
    { assignments: swapSides, receipts },
    { assignments: rename(assignments, 'pair', hash('pair-0')), receipts },
    {
      assignments: rename(assignments, 'attempt', attempt),
      receipts: rename(receipts, 'attempt', attempt),
    },
    {
      assignments: rename(assignments, 'scenario', scenario),
      receipts: rename(receipts, 'scenario', scenario),
    },
  ]
  const digests = variants.map((variant) => sealBatch(variant).digest)
  assert.equal(new Set(digests).size, variants.length)
})

test('refuses broken pairing', () => {
  const cases: [object[], string][] = [
    [patchFirst(assignments, { side: 'candidate' }), 'Repeated seal side'],
    [patchFirst(assignments, { scenario: hash('other') }), 'Mismatched seal pair scenario'],
    [patchFirst(assignments, { pair: hash('other') }), 'Incomplete seal pair'],
    [patchFirst(assignments, { pair: hash('pair-1') }), 'Incomplete seal pair'],
    [patchFirst(assignments, { attempt: hash('attempt-1-control') }), 'Repeated seal attempt'],
    [assignments.slice(1), 'Incomplete seal pair'],
  ]
  for (const [changed, message] of cases) assertRefused({ assignments: changed, receipts }, message)
})

test('requires exactly one matching receipt per attempt', () => {
  const extra = { ...receipts[0], attempt: hash('extra') }
  const cases: [object[], string][] = [
    [receipts.slice(1), 'Incomplete seal receipts'],
    [[...receipts, extra], 'Incomplete seal receipts'],
    [patchFirst(receipts, { attempt: hash('extra') }), 'Missing seal receipt'],
    [patchFirst(receipts, { attempt: hash('attempt-1-control') }), 'Repeated seal receipt'],
    [patchFirst(receipts, { scenario: hash('other') }), 'Mismatched seal receipt scenario'],
  ]
  for (const [changed, message] of cases) assertRefused({ assignments, receipts: changed }, message)
})

test('refuses malformed hashes and labels without echoing them', () => {
  const valid = hash('value')
  const invalid = [
    secret,
    valid.toUpperCase(),
    valid.slice(1),
    `${valid}\n`,
    ` ${valid}`,
    1,
    null,
    [valid],
  ]
  for (const value of invalid) {
    for (const key of ['pair', 'side', 'attempt', 'scenario']) {
      const changed = patchFirst(assignments, { [key]: value })
      assertRefused({ assignments: changed, receipts }, 'Invalid seal assignment')
    }
    for (const key of ['attempt', 'scenario', 'delivery', 'status']) {
      const changed = patchFirst(receipts, { [key]: value })
      assertRefused({ assignments, receipts: changed }, 'Invalid seal receipt')
    }
  }
})

test('refuses missing and extra fields', () => {
  for (const key of ['pair', 'side', 'attempt', 'scenario']) {
    const changed = omitFirst(assignments, key)
    assertRefused({ assignments: changed, receipts }, 'Invalid seal assignment')
  }
  for (const key of ['attempt', 'scenario', 'delivery', 'status']) {
    const changed = omitFirst(receipts, key)
    assertRefused({ assignments, receipts: changed }, 'Invalid seal receipt')
  }
  for (const extra of [{ [secret]: secret }, { [Symbol(secret)]: secret }]) {
    assertRefused({ assignments, receipts, ...extra }, 'Invalid seal input')
    assertRefused(
      { assignments: patchFirst(assignments, extra), receipts },
      'Invalid seal assignment',
    )
    assertRefused({ assignments, receipts: patchFirst(receipts, extra) }, 'Invalid seal receipt')
  }
})

test('refuses invalid roots and lists', () => {
  for (const input of [undefined, null, secret, 1, [], {}, { assignments }]) {
    assertRefused(input, 'Invalid seal input')
  }
  const sparse: unknown[] = [...assignments]
  delete sparse[1]
  const labelled = Object.assign([...assignments], { [secret]: secret })
  const balanced = Object.assign([...sparse], { [secret]: secret })
  delete balanced[1]
  const lists = [
    null,
    secret,
    {},
    { length: 4 },
    [],
    sparse,
    labelled,
    balanced,
    new Array(2 ** 32 - 1),
  ]
  for (const list of lists) {
    assertRefused({ assignments: list, receipts }, 'Invalid seal assignments')
    assertRefused({ assignments, receipts: list }, 'Invalid seal receipts')
  }
})

test('refuses accessors and proxies without running them', () => {
  let calls = 0
  const fail = () => {
    calls += 1
    throw new Error(secret)
  }
  const accessor = Object.defineProperty({ ...assignments[0] }, 'pair', {
    enumerable: true,
    get: fail,
  })
  const handler = { get: fail, ownKeys: fail, getPrototypeOf: fail, getOwnPropertyDescriptor: fail }
  const proxyItem = new Proxy({ ...assignments[0] }, handler)
  for (const item of [accessor, proxyItem]) {
    const changed = [item, ...assignments.slice(1)]
    assertRefused({ assignments: changed, receipts }, 'Invalid seal assignment')
  }
  const proxyList = new Proxy([...assignments], handler)
  assertRefused({ assignments: proxyList, receipts }, 'Invalid seal assignments')
  assertRefused(new Proxy({ assignments, receipts }, handler), 'Invalid seal input')
  assert.equal(calls, 0)
})

test('accepts 1 to 1000 pairs and refuses 1001', () => {
  assert.equal(sealBatch(makeBatch(1)).pairs, 1)
  assert.equal(sealBatch(makeBatch(1000)).sessions, 2000)
  assertRefused(makeBatch(1001), 'Invalid seal assignments')
})

test('does not change its input', () => {
  const batch = makeBatch(2)
  const before = structuredClone(batch)
  sealBatch(batch)
  assert.deepEqual(batch, before)
})

test('only the aggregate seal leaves the command, and private fields fail without disclosure', () => {
  const call = (data: unknown, ...args: string[]) =>
    spawnSync(
      process.execPath,
      [
        '--disable-warning=ExperimentalWarning',
        '--import',
        'tsx',
        'scripts/knowledge-benchmark/index.ts',
        '--seal',
        ...args,
      ],
      { input: JSON.stringify(data), encoding: 'utf8', timeout: 30000 },
    )
  const batch = makeBatch(2)
  const limit = makeBatch(1000)
  const largest = call(limit)
  assert.equal(largest.status, 0, largest.stderr)
  assert.deepEqual(JSON.parse(largest.stdout), sealBatch(limit))
  const accepted = call(batch)
  assert.equal(accepted.status, 0, accepted.stderr)
  assert.deepEqual(JSON.parse(accepted.stdout), sealBatch(batch))
  for (const output of [
    call({ ...batch, secret }),
    call(batch, '--parity'),
    call(batch, '--audit'),
  ]) {
    assert.equal(output.status, 1)
    assert.equal(output.stdout, '')
    assert.doesNotMatch(output.stderr, /PRIVATE-MARKER|[0-9a-f]{64}/)
  }
})
