import assert from 'node:assert/strict'
import test from 'node:test'

import { assessWorkflow } from '../../src/modules/automation/api/workflow/index.js'

const startedAt = '2026-12-16T12:00:00.000Z'
const at = '2026-12-16T12:01:00.000Z'

function mission() {
  return {
    id: 'pedidos',
    objective: 'Confirmar que o cancelamento devolve uma reserva uma única vez',
    environment: 'qa-local-sintetico',
    operations: ['cancelOrder'],
    sources: [
      { id: 'regra', kind: 'approved_rule', reference: 'PED-7@2' },
      { id: 'observacao', kind: 'measurement', reference: 'evidencias/ambiente.txt' },
      { id: 'implementacao', kind: 'implementation', reference: 'src/cancel.ts@abcdef' },
    ],
    actors: {
      planner: 'a',
      critic: 'b',
      author: 'c',
      reviewer: 'd',
      owner: 'qa',
      adjudicator: 'e',
    },
    startedAt,
    budget: { maxEvents: 30, maxWorkUnits: 60, maxElapsedMs: 3600000, maxReturnsPerStageItem: 2 },
  }
}

function journal(...events: object[]) {
  return { schemaVersion: 1, mission: mission(), events }
}

function event(id: string, actor: string, payload: object) {
  return { id, missionId: 'pedidos', actor, at, units: 1, ...payload }
}

const selected = {
  id: 'P02',
  operationId: 'cancelOrder',
  effectId: 'restore',
  condition: 'Estoque 9 com uma unidade reservada para o pedido',
  risk: 'high',
  evidence: 'GET independente de estoque',
  fault: 'O cancelamento pode devolver o estoque duas vezes',
  sourceRefs: ['regra', 'observacao'],
  expected: 'Estoque final 10 após dois cancelamentos',
  candidateIds: ['a1', 'b1'],
  decision: 'automate',
  reason: 'Distingue duplicidade de devolução, além do sucesso de HTTP',
  criterion: { id: 'C4', revision: '3' },
  ruleRevision: '2',
  basis: 'regra',
}

function candidate(id: string, expected = selected.expected) {
  return {
    id,
    operationId: selected.operationId,
    effectId: selected.effectId,
    condition: selected.condition,
    risk: selected.risk,
    evidence: selected.evidence,
    fault: selected.fault,
    sourceRefs: selected.sourceRefs,
    expected,
  }
}

const planner = event('analysis-a', 'a', {
  type: 'analysis',
  context: 'isolated-a',
  candidates: [candidate('a1')],
})
const critic = event('analysis-b', 'b', {
  type: 'analysis',
  context: 'isolated-b',
  candidates: [candidate('b1')],
})

function plan(revision = 1, cases = [selected], addresses: string[] = []) {
  return event('plan-' + revision, 'a', {
    type: 'reconcile',
    revision,
    reason: 'Fixar o efeito com releitura real',
    cases,
    addresses,
  })
}

function approve(item = selected, revision = 1) {
  return event('approve-' + item.id + '-' + revision, 'b', {
    type: 'plan_review',
    caseId: item.id,
    caseRevision: revision,
    verdict: 'approve',
    expected: item.expected,
    basis: item.basis,
    rationale: 'Devolução repõe uma unidade uma vez: 9 + 1 = 10',
  })
}

function start(index = 1, specRevision = 'git-' + index, revision = 1) {
  return event('start-' + index, 'c', {
    type: 'start_attempt',
    caseId: selected.id,
    caseRevision: revision,
    attemptId: 'run-' + index,
    specRef: 'tests/pedidos/cancelar.spec.ts',
    specRevision,
  })
}

function receipt(index = 1, outcome = 'recorded') {
  return event('receipt-' + index, 'c', {
    type: 'record_attempt',
    attemptId: 'run-' + index,
    outcome,
    evidence: 'artifacts/' + index + '/terminal.json',
  })
}

function acceptance(index = 1) {
  return event('proof-' + index, 'd', {
    type: 'proof_review',
    attemptId: 'run-' + index,
    verdict: 'accept',
    rationale: 'A comparação independente distingue a falha e isolou um pedido',
    evidence: 'artifacts/' + index + '/review.json',
  })
}

