// Development rehearsal on a synthetic model: it grants no coverage credit and no promotion credit.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import fc from 'fast-check'

import {
  defects,
  diagnose,
  executed,
  items,
  judge,
  type Operation,
  type Proof,
  proofs,
  referenceStock,
  run,
  type Variant,
} from '../support/automation-sensitivity.js'

const create = (item: 'A' | 'B'): Operation => ({ kind: 'create', item })
const cancel = (reservation: number): Operation => ({ kind: 'cancel', reservation })
const alphabet = [create('A'), create('B'), cancel(1), cancel(2)]
const sequences = fc.array(fc.constantFrom(...alphabet), { minLength: 1, maxLength: 5 })
const settings = { seed: 20261222, numRuns: 80 }

type Defect = (typeof defects)[number]
/** Runner result of the defective version, then the Test Doctor verdict. */
type Cell = `${'passed' | 'failed'}/${'demonstrated' | 'weakened' | 'inconclusive'}`

const minimal: Record<
  Defect,
  { lesson: string; operations: Operation[]; cells: Record<Proof, Cell> }
> = {
  'unsaved-stock': {
    lesson: 'a correct response does not prove persistence; read the store back',
    operations: [create('A')],
    cells: {
      response: 'passed/weakened',
      'first-step': 'failed/demonstrated',
      'target-read': 'failed/demonstrated',
      'all-read': 'failed/demonstrated',
    },
  },
  'double-release': {
    lesson: 'a repeated cancel needs a sequence with the repetition, then a read-back',
    operations: [create('A'), cancel(1), cancel(1)],
    cells: {
      response: 'passed/weakened',
      'first-step': 'passed/inconclusive',
      'target-read': 'failed/demonstrated',
      'all-read': 'failed/demonstrated',
    },
  },
  'neighbor-write': {
    lesson: 'a write to another entity needs the untouched neighbor to be asserted',
    operations: [create('A')],
    cells: {
      response: 'passed/weakened',
      'first-step': 'passed/weakened',
      'target-read': 'passed/weakened',
      'all-read': 'failed/demonstrated',
    },
  },
  'lost-update': {
    lesson: 'a lost previous change needs two consecutive changes',
    operations: [create('A'), create('A')],
    cells: {
      // Red on the second response, but the persisted effect was never observed.
      response: 'failed/inconclusive',
      'first-step': 'passed/inconclusive',
      'target-read': 'failed/demonstrated',
      'all-read': 'failed/demonstrated',
    },
  },
}

for (const defect of defects) {
  const { lesson, operations, cells } = minimal[defect]
  test(`minimal counterexample of ${defect}: ${lesson}`, () => {
    for (const proof of proofs) {
      const { baseline, contrast, verdict } = judge(defect, proof, operations)
      assert.equal(baseline.terminal.kind, 'passed', proof)
      assert.equal(`${contrast.terminal.kind}/${verdict}`, cells[proof], proof)
    }
  })

  test(`no shorter sequence exposes ${defect} in the full read-back`, () => {
    let shorter: Operation[][] = [[]]
    for (let length = 1; length < operations.length; length++) {
      shorter = shorter.flatMap((prefix) => alphabet.map((operation) => [...prefix, operation]))
      for (const candidate of shorter)
        assert.notEqual(judge(defect, 'all-read', candidate).verdict, 'demonstrated')
    }
  })

  // Shrinking is heuristic, so minimality rests on the exhaustive test above, not on this one.
  test(`generated sequences also find ${defect}`, () => {
    const found = fc.check(
      fc.property(
        sequences,
        (candidate) => judge(defect, 'all-read', candidate).verdict !== 'demonstrated',
      ),
      settings,
    )
    assert.equal(found.failed, true)
    assert.ok((found.counterexample?.[0].length ?? 0) >= operations.length)
  })
}

test('the correct model is never accused on any generated sequence', () => {
  fc.assert(
    fc.property(sequences, (operations) => {
      for (const proof of proofs) {
        const { contrast, reports, verdict } = judge('correct', proof, operations)
        assert.equal(contrast.terminal.kind, 'passed')
        assert.equal(verdict, 'inconclusive')
        for (const report of reports)
          assert.deepEqual(
            report.pairs.map((pair) => 'reason' in pair && pair.reason),
            ['effect-contrast-unproven'],
          )
      }
    }),
    settings,
  )
})

test('the full read-back demonstrates exactly when the persisted stock departs from the rule', () => {
  fc.assert(
    fc.property(sequences, fc.constantFrom(...defects), (operations, defect) => {
      const { contrast, verdict } = judge(defect, 'all-read', operations)
      const departed = contrast.events.some(
        (event) =>
          event.kind === 'observation' &&
          items.some(
            (item) =>
              event.subject.target === '/stock/' + item &&
              event.value !== referenceStock(operations, item),
          ),
      )
      assert.equal(verdict === 'demonstrated', departed)
    }),
    settings,
  )
})

test('a response can reveal unsaved stock only once a later step depends on it', () => {
  const operations = [create('A'), create('A')]
  assert.equal(run('unsaved-stock', 'response', operations.slice(0, 1)).terminal.kind, 'passed')
  assert.equal(run('unsaved-stock', 'response', operations).terminal.kind, 'failed')
})

const unobserved: [Variant, Operation[]][] = defects.map((defect) => [
  defect,
  minimal[defect].operations,
])

test('a proof that never reads the store detects no persisted effect', () => {
  for (const [defect, operations] of unobserved) {
    const { reports, verdict } = judge(defect, 'response', operations, { readBack: false })
    assert.equal(verdict, 'inconclusive', defect)
    for (const report of reports) assert.equal(report.verdict, 'inconclusive', defect)
  }
})

test('an interrupted or absent defective attempt is not a detection', () => {
  const operations = minimal['unsaved-stock'].operations
  const history = executed('all-read', operations)
  const baseline = run('correct', 'all-read', operations)
  const failed = run('unsaved-stock', 'all-read', operations)
  const interrupted = diagnose('A', history, baseline, {
    ...failed,
    events: [],
    terminal: { kind: 'interrupted', code: 'read-timeout' },
  })
  assert.equal(interrupted.verdict, 'inconclusive')
  const absent = diagnose('A', history, baseline, {
    scope: failed.scope,
    delivery: failed.delivery,
    expected: [failed.attempt],
    traces: [],
  })
  assert.equal(absent.verdict, 'inconclusive')
  assert.equal('reason' in absent && absent.reason, 'attempts-unreconciled')
})
