import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { save } from '../../src/core/persistence/json.js'
import { concise } from '../../src/core/presentation.js'
import { digest } from '../../src/core/shared/hash.js'
import { exportKnowledge, handoff, review, sealed } from '../../src/modules/review.js'
import { field, present, runFixture } from '../support/fixtures.js'
test('preserves evidence and removes only duplication from concise output', () => {
  const tree = { aria: 'hello' },
    r = { observations: [{ step: 1, value: tree }], finalSnapshot: tree }
  assert.deepEqual(concise(r).finalSnapshot, { sameAs: 1 })
  assert.equal(r.finalSnapshot.aria, 'hello')
})
test('the summary limits large values, preserves failures and allows exact values to be retrieved', () => {
  const large = { status: 200, body: 'x'.repeat(7000) }
  const r = {
    id: 'E7',
    status: 'failed',
    observations: [
      { step: 1, action: 'api', value: large },
      { step: 2, action: 'assert', value: { actual: true } },
      { step: 3, action: 'api', value: large },
      { step: 4, action: 'api', value: { status: 422, body: 'aviso' } },
    ],
    error: { step: 5, action: 'assert', expected: 200, actual: 422 },
    uncheckedAssertions: [6],
  }
  const view = concise(r)
  assert.deepEqual(view.passedAssertions, [2])
  const [first, duplicate, response] = present(view.observations)
  assert.equal(field(first?.value, 'read'), 'evidence E7 1')
  assert.equal(field(first?.value, 'status'), 200)
  assert.deepEqual(duplicate?.value, { sameAs: 1 })
  assert.equal(field(response?.value, 'body'), 'aviso')
  assert.deepEqual(view.error, r.error)
  assert.deepEqual(view.uncheckedAssertions, [6])
  const value = present(r.observations[0]).value
  assert.ok('body' in value)
  assert.equal(value.body.length, 7000)
})
test('the independent report excludes causes and decisions, and a later review can revoke the finding', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'qa-review'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'report.json')
  save(file, {
    id: 'blind',
    runs: [{ id: 'E1' }, { id: 'E2' }, { id: 'E3' }],
    findings: [{ id: 'F1', title: 'a', run: 'E2', steps: 'Após E1', cause: 'hidden' }],
  })
  const ctx = runFixture({
    dir,
    state: { closed: '2026-01-01T00:00:00.000Z', reportHash: digest(readFileSync(file)) },
  })
  assert.equal(field(handoff(ctx, 'F1'), 'cause'), undefined)
  assert.deepEqual(
    handoff(ctx, 'F1').evidence.map((r: { observations: string }) => r.observations),
    ['E1/result.json', 'E2/result.json'],
  )
  const decision = {
    finding: 'F1',
    reviewer: '2',
    reason: 'r',
    reproduction: 'proof',
    verdict: 'confirmed',
  }
  const input = {
    finding: 'F1',
    rule: 'a',
    source: 'b',
    applies: 'c',
    version: 'v1',
    expires: '2090-01-01',
  }
  review(ctx, decision)
  assert.equal(exportKnowledge(ctx, input).version, 'v1')
  assert.throws(() => exportKnowledge(ctx, { ...input, expires: '2000-01-01' }))
  review(ctx, { ...decision, verdict: 'refuted' })
  assert.throws(() => exportKnowledge(ctx, input))
})

test('reading a numeric version from a legacy sealed report preserves its bytes', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'qa-review'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'report.json')
  save(file, { version: 1, findings: [] })
  const original = readFileSync(file)
  const ctx = runFixture({
    dir,
    state: { closed: '2026-01-01T00:00:00.000Z', reportHash: digest(original) },
  })
  assert.equal(sealed(ctx).version, '1')
  assert.deepEqual(readFileSync(file), original)
})
