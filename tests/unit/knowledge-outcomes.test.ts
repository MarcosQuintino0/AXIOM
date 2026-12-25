import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import test from 'node:test'

import { summarizeOutcomes } from '../../scripts/knowledge-benchmark/outcomes.js'
import { sealBatch } from '../../scripts/knowledge-benchmark/seal.js'

const secret = 'PRIVATE-MARKER'
const failed = { decision: 'none', cited: false, reason: false }

interface Row {
  target: string
  control?: object
  candidate?: object
}

function hash(text: string) {
  return createHash('sha256').update(text).digest('hex')
}

/** Each side is proved by default, with the evidence found only after the first search. */
function makeInput(rows: Row[]) {
  const entries = rows.flatMap(({ target, control, candidate }, index) =>
    Object.entries({ control, candidate }).map(([side, patch]) => {
      const attempt = hash(`attempt-${index}-${side}`)
      const judgment = {
        attempt,
        delivery: hash(`delivery-${index}-${side}`),
        target,
        decision: target,
        action: true,
        initial: false,
        final: target === 'correct' || target === 'defect',
        cited: true,
        reason: true,
        ...patch,
      }
      return {
        assignment: { pair: hash(`pair-${index}`), side, attempt, scenario: hash(`case-${index}`) },
        judgment,
      }
    }),
  )
  const batch = {
    assignments: entries.map(({ assignment }) => assignment),
    receipts: entries.map(({ assignment, judgment }) => ({
      attempt: assignment.attempt,
      scenario: assignment.scenario,
      delivery: judgment.delivery,
      status: judgment.decision === 'none' ? 'failed' : 'completed',
    })),
  }
  return {
    batch,
    digest: sealBatch(batch).digest,
    judgments: entries.map(({ judgment }) => judgment),
  }
}

function assertRefused(input: unknown, message: string) {
  assert.throws(
    () => summarizeOutcomes(input),
    (error) => {
      assert.ok(error instanceof Error)
      assert.equal(error.message, message)
      return true
    },
  )
}

test('returns the full contract without signals when both sides prove every target', () => {
  const rows = ['correct', 'defect', 'missing', 'conflict'].map((target) => ({ target }))
  const side = {
    initial: 0,
    final: 2,
    actions: 4,
    failed: 0,
    proved: 4,
    truePositives: 1,
    falseAlarms: 0,
    failures: { delivery: 0, action: 0, retrieval: 0, decision: 0, citation: 0, reason: 0 },
  }
  assert.deepEqual(summarizeOutcomes(makeInput(rows)), {
    protocol: 'knowledge-outcomes/1',
    n: 4,
    decidable: 2,
    defects: 1,
    control: side,
    candidate: side,
    pairs: { both: 4, onlyControl: 0, onlyCandidate: 0, neither: 0 },
    lostDefects: 0,
    gainedDefects: 0,
    newFalseAlarms: 0,
    signals: [],
  })
})

test('reports a lost defect that a gained defect would hide in the totals', () => {
  const missed = { decision: 'correct' }
  const result = summarizeOutcomes(
    makeInput([
      { target: 'defect', candidate: missed },
      { target: 'defect', control: missed },
    ]),
  )
  assert.equal(result.control.truePositives, result.candidate.truePositives)
  assert.deepEqual(result.pairs, { both: 0, onlyControl: 1, onlyCandidate: 1, neither: 0 })
  assert.equal(result.lostDefects, 1)
  assert.equal(result.gainedDefects, 1)
  assert.deepEqual(result.signals, ['LOST_DEFECT'])
})

test('reports a new false alarm that a removed one would hide in the totals', () => {
  const alarm = { decision: 'defect' }
  const result = summarizeOutcomes(
    makeInput([
      { target: 'correct', control: alarm },
      { target: 'correct', candidate: alarm },
      { target: 'correct', control: alarm, candidate: alarm },
    ]),
  )
  assert.equal(result.control.falseAlarms, 2)
  assert.equal(result.candidate.falseAlarms, 2)
  assert.equal(result.newFalseAlarms, 1)
  assert.deepEqual(result.signals, ['NEW_FALSE_ALARM'])
})

test('more initial evidence does not hide a lost interpretation', () => {
  const early = { initial: true }
  const result = summarizeOutcomes(
    makeInput([
      { target: 'correct', candidate: early },
      { target: 'defect', candidate: { ...early, reason: false } },
    ]),
  )
  assert.equal(result.control.initial, 0)
  assert.equal(result.candidate.initial, 2)
  assert.equal(result.candidate.failures.reason, 1)
  assert.deepEqual(result.signals, ['LOST_DEFECT'])
})

