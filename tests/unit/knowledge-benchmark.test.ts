import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { exercises } from '../../scripts/knowledge-benchmark/cases.js'
import { collection } from '../../scripts/knowledge-benchmark/collection.js'
import {
  coverage,
  measure,
  observe,
  verifyEvidence,
} from '../../scripts/knowledge-benchmark/measure.js'
import { taskContext } from '../../src/modules/knowledge/task.js'

test('first relevant, complete evidence and abstention have different denominators', () => {
  const groups = [[3], [1], [3], [2]]
  assert.deepEqual(coverage([1, 2], groups), {
    hit1: false,
    hit5: true,
    complete3: false,
    complete5: true,
  })
  assert.equal(coverage([1, 2], [[1, 2]]).complete3, true)
  assert.equal(coverage([1, 2], [[1], [1]]).complete5, false)
  assert.equal(coverage([], []).complete5, null)
})

test('a plausible line number cannot hide a changed citation or an expired source', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'qa-proof-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const exercise = exercises.find((e) => e.id === '01')
  assert.ok(exercise)
  const view = collection(root, exercise).read()
  const { hits } = taskContext(view, 'investigate', { text: exercise.query, continuation: true })
  const first = hits[0]
  assert.ok(first?.continuation)
  assert.throws(() => verifyEvidence({ ...exercise, variant: 'expired' }, view, hits), /Expired/)
  first.continuation.digest = first.digest
  assert.throws(() => verifyEvidence(exercise, view, hits), /Mismatched/)
})

test('the development suite preserves matched hits, scope, authority and known gaps', () => {
  const before = measure()
  const after = measure(true)
  assert.equal(before.corpus, after.corpus)
  assert.equal(before.totals.cases, 12)
  assert.equal(before.totals.eligible, 11)
  assert.deepEqual(
    before.rows.map((row) => row.groups.map((group) => group[0])),
    after.rows.map((row) => row.groups.map((group) => group[0])),
  )
  const missing = (report: typeof after) =>
    report.rows.filter((r) => r.complete5 === false).map((r) => r.id)
  assert.deepEqual(missing(before), ['01', '04', '05', '06', '07'])
  assert.deepEqual(missing(after), ['04', '07'])
  for (const report of [before, after]) {
    const row = (id: string) => report.rows.find((r) => r.id === id)
    assert.deepEqual(row('07')?.authority, { key: 'confirmed', map: 'approved', plan: true })
    assert.deepEqual(row('11')?.authority, { key: 'disputed', map: 'conflict', plan: false })
    assert.equal(row('11')?.narrow, 'review-refutation')
    assert.equal(row('10')?.action, 'no-context')
    assert.equal(row('12')?.plan, 'resolve-conflict')
  }
})

test('the operator packet carries no expected decision, answer key or other tenant', () => {
  const exercise = exercises.find((e) => e.variant === 'other-tenant')
  assert.ok(exercise)
  for (const expanded of [true, false]) {
    const { result } = observe(exercise, expanded)
    assert.equal(result.hits[0]?.text, exercise.lines[0])
    assert.doesNotMatch(
      JSON.stringify(result),
      /900\.|elsewhere|foreign|"expected"|"required"|"observed"/,
    )
  }
})
