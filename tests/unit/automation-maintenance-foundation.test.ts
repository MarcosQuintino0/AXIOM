import assert from 'node:assert/strict'
import { test } from 'node:test'

import { convertApiCapture } from '../../src/modules/automation/api/capture/index.js'
import { automationCommand } from '../../src/modules/automation/index.js'
import type { EvidenceRun, ProofState } from '../../src/modules/automation/maintenance/model.js'
import { assessCurrent, assessRequirement } from '../../src/modules/automation/maintenance/proof.js'
import { loadMaintenance } from '../../src/modules/automation/maintenance/request.js'
import {
  parseApprovals,
  parseRequirements,
} from '../../src/modules/automation/maintenance/requirements.js'
import {
  compareText,
  viewProof,
  viewRequirement,
} from '../../src/modules/automation/maintenance/view.js'
import {
  allPhases,
  capture,
  CASE,
  type CaseRun,
  catalog,
  match,
  mismatch,
  requirement,
  requirements,
  rule,
  workspace,
} from '../support/maintenance-fixtures.js'

function runOf(cases: CaseRun[], freshness: EvidenceRun['freshness'] = 'current'): EvidenceRun {
  const { plan, report } = capture(cases)
  const { batch, attempts } = convertApiCapture({ ...plan, report })
  return {
    id: 'atual',
    batch,
    attempts: attempts.map(({ checkpoints, ...item }) => ({ ...item, readings: checkpoints })),
    foreignAttempts: 0,
    freshness,
  }
}

function required(extra: object = {}) {
  const [item] = parseRequirements(requirements([requirement(extra)])).requirements
  assert.ok(item)
  return item
}

const subject = (field: string, stage: 'api' | 'persistence' = 'persistence') => ({
  subject: { stage, target: 'reserva', field },
})

test('proves a requirement only through the declared comparison', () => {
  const table: [string, object, CaseRun, ProofState, string][] = [
    ['confirmed', {}, { readings: [match()] }, 'proven', 'confirmed'],
    ['product failure', {}, { readings: [mismatch()] }, 'failed', 'comparison-failed'],
    ['other field', {}, { readings: [match(subject('total'))] }, 'missing', 'comparison-not-found'],
    [
      'other stage',
      {},
      { readings: [match(subject('status', 'api'))] },
      'missing',
      'comparison-not-found',
    ],
    ['repetition', { times: 2 }, { readings: [match()] }, 'missing', 'fewer-comparisons'],
    ['repeated', { times: 2 }, { readings: [match(), match()] }, 'proven', 'confirmed'],
    ['criterion', { criterion: 'OUTRO' }, { readings: [match()] }, 'doubtful', 'criterion-differs'],
    ['entity', { entity: 'outra' }, { readings: [match()] }, 'doubtful', 'entity-unproven'],
    ['literal', { expected: 'paga' }, { readings: [match()] }, 'doubtful', 'expectation-differs'],
    [
      'type',
      { expected: '1' },
      { readings: [match({ expected: 1 })] },
      'doubtful',
      'expectation-differs',
    ],
    ['no phase', {}, { readings: [match()], phases: [] }, 'doubtful', 'phase-not-recorded'],
    [
      'stopped elsewhere',
      { field: 'total' },
      { readings: [mismatch()] },
      'doubtful',
      'stopped-elsewhere',
    ],
    [
      'skipped',
      {},
      { readings: [], native: { status: 'skipped', packets: [] } },
      'not-executed',
      'attempt-skipped',
    ],
  ]
  for (const [name, extra, run, state, reason] of table) {
    const result = assessRequirement(required(extra), runOf([run]))
    assert.deepEqual([result.state, result.reason], [state, reason], name)
  }
})

test('keeps an entity mismatch and an unconfirmed failure in doubt', () => {
  const entity = { alias: 'reserva', field: 'id', actual: 'r-2', expected: 'r-1' }
  const other = runOf([
    {
      readings: [
        {
          criterion: 'RES-01',
          ...subject('status'),
          expected: 'cancelada',
          entity,
          outcome: 'entity-mismatch',
        },
      ],
      native: { assertionToken: null },
    },
  ])
  assert.equal(assessRequirement(required(), other).reason, 'entity-mismatch')
  const unconfirmed = runOf([{ readings: [mismatch()], native: { assertionToken: null } }])
  assert.equal(assessRequirement(required(), unconfirmed).reason, 'unconfirmed-failure')
})