const issue = {
  key: 'leitura-ambigua',
  detail: 'A releitura pode usar o retorno do POST',
  evidence: 'artifacts/review.txt',
  closeWhen: 'A prova precisa mostrar nova requisição GET com o ID criado',
}

function critique(index: number, verdict = 'implementation', key = issue.key) {
  return event('proof-' + index, 'd', {
    type: 'proof_review',
    attemptId: 'run-' + index,
    verdict,
    issue: { ...issue, key },
  })
}

function resolve(id: string, actor: string, issueId: string, extra?: object) {
  return event(id, actor, {
    type: 'resolve',
    caseId: selected.id,
    issueId,
    disposition: 'reopen',
    reason: 'A evidência do responsável permite nova revisão',
    evidence: 'evidencias/resolucao.txt',
    ...extra,
  })
}

function ready() {
  return [planner, critic, plan(), approve()]
}

test('waits for both sealed reports without exposing one report to the other actor', () => {
  const state = assessWorkflow(journal(planner))
  assert.deepEqual(state.next, { action: 'collect_analyses', actors: ['b'], caseIds: [] })
  assert.deepEqual(state.history, [])
  assert.throws(() => assessWorkflow(journal(planner, plan())), /two sealed analyses/)
  assert.throws(
    () => assessWorkflow(journal(planner, { ...critic, context: 'isolated-a' })),
    /distinct context references/,
  )
})

test('reconciles both independent candidates and freezes only after independent review', () => {
  const before = assessWorkflow(journal(planner, critic, plan()))
  assert.equal(before.plan?.frozenRevision, null)
  assert.deepEqual(before.next, { action: 'review_plan', actors: ['b'], caseIds: ['P02'] })
  assert.throws(() => assessWorkflow(journal(planner, critic, plan(), start())), /frozen, approved/)
  assert.throws(
    () => assessWorkflow(journal(planner, critic, plan(), { ...approve(), actor: 'a' })),
    /actor assigned to critic/,
  )
  const after = assessWorkflow(journal(...ready()))
  assert.equal(after.plan?.frozenRevision, 1)
  assert.deepEqual(after.next, { action: 'author_proof', actors: ['c'], caseIds: ['P02'] })
})

test('rejects missing candidates, duplicate allocations, off-scope operations and promoted measurements', () => {
  assert.throws(
    () =>
      assessWorkflow(journal(planner, critic, plan(1, [{ ...selected, candidateIds: ['a1'] }]))),
    /account for every proposal/,
  )
  assert.throws(
    () =>
      assessWorkflow(
        journal(
          planner,
          critic,
          plan(1, [selected, { ...selected, id: 'other', condition: 'other' }]),
        ),
      ),
    /more than one plan case/,
  )
  assert.throws(
    () =>
      assessWorkflow(
        journal(planner, critic, plan(1, [{ ...selected, operationId: 'shipOrder' }])),
      ),
    /outside the mission/,
  )
  assert.throws(
    () => assessWorkflow(journal(planner, critic, plan(1, [{ ...selected, basis: 'observacao' }]))),
    /approved rule basis/,
  )
})

test('distinguishes independent rule anchors from aliases of measured evidence', () => {
  const input = journal(planner, critic, plan())
  const alias = './regras/pedidos.md#cancelamento'
  input.mission.sources = [
    { id: 'regra', kind: 'approved_rule', reference: 'regras/pedidos.md#cancelamento' },
    { id: 'observacao', kind: 'measurement', reference: alias },
  ]
  assert.throws(() => assessWorkflow(input), /independent rule basis/)
  input.mission.sources[1] = {
    id: 'observacao',
    kind: 'measurement',
    reference: './regras/pedidos.md#observacao',
  }
  assert.doesNotThrow(() => assessWorkflow(input))
})

