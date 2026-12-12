import test from 'node:test'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readFileSync, mkdtempSync, rmSync } from 'node:fs'
import { save, digest } from '../src/core/store.mjs'
import { concise } from '../src/core/presentation.mjs'
import { review, handoff, exportKnowledge } from '../src/modules/review.mjs'
test('preserva evidência e remove só a duplicação da saída curta', () => {
  const tree = { aria: 'hello' },
    r = { observations: [{ step: 1, value: tree }], finalSnapshot: tree }
  assert.deepEqual(concise(r).finalSnapshot, { sameAs: 1 })
  assert.equal(r.finalSnapshot.aria, 'hello')
})
test('relato independente exclui causa e decisões. Uma revisão posterior pode revogar o achado', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'qa-review'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'report.json')
  save(file, {
    id: 'blind',
    runs: [{ id: 'E1' }, { id: 'E2' }, { id: 'E3' }],
    findings: [{ id: 'F1', title: 'a', run: 'E2', steps: 'Após E1', cause: 'hidden' }],
  })
  const ctx = { dir, state: { closed: true, reportHash: digest(readFileSync(file)) } }
  assert.equal(handoff(ctx, 'F1').cause, undefined)
  assert.deepEqual(
    handoff(ctx, 'F1').evidence.map((r) => r.observations),
    ['E1/result.json', 'E2/result.json'],
  )
  const decision = { finding: 'F1', reviewer: '2', reason: 'r', reproduction: 'proof', verdict: 'confirmed' }
  const input = { finding: 'F1', rule: 'a', source: 'b', applies: 'c', version: 'v1', expires: '2090-01-01' }
  review(ctx, decision)
  assert.equal(exportKnowledge(ctx, input).version, 'v1')
  assert.throws(() => exportKnowledge(ctx, { ...input, expires: '2000-01-01' }))
  review(ctx, { ...decision, verdict: 'refuted' })
  assert.throws(() => exportKnowledge(ctx, input))
})