test('gives no credit without a run, a plan, a report or the same revision', () => {
  const item = required()
  const good = runOf([{ readings: [match()] }])
  assert.equal(assessRequirement(item, undefined).reason, 'no-evidence-informed')
  assert.equal(assessRequirement(required({ case: 'OUTRO' }), good).reason, 'case-not-planned')
  assert.equal(assessRequirement(item, { ...good, attempts: [] }).reason, 'attempt-not-reported')
  const twice = { ...good, attempts: [...good.attempts, ...good.attempts] }
  assert.equal(assessRequirement(item, twice).reason, 'attempt-repeated')
  const old = runOf([{ readings: [match()] }], 'other-revision')
  assert.equal(assessCurrent(item, old).reason, 'evidence-of-other-revision')
  assert.equal(assessCurrent(item, good).state, 'proven')
})

test('treats attempts that disagree as doubtful', () => {
  const good = runOf([{ readings: [match()] }])
  const bad = runOf([{ readings: [mismatch()] }])
  const retry = { run: 'run-1', caseId: CASE, repeat: 0, retry: 1 }
  const [failed] = bad.attempts
  assert.ok(failed)
  const mixed: EvidenceRun = {
    ...good,
    batch: { ...good.batch, expected: [...good.batch.expected, retry] },
    attempts: [...good.attempts, { ...failed, attempt: retry }],
  }
  assert.equal(assessRequirement(required(), mixed).reason, 'unstable-attempts')
})

test('shows a requirement without its expected value', () => {
  const proof = assessRequirement(required(), runOf([{ readings: [match()] }]))
  const text = JSON.stringify(viewProof(proof))
  assert.doesNotMatch(text, /cancelada|r-1/u)
  const types = ['x', 1, true, null].map(
    (expected) => viewRequirement(required({ expected })).expectedType,
  )
  assert.deepEqual(types, ['text', 'number', 'boolean', 'null'])
  assert.deepEqual(['b', 'a', 'a'].sort(compareText), ['a', 'a', 'b'])
})

test('loads the native report and the saved conversion as the same evidence', async (t) => {
  const { root, save, saveRun, request } = workspace(t)
  const { plan, report } = capture([{ readings: [match()] }])
  const converted = convertApiCapture({ ...plan, report })
  const under = { delivery: 'v1', testRevision: 'suite-1' }
  const load = (normalized: unknown) => {
    const source = { id: 'salva', normalized: save('qa/salva.json', normalized) }
    const evidence = [saveRun('atual', { plan, report }), source]
    return loadMaintenance(root, request({ evidence, under }))
  }
  const context = await load(converted)
  const native = context.evidence.get('atual')
  const saved = context.evidence.get('salva')
  assert.deepEqual(saved?.attempts, native?.attempts)
  assert.equal(context.current?.freshness, 'current')
  assert.deepEqual(context.findings, [])
  const [attempt] = converted.attempts
  assert.ok(attempt)
  await assert.rejects(
    load({ ...converted, attempts: [{ ...attempt, checkpoints: [match(), match()] }] }),
    /checkpoints differ/u,
  )
  await assert.rejects(load({ ...converted, attempts: [] }), /attempts differ/u)
  await assert.rejects(
    load({ ...converted, attempts: [{ ...attempt, extra: 1 }] }),
    /Invalid normalized capture attempt/u,
  )
  await assert.rejects(load({ ...converted, batch: {} }), /Invalid normalized capture batch/u)
})

test('reports stale requirements and refuses unknown rules', async (t) => {
  const { root, save, request } = workspace(t)
  const path = request({ under: { delivery: 'v2', testRevision: 'suite-1' } })
  save('suite/docs/regras.json', catalog([rule({ source: { title: 'Contrato', revision: '4' } })]))
  save('suite/docs/requisitos.json', requirements([requirement({ case: 'OUTRO' })]))
  const context = await loadMaintenance(root, path)
  assert.deepEqual(
    context.findings.map(({ code }) => code),
    ['stale-requirement', 'case-outside-rule'],
  )
  assert.equal(context.current?.freshness, 'other-revision')
  save('suite/docs/requisitos.json', requirements([requirement({ rule: 'NADA' })]))
  await assert.rejects(loadMaintenance(root, path), /not in the catalog/u)
})