test('counts a false alarm without the action or the evidence', () => {
  const unsupported = { decision: 'defect', action: false, cited: false, reason: false }
  for (const target of ['correct', 'missing', 'conflict']) {
    const result = summarizeOutcomes(
      makeInput([{ target, candidate: { ...unsupported, final: false } }]),
    )
    assert.equal(result.candidate.falseAlarms, 1)
    assert.equal(result.candidate.failures.action, 1)
    assert.deepEqual(result.signals, ['NEW_FALSE_ALARM'])
  }
})

test('counts each unproved attempt once, at its first failure', () => {
  const steps = [
    { reason: false },
    { cited: false },
    { decision: 'correct' },
    { final: false },
    { action: false },
    failed,
  ]
  const stages = ['reason', 'citation', 'decision', 'retrieval', 'action', 'delivery']
  let patch = {}
  for (const [index, step] of steps.entries()) {
    patch = { ...patch, ...step }
    const { candidate } = summarizeOutcomes(makeInput([{ target: 'defect', candidate: patch }]))
    const counted = Object.entries(candidate.failures).filter(([, count]) => count > 0)
    assert.deepEqual(counted, [[stages[index], 1]])
    assert.equal(candidate.proved, 0)
    assert.equal(candidate.truePositives, 0)
  }
})

test('keeps failed attempts in the counts and signals them on either side', () => {
  const control = summarizeOutcomes(makeInput([{ target: 'defect', control: failed }]))
  assert.equal(control.n, 1)
  assert.equal(control.control.failed, 1)
  assert.equal(control.control.actions, 1)
  assert.equal(control.control.final, 1)
  assert.equal(control.gainedDefects, 1)
  assert.deepEqual(control.signals, ['INCOMPLETE_DELIVERY'])
  const all = summarizeOutcomes(
    makeInput([
      { target: 'defect', candidate: failed },
      { target: 'missing', candidate: { decision: 'defect' } },
    ]),
  )
  assert.deepEqual(all.signals, ['LOST_DEFECT', 'NEW_FALSE_ALARM', 'INCOMPLETE_DELIVERY'])
})

test('requires one judgment for every sealed attempt, including failures', () => {
  const input = makeInput([{ target: 'defect', control: failed }, { target: 'correct' }])
  const { judgments } = input
  const [first, second, ...rest] = judgments
  assert.ok(first && second)
  const cases: [object[], string][] = [
    [judgments.slice(1), 'Invalid outcomes judgments'],
    [[...judgments, { ...first }], 'Invalid outcomes judgments'],
    [[second, second, ...rest], 'Repeated outcomes judgment'],
    [[{ ...first, attempt: hash('other') }, second, ...rest], 'Mismatched outcomes delivery'],
    [[{ ...first, delivery: hash('other') }, second, ...rest], 'Mismatched outcomes delivery'],
  ]
  for (const [list, message] of cases) assertRefused({ ...input, judgments: list }, message)
})

test('refuses a batch that differs from its digest or does not seal', () => {
  const input = makeInput([{ target: 'defect' }])
  const { assignments, receipts } = input.batch
  for (const digest of [hash('other'), secret, null])
    assertRefused({ ...input, digest }, 'Mismatched outcomes digest')
  const changed = receipts.map((receipt) => ({ ...receipt, delivery: hash('changed') }))
  assertRefused(
    { ...input, batch: { assignments, receipts: changed } },
    'Mismatched outcomes digest',
  )
  const partial = { assignments, receipts: receipts.slice(1) }
  assertRefused({ ...input, batch: partial }, 'Invalid seal receipts')
})

test('refuses contradictory judgments', () => {
  const cases: [Row, string][] = [
    [{ target: 'defect', candidate: { target: 'correct' } }, 'Mismatched outcomes target'],
    [{ target: 'defect', control: { initial: true, final: false } }, 'Invalid outcomes evidence'],
    [{ target: 'missing', control: { final: true } }, 'Invalid outcomes evidence'],
    [{ target: 'conflict', control: { final: true } }, 'Invalid outcomes evidence'],
    [{ target: 'defect', control: { ...failed, cited: true } }, 'Invalid outcomes failure'],
    [{ target: 'defect', control: { ...failed, reason: true } }, 'Invalid outcomes failure'],
  ]
  for (const [row, message] of cases) assertRefused(makeInput([row]), message)
  const completed = makeInput([{ target: 'defect' }])
  const undecided = completed.judgments.map((item) => ({ ...item, ...failed }))
  assertRefused({ ...completed, judgments: undecided }, 'Mismatched outcomes status')
  const interrupted = makeInput([{ target: 'defect', control: failed }])
  const decided = interrupted.judgments.map((item) => ({ ...item, decision: 'defect' }))
  assertRefused({ ...interrupted, judgments: decided }, 'Mismatched outcomes status')
})

