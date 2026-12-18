import assert from 'node:assert/strict'
import test from 'node:test'

import {
  accountSuite,
  classifyOutcome,
  type RegressionRun,
  runAccounted,
  scopeFindings,
  type SuiteSnapshot,
} from '../../src/modules/suite-accounting.js'

const steps = (count: number) => Array.from({ length: count }, (_, index) => ({ index }))
const cases = [
  { id: 'F1', steps: steps(3) },
  { id: 'F2', steps: steps(2) },
  { id: 'F3', steps: steps(4) },
]
const passed: RegressionRun = { status: 'passed', error: undefined }

function failedAt(step: number, action = 'assert'): RegressionRun {
  return { status: 'failed', error: { step, action } }
}

function recorder() {
  const saved: SuiteSnapshot[] = []
  return { saved, persist: (snapshot: SuiteSnapshot) => void saved.push(snapshot) }
}

test('explicit requests separate unrequested, unknown and malformed findings', () => {
  const scope = scopeFindings(['F1', 'F2', 'bad id', 'F3', 'F2'], ['F3', 'F1', 'F9'])
  assert.deepEqual(scope, {
    scope: 'explicit',
    inventory: ['F1', 'F2', 'F3'],
    malformed: 1,
    notRequested: ['F2'],
    requested: ['F3', 'F1', 'F9'],
    unknown: ['F9'],
  })
  const listed = accountSuite(scope, ['F3'], [], 'selected')
  assert.deepEqual(listed.notRequested, ['F2'])
  assert.deepEqual(listed.ineligible, ['F1'])
  assert.deepEqual(listed.unknown, ['F9'])
  assert.equal(listed.conclusion, 'not-run')
  assert.equal(listed.regressionConfirmed, false)
  assert.partialDeepStrictEqual(listed.counts, {
    inventory: 3,
    malformed: 1,
    notRequested: 1,
    requested: 3,
    unknown: 1,
    ineligible: 1,
    selected: 1,
    executed: 0,
    remaining: 1,
  })
  assert.equal(JSON.stringify(listed).includes('bad id'), false)
})

test('an implicit request inventories every finding and lists the ineligible ones by ID', () => {
  const scope = scopeFindings(['F1', 'F2', 'F3'])
  assert.deepEqual(scope.requested, ['F1', 'F2', 'F3'])
  assert.deepEqual(scope.notRequested, [])
  const listed = accountSuite(scope, ['F2'], [], 'selected')
  assert.equal(listed.scope, 'all')
  assert.deepEqual(listed.ineligible, ['F1', 'F3'])
  assert.deepEqual(listed.remaining, ['F2'])
})

test('only a failed assertion at the final step is a central mismatch', () => {
  assert.equal(classifyOutcome(passed, 3), 'passed')
  assert.equal(classifyOutcome(failedAt(3), 3), 'central-mismatch')
  assert.equal(classifyOutcome(failedAt(2), 3), 'failed-before-central')
  assert.equal(classifyOutcome(failedAt(1, 'wait'), 3), 'failed-before-central')
  assert.equal(classifyOutcome({ status: 'error', error: { step: 3 } }, 3), 'technical-error')
  assert.equal(classifyOutcome({ status: 'error', error: { step: 0 } }, 3), 'technical-error')
})

test('ambiguous runner results stay unclassified instead of becoming a mismatch', () => {
  const ambiguous: [RegressionRun, number][] = [
    [failedAt(3, 'click'), 3],
    [failedAt(4), 3],
    [failedAt(0), 3],
    [{ status: 'failed', error: { step: '3', action: 'assert' } }, 3],
    [{ status: 'failed', error: undefined }, 3],
    [{ status: 'passed', error: { step: 3 } }, 3],
    [{ status: 'skipped' }, 3],
    [passed, 0],
  ]
  for (const [result, count] of ambiguous)
    assert.equal(classifyOutcome(result, count), 'unclassified', JSON.stringify(result))
})

test('persists the ledger before start, after each result and at completion', async () => {
  const { saved, persist } = recorder()
  const ran: string[] = []
  const run = async ({ id }: { id: string }) => {
    ran.push(id)
    return passed
  }
  const final = await runAccounted(scopeFindings(['F1', 'F2', 'F3']), cases, run, persist)
  assert.deepEqual(ran, ['F1', 'F2', 'F3'])
  assert.equal(saved.length, cases.length + 2)
  const [first] = saved
  assert.equal(first?.accounting.state, 'running')
  assert.deepEqual(first?.accounting.executed, [])
  assert.deepEqual(first?.accounting.remaining, ['F1', 'F2', 'F3'])
  assert.equal(first && 'passed' in first, false)
  assert.deepEqual(saved[1]?.accounting.remaining, ['F2', 'F3'])
  assert.equal(final.accounting.state, 'completed')
  assert.equal(final.accounting.conclusion, 'no-divergence-observed')
  assert.equal(final.passed, true)
  assert.equal(final.accounting.counts.passed, 3)
})