test('loads the optional sections of a request', async (t) => {
  const { root, save, saveRun, request } = workspace(t)
  save('suite/docs/regras.json', catalog())
  const operation = { id: 'cancelar', method: 'POST', risk: 'high', traits: ['writes'], rules: [] }
  const approval = {
    requirement: 'RES-01-A',
    kind: 'removed',
    reviewer: 'Bia',
    reason: 'Regra retirada',
    revision: '4',
  }
  const run = capture([{ readings: [match()], phases: allPhases }])
  const context = await loadMaintenance(
    root,
    request({
      specRoot: 'tests',
      operations: save('qa/operacoes.json', { schema: 1, operations: [operation] }),
      approvals: save('qa/aprovacoes.json', { schema: 1, approvals: [approval] }),
      evidence: ['atual', 'anterior', 'controle'].map((id) => saveRun(id, run)),
      baseline: {
        evidence: 'anterior',
        requirements: save('qa/requisitos-anterior.json', requirements()),
        rules: save('qa/regras-anterior.json', catalog()),
      },
      contract: { before: 'qa/a.json', after: 'qa/b.json' },
      trials: [
        { requirement: 'RES-01-A', correct: 'atual', defective: 'anterior', control: 'controle' },
      ],
      history: ['anterior', 'atual'],
      changedFiles: ['src/clientes/reservas/cancelar.ts'],
    }),
  )
  assert.equal(context.baseline?.rules?.length, 1)
  assert.equal(context.operations[0]?.id, 'cancelar')
  assert.deepEqual(context.approvals, [approval])
  assert.equal(context.request.trials[0]?.control, 'controle')
})

test('refuses inconsistent requests', async (t) => {
  const { root, save, saveRun, request } = workspace(t)
  const run = saveRun('atual', capture([{ readings: [match()] }]))
  const trial = { requirement: 'RES-01-A', correct: 'atual', defective: 'atual' }
  const invalid: [object, RegExp][] = [
    [{ extra: 1 }, /unknown field/u],
    [{ schema: 2 }, /schema must be 1/u],
    [{ current: 'nada' }, /undeclared evidence: nada/u],
    [{ evidence: [run, run] }, /repeats an ID/u],
    [{ history: ['atual', 'atual'] }, /history repeats/u],
    [{ catalog: 'qa/mapa.json' }, /catalog requires inventory/u],
    [{ trials: [trial] }, /same evidence twice/u],
    [{ evidence: [{ id: 'atual' }] }, /requires plan with report/u],
    [{ evidence: [{ ...run, normalized: 'qa/x.json' }] }, /requires plan with report/u],
    [{ evidence: [{ id: 'atual', plan: 'qa/x.json' }] }, /requires plan with report/u],
    [{ rules: '../regras.json' }, /relative path/u],
  ]
  for (const [extra, message] of invalid)
    await assert.rejects(loadMaintenance(root, request(extra)), message)
  save('qa/duas.json', '{"schema":1,"schema":1}')
  await assert.rejects(loadMaintenance(root, 'qa/duas.json'), /Repeated/u)
})

test('refuses malformed requirements and approvals', () => {
  const transition = {
    id: 'T',
    rule: 'RES-01',
    revision: '3',
    case: CASE,
    target: 'reserva',
    field: 'status',
    entity: 'reserva',
    sequence: ['paga', 'cancelada'],
  }
  assert.equal(
    parseRequirements(requirements([], { transitions: [transition] })).transitions.length,
    1,
  )
  const states = (sequence: unknown[]) =>
    requirements([], { transitions: [{ ...transition, sequence }] })
  const invalid: [unknown, RegExp][] = [
    [requirements([requirement(), requirement()]), /repeats the ID/u],
    [requirements([requirement({ times: 0 })]), /integer from 1/u],
    [requirements([requirement({ mandatory: 'sim' })]), /must be a boolean/u],
    [requirements([requirement({ expected: [] })]), /must be text/u],
    [requirements([requirement({ case: '-' })]), /valid case ID/u],
    [requirements([requirement({ step: 'antes' })]), /must be one of/u],
    [requirements([], { operations: [{ id: 'x', endpoint: '/x' }] }), /GET \/path/u],
    [states(['paga']), /at least two/u],
    [states(['paga', 'paga']), /same state in a row/u],
    [{ ...requirements(), schema: 2 }, /schema must be 1/u],
  ]
  for (const [value, message] of invalid) assert.throws(() => parseRequirements(value), message)
  const approval = {
    requirement: 'A',
    kind: 'removed',
    reviewer: 'Bia',
    reason: 'x',
    revision: '1',
  }
  assert.throws(
    () => parseApprovals({ schema: 1, approvals: [approval, approval] }),
    /repeat a decision/u,
  )
  assert.throws(() => parseApprovals({ schema: 2, approvals: [] }), /schema must be 1/u)
})

test('refuses wrong usage', async (t) => {
  const { root, request } = workspace(t)
  const path = request()
  for (const args of [[], ['outro', path], ['proofs'], ['proofs', path, 'a=b']])
    await assert.rejects(
      automationCommand(root, ['maintenance', ...args]),
      /automation maintenance/u,
    )
})