test('routes an independent conflict to the owner and applies the ruling at a new revision', () => {
  const otherPlan = { ...planner, candidates: [candidate('a1', 'Estoque final 11')] }
  assert.throws(
    () => assessWorkflow(journal(otherPlan, critic, plan(), approve())),
    /rule disagreement to the rule owner/,
  )
  const conflicting = { ...critic, candidates: [candidate('b1', 'Estoque final 11')] }
  assert.throws(
    () => assessWorkflow(journal(planner, conflicting, plan(), approve())),
    /rule disagreement to the rule owner/,
  )
  const review = event('conflict', 'b', {
    type: 'plan_review',
    verdict: 'rule_conflict',
    caseId: 'P02',
    caseRevision: 1,
    issue,
  })
  const paused = [planner, conflicting, plan(), review]
  assert.equal(assessWorkflow(journal(...paused)).next.action, 'resolve_rule')
  assert.throws(
    () => assessWorkflow(journal(...paused, resolve('ruling', 'qa', 'conflict'))),
    /owner ruling/,
  )
  const answer = resolve('ruling', 'qa', 'conflict', {
    ruling: { expected: selected.expected, ruleRevision: '3' },
  })
  assert.throws(
    () =>
      assessWorkflow(
        journal(
          ...paused,
          answer,
          plan(2, [{ ...selected, reason: 'Regra revista' }], ['conflict']),
        ),
      ),
    /owner ruling/,
  )
  const revised = {
    ...selected,
    basis: 'ruling',
    ruleRevision: '3',
    sourceRefs: ['regra', 'ruling'],
  }
  const history = [...paused, answer, plan(2, [revised], ['conflict'])]
  assert.throws(() => assessWorkflow(journal(...history, approve())), /stale case revision/)
  const result = assessWorkflow(journal(...history, approve(revised, 2)))
  assert.equal(result.plan?.frozenRevision, 2)
  assert.equal(result.next.action, 'author_proof')
  assert.equal(result.history.filter(({ type }) => type === 'reconcile').length, 2)
})

test('replays an open attempt without recommending another execution and retains a separate review', () => {
  const events = [...ready(), start()]
  const interrupted = assessWorkflow(journal(...events))
  assert.deepEqual(interrupted.next, {
    action: 'record_attempt',
    actors: ['c'],
    caseIds: ['P02'],
    attemptIds: ['run-1'],
  })
  assert.throws(() => assessWorkflow(journal(...events, start(2))), /frozen, approved/)
  assert.throws(() => assessWorkflow(journal(...events, acceptance())), /terminal attempt/)
  assert.deepEqual(assessWorkflow(journal(...events, receipt())).next, {
    action: 'review_proof',
    actors: ['d'],
    caseIds: ['P02'],
  })
  assert.throws(
    () => assessWorkflow(journal(...events, receipt(), { ...acceptance(), actor: 'c' })),
    /actor assigned to reviewer/,
  )
  const complete = assessWorkflow(journal(...events, receipt(), acceptance()))
  assert.equal(complete.next.action, 'complete')
  assert.deepEqual(complete.pending, [])
  assert.equal(complete.history[4]?.type, 'start_attempt')
  assert.equal(Object.hasOwn(complete.history[4] ?? {}, 'result'), false)
})

test('keeps the open reservation through an owner pause and resumes from the terminal record', () => {
  const pause = event('pause', 'qa', { type: 'pause', reason: 'Aguardar a evidência da sessão' })
  const resume = event('resume', 'qa', { type: 'resume', reason: 'Sessão confirmada' })
  const events = [...ready(), start(), pause]
  assert.equal(assessWorkflow(journal(...events)).next.action, 'record_attempt')
  assert.throws(() => assessWorkflow(journal(...events, start(2))), /Resume a paused mission/)
  assert.equal(assessWorkflow(journal(...events, receipt())).next.action, 'resume')
  assert.equal(assessWorkflow(journal(...events, receipt(), resume)).next.action, 'review_proof')
})

test('retains a terminal receipt after exhaustion and does not convert it to reviewed proof', () => {
  const input = journal(...ready(), start())
  input.mission.budget.maxEvents = 5
  const result = assessWorkflow({ ...input, events: [...input.events, receipt()] })
  assert.deepEqual(result.budget.exhausted, ['events'])
  assert.equal(result.next.action, 'budget_exhausted')
  assert.equal(result.pending[0]?.status, 'proof_review')
  assert.throws(
    () => assessWorkflow({ ...input, events: [...input.events, receipt(), acceptance()] }),
    /budget exhausted/,
  )
})

