import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { apiCommand } from '../../src/modules/automation/api/index.js'
import { assessPortability } from '../../src/modules/automation/api/portability.js'

const products = [
  {
    id: 'orders',
    families: [{ id: 'triple', effect: 'priority', required: ['status', 'priority'] }],
  },
]
const base = { schema: 1, products, generations: ['one'] }
function at<T>(rows: T[], index: number): T {
  const item = rows[index]
  assert.ok(item !== undefined)
  return item
}

function sample() {
  return {
    product: 'orders',
    family: 'triple',
    generation: 'one',
    source: 'code',
    discovery: 'exact',
    runs: ['reference', 'defect', 'control'].map((side) => ({
      id: side,
      side,
      revision: 'b'.repeat(64),
      clean: true,
      technical: false,
      checks: [
        { id: 'status', passed: true },
        { id: 'priority', passed: side !== 'defect' },
      ],
    })),
  }
}

function score(...trials: unknown[]) {
  return assessPortability({ ...base, trials })
}

test('preserves missing opportunities, groups and exact discovery separately', () => {
  const trial = sample()
  const result = score(trial)
  assert.equal(result.acceptance, 'not-granted')
  assert.equal(result.expected, 2)
  assert.equal(result.received, 1)
  assert.equal(at(result.groups, 0).outcomes.incomplete, 1)
  assert.equal(at(result.groups, 1).detectedWithExactDiscovery, 1)
  trial.discovery = 'partial'
  assert.equal(at(score(trial).groups, 1).detectedWithExactDiscovery, 0)
  assert.equal(at(score(trial).groups, 1).outcomes.detected, 1)
  assert.equal(at(at(score().groups, 1).observations, 0).discovery, 'missing')
})

test('diagnoses the failed comparison and both correct controls', () => {
  const trial = sample()
  const outcome = () => at(at(score(trial).groups, 1).observations, 0).outcome
  at(at(trial.runs, 1).checks, 1).passed = true
  assert.equal(outcome(), 'missed')
  at(at(trial.runs, 1).checks, 0).passed = false
  assert.equal(outcome(), 'wrong-effect')
  at(at(trial.runs, 2).checks, 0).passed = false
  assert.equal(outcome(), 'false-positive')
  at(at(trial.runs, 2).checks, 0).passed = true
  at(at(trial.runs, 0).checks, 1).passed = false
  assert.equal(outcome(), 'false-positive')
})

test('a red check cannot hide a technical issue, missing side, drift or residue', () => {
  const trial = sample()
  function incomplete() {
    assert.equal(at(score(trial).groups, 1).outcomes.incomplete, 1)
  }
  at(trial.runs, 1).technical = true
  incomplete()
  at(trial.runs, 1).technical = false
  at(trial.runs, 0).clean = false
  incomplete()
  at(trial.runs, 0).clean = true
  at(trial.runs, 2).revision = 'a'.repeat(64)
  incomplete()
  at(trial.runs, 2).revision = at(trial.runs, 0).revision
  at(at(trial.runs, 2).checks, 1).id = 'other'
  incomplete()
  at(trial.runs, 2).checks.pop()
  incomplete()
  trial.runs.pop()
  incomplete()
  trial.runs.pop()
  incomplete()
})

test('rejects ambiguous, unknown and recycled evidence', () => {
  const trial = sample()
  assert.throws(() => score({ ...trial, product: 'unknown' }), /outside/)
  assert.throws(() => score({ ...trial, source: 'both' }), /source/)
  assert.throws(() => score({ ...trial, raw: 'body' }), /unknown field/)
  assert.throws(() => score(trial, trial), /Duplicate pilot opportunity/)
  assert.throws(() => score(trial, { ...trial, source: 'openapi' }), /Duplicate pilot run/)
  assert.throws(
    () => score({ ...trial, runs: [at(trial.runs, 0), at(trial.runs, 0)] }),
    /Duplicate trial side/,
  )
  at(at(trial.runs, 1).checks, 0).id = 'priority'
  assert.throws(() => score(trial), /Duplicate comparison/)
  at(trial.runs, 0).revision = 'not-a-digest'
  assert.throws(() => score(trial), /frozen/)
  assert.throws(
    () => assessPortability({ ...base, trials: [], generations: ['one', 'one'] }),
    /Duplicate generation/,
  )
  assert.throws(() => assessPortability({ ...base, trials: [], products: [] }), /Empty/)
  const family = { ...at(at(products, 0).families, 0), required: ['status'] }
  assert.throws(
    () => assessPortability({ ...base, trials: [], products: [{ id: 'abc', families: [family] }] }),
    /effect/,
  )
})

test('portability command reads strict local input and rejects extra arguments', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'pilot-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await writeFile(join(root, 'input.json'), JSON.stringify({ ...base, trials: [sample()] }))
  assert.deepEqual(await apiCommand(root, ['portability', 'input.json']), score(sample()))
  await assert.rejects(apiCommand(root, ['portability', 'input.json', 'extra']), /Expected/)
})