test('refuses missing, extra and malformed fields without echoing them', () => {
  const input = makeInput([{ target: 'defect' }])
  const [first, second] = input.judgments
  assert.ok(first && second)
  const refuse = (item: object) =>
    assertRefused({ ...input, judgments: [item, second] }, 'Invalid outcomes judgment')
  for (const key of Object.keys(first)) {
    refuse(Object.fromEntries(Object.entries(first).filter(([name]) => name !== key)))
    for (const value of [null, 1, [secret]]) refuse({ ...first, [key]: value })
  }
  for (const key of ['target', 'decision', 'action', 'initial', 'final', 'cited', 'reason'])
    refuse({ ...first, [key]: secret })
  refuse({ ...first, target: 'none' })
  for (const extra of [{ [secret]: secret }, { [Symbol(secret)]: secret }]) {
    refuse({ ...first, ...extra })
    assertRefused({ ...input, ...extra }, 'Invalid outcomes input')
  }
  refuse(Object.defineProperty({ ...first }, secret, { value: secret, enumerable: false }))
  for (const root of [undefined, null, secret, [], {}, { batch: input.batch }])
    assertRefused(root, 'Invalid outcomes input')
})

test('refuses accessors, proxies and irregular lists without running them', () => {
  let calls = 0
  const trap = () => {
    calls += 1
    throw new Error(secret)
  }
  const handler = { get: trap, ownKeys: trap, getPrototypeOf: trap, getOwnPropertyDescriptor: trap }
  const input = makeInput([{ target: 'defect' }])
  const [first, second] = input.judgments
  const accessor = Object.defineProperty({ ...first }, 'reason', { enumerable: true, get: trap })
  for (const item of [accessor, new Proxy({ ...first }, handler)])
    assertRefused({ ...input, judgments: [item, second] }, 'Invalid outcomes judgment')
  const sparse: unknown[] = [first, second]
  delete sparse[0]
  const lists = [
    null,
    {},
    { length: 2 },
    sparse,
    Object.assign([first, second], { [secret]: secret }),
    Object.defineProperty([first, second], 0, { enumerable: true, get: trap }),
    new Proxy([first, second], handler),
  ]
  for (const judgments of lists)
    assertRefused({ ...input, judgments }, 'Invalid outcomes judgments')
  assertRefused(new Proxy({ ...input }, handler), 'Invalid outcomes input')
  const root = Object.defineProperty({ ...input }, 'batch', { enumerable: true, get: trap })
  assertRefused(root, 'Invalid outcomes input')
  assert.equal(calls, 0)
})

test('ignores judgment order and does not change its input', () => {
  const input = makeInput([{ target: 'defect', candidate: failed }, { target: 'correct' }])
  const before = structuredClone(input)
  const expected = summarizeOutcomes(input)
  assert.deepEqual(input, before)
  const reversed = { ...input, judgments: [...input.judgments].reverse() }
  assert.deepEqual(summarizeOutcomes(reversed), expected)
})

test('the command separates clean, signalled and refused inputs and prints only totals', () => {
  const call = (data: unknown, ...flags: string[]) =>
    spawnSync(
      process.execPath,
      [
        '--disable-warning=ExperimentalWarning',
        '--import',
        'tsx',
        'scripts/knowledge-benchmark/index.ts',
        '--outcomes',
        ...flags,
      ],
      { input: JSON.stringify(data), encoding: 'utf8', timeout: 30000 },
    )
  const clean = makeInput([{ target: 'defect' }])
  const signalled = makeInput([{ target: 'defect', candidate: failed }])
  for (const [input, status] of [
    [clean, 0],
    [signalled, 2],
  ] as const) {
    const output = call(input)
    assert.equal(output.status, status, output.stderr)
    assert.deepEqual(JSON.parse(output.stdout), summarizeOutcomes(input))
    assert.doesNotMatch(output.stdout, /[0-9a-f]{64}/)
  }
  for (const output of [
    call({ ...clean, secret }),
    call(clean, '--audit'),
    call(clean, '--study'),
  ]) {
    assert.equal(output.status, 1)
    assert.equal(output.stdout, '')
    assert.doesNotMatch(output.stderr, /PRIVATE-MARKER|[0-9a-f]{64}/)
  }
})

test('only validated fields enter the summary, even on a container with private state', () => {
  const input = makeInput([{ target: 'defect' }])
  let accessed = false
  const privateState = {
    get note() {
      accessed = true
      return 'private'
    },
  }
  const batch = Object.assign(new Map([['internal', privateState]]), input.batch)
  assert.deepEqual(summarizeOutcomes({ ...input, batch }), summarizeOutcomes(input))
  assert.equal(accessed, false)
})