test('uses the observation time and actual work units without mutating budget limits', () => {
  const input = journal(planner)
  input.mission.budget.maxWorkUnits = 1
  const later = assessWorkflow({ ...input, asOf: '2026-12-16T13:00:00.000Z' })
  assert.deepEqual(later.budget.exhausted, ['workUnits', 'elapsedMs'])
  assert.equal(later.next.action, 'budget_exhausted')
  assert.throws(() => assessWorkflow({ ...input, asOf: startedAt }), /precedes the last/)
  assert.throws(
    () => assessWorkflow(journal(planner, { ...critic, at: startedAt })),
    /chronological order/,
  )
})

test('recovers interrupted work through owner-approved resolution and a fresh attempt', () => {
  const events = [...ready(), start(), receipt(1, 'interrupted')]
  assert.throws(() => assessWorkflow(journal(...events, acceptance())), /technical recovery/)
  const recovered = [...events, critique(1, 'technical')]
  assert.equal(assessWorkflow(journal(...recovered)).next.action, 'recover')
  const reopen = resolve('technical-reply', 'qa', 'proof-1')
  assert.throws(
    () => assessWorkflow(journal(...recovered, reopen, { ...start(), id: 'retry-old' })),
    /Duplicate workflow attempt/,
  )
  const result = assessWorkflow(
    journal(...recovered, reopen, start(2, 'git-1'), receipt(2), acceptance(2)),
  )
  assert.equal(result.next.action, 'complete')
})

test('routes product contradictions to investigation before the author can retry', () => {
  const events = [...ready(), start(), receipt(), critique(1, 'product')]
  const result = assessWorkflow(journal(...events))
  assert.equal(result.next.action, 'investigate')
  assert.equal(result.pending[0]?.issue?.kind, 'investigation')
  assert.throws(() => assessWorkflow(journal(...events, start(2))), /frozen, approved/)
})

test('escalates repeated feedback to a third opinion and stops after two returns for the item', () => {
  const first = [...ready(), start(), receipt(), critique(1)]
  assert.throws(() => assessWorkflow(journal(...first, start(2, 'git-1'))), /new spec revision/)
  const repeated = [...first, start(2), receipt(2), critique(2)]
  assert.equal(assessWorkflow(journal(...repeated)).next.action, 'third_opinion')
  assert.throws(
    () => assessWorkflow(journal(...repeated, resolve('e-1', 'd', 'proof-2'))),
    /assigned to adjudicator/,
  )
  const loops = [
    ...repeated,
    resolve('e-1', 'e', 'proof-2'),
    start(3),
    receipt(3),
    critique(3, 'implementation', 'novo'),
  ]
  const stop = assessWorkflow(journal(...loops))
  assert.equal(stop.next.action, 'await_resolution')
  assert.equal(stop.pending[0]?.status, 'return_limit')
  assert.equal(stop.pending[0]?.issue?.key, 'novo')
  assert.throws(() => assessWorkflow(journal(...loops, start(4))), /frozen, approved/)
})

test('reopens a plan omission and preserves unaffected plan decisions', () => {
  const adjacent = {
    ...selected,
    id: 'P03',
    effectId: 'transition',
    candidateIds: ['a2'],
    condition: 'Pedido aberto',
  }
  const initial = {
    ...planner,
    candidates: [candidate('a1'), { ...candidate('a2'), effectId: 'transition' }],
  }
  const before = [
    initial,
    critic,
    plan(1, [selected, adjacent]),
    approve(),
    approve(adjacent),
    start(),
    receipt(),
    critique(1, 'omission'),
  ]
  assert.equal(assessWorkflow(journal(...before)).next.action, 'reconcile_plan')
  assert.throws(
    () =>
      assessWorkflow(
        journal(...before, plan(2, [{ ...selected, evidence: 'GET separado' }], ['proof-1'])),
      ),
    /Cannot remove a case|account for every proposal/,
  )
  const updated = { ...selected, evidence: 'GET separado' }
  assert.throws(
    () =>
      assessWorkflow(
        journal(...before, plan(2, [updated, { ...adjacent, reason: 'other' }], ['proof-1'])),
      ),
    /unaffected case/,
  )
  const result = assessWorkflow(
    journal(...before, plan(2, [updated, adjacent], ['proof-1']), approve(updated, 2)),
  )
  assert.equal(result.plan?.frozenRevision, 2)
  assert.equal(result.plan?.cases[0]?.revision, 2)
  assert.equal(result.plan?.cases[1]?.reviewEvent, 'approve-P03-1')
  assert.deepEqual(result.plan?.conditionChanges, [
    { caseId: 'P03', planEvent: 'plan-1', differentCandidateIds: ['a2'] },
  ])
})

