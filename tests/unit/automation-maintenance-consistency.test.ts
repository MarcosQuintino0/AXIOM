import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import { convertApiCapture } from '../../src/modules/automation/api/capture/index.js'
import type { Reading } from '../../src/modules/automation/api/capture/runner/api-capture-model.js'
import { automationCommand } from '../../src/modules/automation/index.js'
import { reportProofs } from '../../src/modules/automation/maintenance/compare/index.js'
import { assessTrial } from '../../src/modules/automation/maintenance/efficacy/trials.js'
import type { EvidenceRun } from '../../src/modules/automation/maintenance/model.js'
import { assessRequirement } from '../../src/modules/automation/maintenance/proof.js'
import { loadMaintenance } from '../../src/modules/automation/maintenance/request.js'
import { parseRequirements } from '../../src/modules/automation/maintenance/requirements.js'
import {
  capture,
  CASE,
  type CaseRun,
  match,
  mismatch,
  requirement,
  requirements,
  workspace,
} from '../support/maintenance-fixtures.js'

const OTHER = 'RES-02-OUTRO'
const AMBIGUOUS = /RES-01-A and RES-01-B .*own criterion/u

const pair = (first: object = {}, second: object = {}) => [
  requirement(first),
  requirement({ id: 'RES-01-B', ...second }),
]
const parse = (items: object[]) => parseRequirements(requirements(items))

const DIFFERENCES: [string, object, object][] = [
  ['condition', {}, { condition: 'reserva pendente' }],
  ['operation', {}, { operation: 'expirar' }],
  ['step', {}, { step: 'action' }],
  ['rule', { criterion: 'RES-01' }, { rule: 'RES-02', criterion: 'RES-01' }],
  ['declared entity first', {}, { entity: undefined }],
  ['omitted entity first', { entity: undefined }, {}],
]

interface Setup {
  items?: object[]
  readings?: Reading[]
  baseline?: object[]
}

function prepare(t: TestContext, { items, readings = [match()], baseline }: Setup) {
  const { root, save, saveRun, request } = workspace(t)
  if (items) save('suite/docs/requisitos.json', requirements(items))
  if (baseline) save('suite/docs/base.json', requirements(baseline))
  const path = request({
    // Another ID than the fixture's own run, which `request` writes again over 'atual'.
    evidence: [saveRun('medida', capture([{ readings }]))],
    current: 'medida',
    ...(baseline && { baseline: { evidence: 'medida', requirements: 'suite/docs/base.json' } }),
  })
  return { root, path }
}

test('refuses requirements of distinct places or entity scopes over one comparison', () => {
  for (const [name, first, second] of DIFFERENCES)
    assert.throws(() => parse(pair(first, second)), AMBIGUOUS, name)
})

test('refuses the ambiguity whether the run has one reading or two', async (t) => {
  for (const readings of [[match()], [match(), match()]])
    for (const [name, first, second] of DIFFERENCES.slice(0, 3)) {
      const { root, path } = prepare(t, { items: pair(first, second), readings })
      await assert.rejects(loadMaintenance(root, path), AMBIGUOUS, name)
    }
})

test('refuses two baseline conditions moved into one case', async (t) => {
  const conditions = { condition: 'reserva pendente' }
  const { root, path } = prepare(t, {
    baseline: pair({}, { ...conditions, case: OTHER }),
    items: pair({}, conditions),
  })
  await assert.rejects(loadMaintenance(root, path), AMBIGUOUS)
})

test('refuses an ambiguous file in every operation and in the baseline', async (t) => {
  const ambiguous = pair({}, { condition: 'reserva pendente' })
  for (const setup of [{ items: ambiguous }, { baseline: ambiguous }]) {
    const { root, path } = prepare(t, setup)
    await assert.rejects(loadMaintenance(root, path), AMBIGUOUS)
    for (const operation of ['proofs', 'map', 'efficacy'])
      await assert.rejects(
        async () => automationCommand(root, ['maintenance', operation, path]),
        AMBIGUOUS,
        operation,
      )
  }
})