test('a central mismatch needs confirmation and never confirms a regression', async () => {
  const { persist } = recorder()
  const outcomes: Record<string, RegressionRun> = { F1: failedAt(3), F2: failedAt(1), F3: passed }
  const final = await runAccounted(
    scopeFindings(['F1', 'F2', 'F3']),
    cases,
    async ({ id }) => outcomes[id] ?? passed,
    persist,
  )
  assert.equal(final.accounting.state, 'completed')
  assert.equal(final.accounting.conclusion, 'needs-confirmation')
  assert.equal(final.accounting.regressionConfirmed, false)
  assert.equal(final.passed, false)
  assert.deepEqual(final.accounting.outcomes['central-mismatch'], ['F1'])
  assert.deepEqual(final.accounting.outcomes['failed-before-central'], ['F2'])
  assert.deepEqual(final.accounting.outcomes.passed, ['F3'])
  assert.deepEqual(
    final.results.map(({ finding, status, step }) => [finding, status, step]),
    [
      ['F1', 'failed', 3],
      ['F2', 'failed', 1],
      ['F3', 'passed', undefined],
    ],
  )
})

test('a failure before the central comparison alone is inconclusive', async () => {
  const { persist } = recorder()
  const final = await runAccounted(
    scopeFindings(['F2']),
    [{ id: 'F2', steps: steps(2) }],
    async () => failedAt(1),
    persist,
  )
  assert.equal(final.accounting.conclusion, 'inconclusive')
  assert.equal(final.passed, false)
})

test('a technical error interrupts the run and keeps the remaining findings', async () => {
  const { saved, persist } = recorder()
  const ran: string[] = []
  const final = await runAccounted(
    scopeFindings(['F1', 'F2', 'F3'], ['F1', 'F2', 'F3']),
    cases,
    async ({ id }) => {
      ran.push(id)
      return id === 'F2' ? { status: 'error', error: { step: 1, action: 'navigate' } } : passed
    },
    persist,
  )
  assert.deepEqual(ran, ['F1', 'F2'])
  assert.equal(saved.at(-1), final)
  assert.equal(final.accounting.state, 'interrupted')
  assert.equal(final.accounting.conclusion, 'incomplete')
  assert.deepEqual(final.accounting.interruption, { finding: 'F2', reason: 'technical-error' })
  assert.deepEqual(final.accounting.executed, ['F1', 'F2'])
  assert.deepEqual(final.accounting.remaining, ['F3'])
  assert.deepEqual(final.accounting.outcomes['technical-error'], ['F2'])
  assert.equal(final.accounting.counts.remaining, 1)
  assert.equal(final.passed, false)
})

test('an unclassified result also stops the run', async () => {
  const { persist } = recorder()
  const final = await runAccounted(
    scopeFindings(['F1', 'F2', 'F3']),
    cases,
    async () => ({ status: 'unknown' }),
    persist,
  )
  assert.deepEqual(final.accounting.interruption, { finding: 'F1', reason: 'unclassified' })
  assert.deepEqual(final.accounting.remaining, ['F2', 'F3'])
})

test('a thrown runner error is persisted as an interruption and rethrown', async () => {
  const { saved, persist } = recorder()
  const failure = new Error('synthetic runner failure')
  await assert.rejects(
    runAccounted(
      scopeFindings(['F1', 'F2', 'F3']),
      cases,
      async ({ id }) => {
        if (id === 'F2') throw failure
        return passed
      },
      persist,
    ),
    (error) => error === failure,
  )
  const last = saved.at(-1)
  assert.equal(last?.accounting.state, 'interrupted')
  assert.deepEqual(last?.accounting.interruption, { finding: 'F2', reason: 'exception' })
  assert.deepEqual(last?.accounting.executed, ['F1'])
  assert.deepEqual(last?.accounting.remaining, ['F2', 'F3'])
  assert.equal(last?.passed, false)
  assert.equal(JSON.stringify(last).includes('synthetic runner failure'), false)
})

test('inconsistent ledgers are rejected instead of repaired', () => {
  const scope = scopeFindings(['F1', 'F2'], ['F1'])
  const entry = { finding: 'F2', status: 'passed', step: undefined, outcome: 'passed' } as const
  assert.throws(() => accountSuite(scope, ['F2'], [], 'selected'), /outside the request/)
  assert.throws(() => accountSuite(scope, ['F1'], [entry], 'running'), /outside the selection/)
  assert.throws(() => accountSuite(scope, ['F1'], [], 'completed'), /gaps/)
  assert.throws(() => accountSuite(scope, ['F1'], [], 'interrupted'), /Interruption/)
  assert.throws(() => scopeFindings(['F1'], ['F1', 'F1']), /Duplicate/)
})

test('a persistence error never masks the primary execution failure', async () => {
  const execution = new Error('execution')
  const storage = new Error('storage')
  await assert.rejects(
    runAccounted(
      scopeFindings(['F1', 'F2', 'F3']),
      cases,
      async () => {
        throw execution
      },
      (snapshot) => {
        if (snapshot.accounting.state === 'interrupted') throw storage
      },
    ),
    (error) => {
      assert.ok(error instanceof AggregateError)
      assert.deepEqual(error.errors, [execution, storage])
      return true
    },
  )
})