test('keeps a blocked case pending while a separately approved case continues', () => {
  const blocked = {
    ...selected,
    id: 'P03',
    effectId: 'release-event',
    candidateIds: ['a2'],
    decision: 'blocked',
  }
  const initial = {
    ...planner,
    candidates: [candidate('a1'), { ...candidate('a2'), effectId: 'release-event' }],
  }
  const blockReview = event('block-p03', 'b', {
    type: 'plan_review',
    caseId: 'P03',
    caseRevision: 1,
    verdict: 'approve',
    rationale: 'Fila indisponível',
  })
  const events = [initial, critic, plan(1, [selected, blocked]), approve(), blockReview]
  assert.equal(assessWorkflow(journal(...events)).next.action, 'author_proof')
  const result = assessWorkflow(journal(...events, start(), receipt(), acceptance()))
  assert.equal(result.next.action, 'recover')
  assert.equal(result.plan?.cases[0]?.status, 'complete')
  assert.equal(result.pending[0]?.decision, 'blocked')
})

test('rejects malformed input, repeated event identity, stale evidence and overlapping reviewers', () => {
  const input = journal(planner, critic)
  assert.throws(() => assessWorkflow({ ...input, impliedApproval: true }), /Unexpected field/)
  assert.throws(
    () => assessWorkflow(journal(planner, { ...critic, id: 'analysis-a' })),
    /Duplicate workflow event/,
  )
  assert.throws(() => assessWorkflow(journal(...ready(), start(), receipt(2))), /Unknown attempt/)
  input.mission.actors.reviewer = input.mission.actors.author
  assert.throws(() => assessWorkflow(input), /distinct IDs/)
})

test('rejects a journal event copied from a different mission and repeated terminal evidence', () => {
  assert.throws(
    () => assessWorkflow(journal({ ...planner, missionId: 'entregas' })),
    /Unexpected mission/,
  )
  assert.throws(
    () =>
      assessWorkflow(
        journal(...ready(), start(), receipt(), critique(1), start(2), {
          ...receipt(2),
          evidence: 'artifacts/1/terminal.json',
        }),
      ),
    /Terminal evidence already belongs to an attempt/,
  )
})

test('keeps the absence of discoverable cases visible as a pending clarification', () => {
  const unresolved = { ...selected, candidateIds: [], decision: 'clarify' }
  const empty = [
    { ...planner, candidates: [] },
    { ...critic, candidates: [] },
  ]
  assert.throws(
    () => assessWorkflow(journal(...empty, plan(1, [{ ...unresolved, decision: 'automate' }]))),
    /absence of findings/,
  )
  const reviewed = event('clarification-reviewed', 'b', {
    type: 'plan_review',
    caseId: 'P02',
    caseRevision: 1,
    verdict: 'approve',
    rationale: 'Contrato ainda indisponível',
  })
  const result = assessWorkflow(journal(...empty, plan(1, [unresolved]), reviewed))
  assert.equal(result.next.action, 'resolve_rule')
  assert.equal(result.pending[0]?.decision, 'clarify')
  assert.ok(result.plan && !('conditionChanges' in result.plan))
})