test('never puts the expected value in the refusal', () => {
  const secret = { expected: 'segredo' }
  assert.throws(
    () => parse(pair(secret, { ...secret, condition: 'outra' })),
    (error: Error) => AMBIGUOUS.test(error.message) && !error.message.includes('segredo'),
  )
})

test('preserves both conditions when each has its own criterion', async (t) => {
  const items = pair(
    { criterion: 'RES-01 paga' },
    { criterion: 'RES-01 pendente', condition: 'reserva pendente' },
  )
  const readings = [match({ criterion: 'RES-01 paga' }), match({ criterion: 'RES-01 pendente' })]
  const { root, path } = prepare(t, { items, baseline: items, readings })
  const report = reportProofs(await loadMaintenance(root, path))
  assert.deepEqual(
    report.comparison?.changes.map(({ state }) => state),
    ['preserved', 'preserved'],
  )
})

test('accepts requirements that read different comparisons', () => {
  const other = { condition: 'reserva pendente' }
  const table: [string, object, object][] = [
    ['case', {}, { case: OTHER }],
    ['field', {}, { field: 'total' }],
    ['stage', {}, { stage: 'api' }],
    ['expected', {}, { expected: 'paga' }],
    ['expected type', { expected: '1' }, { expected: 1 }],
    ['named entities', {}, { entity: 'outra' }],
  ]
  for (const [name, first, second] of table)
    assert.equal(parse(pair(first, { ...other, ...second })).requirements.length, 2, name)
})

test('accepts equivalent duplicates, which the budgets already handle', () => {
  const table: [object, object][] = [
    [{}, {}],
    [{}, { times: 2, mandatory: false }],
    [{ entity: undefined }, { entity: undefined }],
  ]
  for (const [first, second] of table)
    assert.equal(parse(pair(first, second)).requirements.length, 2)
})

function runOf(cases: CaseRun[], extraCase?: string): EvidenceRun {
  const { plan, report } = capture(cases)
  const { batch, attempts } = convertApiCapture({ ...plan, report })
  const read = attempts.map(({ checkpoints, ...item }) => ({ ...item, readings: checkpoints }))
  const [first] = read
  assert.ok(first)
  // An unplanned retry, listed twice, of the given case.
  const extra = { ...first, attempt: { ...first.attempt, caseId: extraCase ?? '', retry: 1 } }
  return {
    id: 'atual',
    batch,
    attempts: extraCase ? [...read, extra, extra] : read,
    foreignAttempts: 0,
    freshness: 'current',
  }
}

test('denies credit when the case has an unplanned retry', () => {
  const [item] = parse([requirement()]).requirements
  assert.ok(item)
  const proof = assessRequirement(item, runOf([{ readings: [match()] }], CASE))
  assert.equal(proof.state, 'doubtful')
  assert.equal(proof.reason, 'attempts-unreconciled')
  assert.deepEqual(
    proof.attempts.map(({ attempt, state, matches }) => [attempt.retry, state, matches]),
    [
      [0, 'proven', 1],
      [1, 'doubtful', 0],
    ],
  )
})

test('ignores an extra attempt of another case', () => {
  const [item] = parse([requirement()]).requirements
  assert.ok(item)
  const proof = assessRequirement(item, runOf([{ readings: [match()] }], OTHER))
  assert.equal(proof.state, 'proven')
  assert.equal(proof.attempts.length, 1)
})

test('gives no control credit to a trial with an unplanned retry', async (t) => {
  const { root, path } = prepare(t, {})
  const context = await loadMaintenance(root, path)
  const correct = runOf([{ readings: [match()] }])
  const defective = runOf([{ readings: [mismatch()] }])
  const control = runOf([{ readings: [match()] }], CASE)
  const evidence = new Map([
    ['correct', correct],
    ['defective', { ...defective, batch: { ...defective.batch, delivery: 'v0' } }],
    ['control', { ...control, batch: { ...control.batch, delivery: 'v2' } }],
  ])
  const view = assessTrial(
    { ...context, evidence },
    { requirement: 'RES-01-A', correct: 'correct', defective: 'defective', control: 'control' },
  )
  assert.equal(view.falsePositiveControl, 'pending')
  assert.notEqual(view.state, 'demonstrated')
})