test('a handoff cannot rewrite earlier decisions, stop the clock or change the mission', () => {
  const previous = journal(planner, critic)
  const current = journal(planner, critic, plan())
  const replayed = assessWorkflow(current, { previous })
  assert.equal(replayed.observedAt, at)
  assert.deepEqual(replayed.continuity, { matched: true, previousEvents: 2, appended: 1 })
  assert.throws(() => assessWorkflow(journal(planner), { previous }), /removed workflow history/)
  assert.throws(
    () => assessWorkflow(journal(critic, planner, plan()), { previous }),
    /Changed or removed/,
  )
  assert.throws(
    () =>
      assessWorkflow(
        { ...current, mission: { ...mission(), environment: 'another' } },
        { previous },
      ),
    /Changed frozen/,
  )
  const later = { ...previous, asOf: new Date(Date.parse(at) + 1).toISOString() }
  assert.throws(() => assessWorkflow(current, { previous: later }), /moved back/)
  const empty = { ...journal(), mission: { ...mission(), startedAt: '2000-01-01T00:00:00.000Z' } }
  assert.equal(assessWorkflow(empty).next.action, 'collect_analyses')
  assert.equal(assessWorkflow(empty, { now: true }).next.action, 'budget_exhausted')
})

test('live handoff requires the archived observation and rejects backdated additions', () => {
  const old = { ...journal(), mission: { ...mission(), startedAt: '2000-01-01T00:00:00.000Z' } }
  const live = assessWorkflow(old, { now: true })
  assert.ok(live.observedAt > old.mission.startedAt)
  assert.ok(!('asOf' in old))
  assert.throws(() => assessWorkflow(old, { previous: old, now: true }), /previous asOf/)
  const previous = { ...old, asOf: live.observedAt }
  assert.equal(assessWorkflow(previous).observedAt, live.observedAt)
  assert.equal(assessWorkflow(old, { previous, now: true }).continuity?.appended, 0)
  const late = { ...old, events: [{ ...planner, at: '2000-01-01T00:00:01.000Z' }] }
  assert.throws(() => assessWorkflow(late, { previous, now: true }), /moved back/)
})

test('flags a changed condition even when the case, risk and expected value are unchanged', () => {
  const other = {
    ...critic,
    candidates: [{ ...candidate('b1'), condition: 'Estoque 8 com duas unidades reservadas' }],
  }
  const privateResult = assessWorkflow(journal(other))
  assert.equal(privateResult.plan, null)
  assert.deepEqual(privateResult.history, [])
  const unchanged = assessWorkflow(journal(planner, critic, plan()))
  assert.ok(unchanged.plan && !('conditionChanges' in unchanged.plan))
  const compared = assessWorkflow(journal(other, planner, plan()))
  assert.deepEqual(compared.plan?.conditionChanges, [
    { caseId: 'P02', planEvent: 'plan-1', differentCandidateIds: ['b1'] },
  ])
  assert.deepEqual(compared.next, unchanged.next)
  assert.deepEqual(compared.budget, unchanged.budget)
  assert.deepEqual(compared.pending, unchanged.pending)
})

test('retains each change of condition without creating a new approval or losing the history', () => {
  const first = { ...selected, condition: 'Reserva anterior de uma unidade e devolução parcial' }
  const revise = (revision: number) =>
    event('return-' + revision, 'b', {
      type: 'plan_review',
      caseId: selected.id,
      caseRevision: revision,
      verdict: 'revise',
      issue,
    })
  const before = journal(planner, critic, plan(1, [first]))
  const revision = plan(2, [selected], ['return-1'])
  const events = [...before.events, revise(1), revision]
  const result = assessWorkflow(journal(...events), { previous: before })
  const changes = [
    { caseId: 'P02', planEvent: 'plan-1', differentCandidateIds: ['a1', 'b1'] },
    { caseId: 'P02', planEvent: 'plan-2', previousPlanEvent: 'plan-1' },
  ]
  assert.deepEqual(result.plan?.conditionChanges, changes)
  assert.equal(result.next.action, 'review_plan')
  assert.equal(result.plan?.frozenRevision, null)
  assert.equal(result.continuity?.matched, true)
  const final = assessWorkflow(journal(...events, approve(selected, 2)))
  assert.equal(final.next.action, 'author_proof')
  assert.deepEqual(final.plan?.conditionChanges, changes)
  const reasonOnly = plan(2, [{ ...first, reason: 'Motivo explicado' }], ['return-1'])
  const revised = assessWorkflow(journal(...before.events, revise(1), reasonOnly))
  assert.deepEqual(revised.plan?.conditionChanges, [changes[0]])
})
