import { requireThat as check } from '../../../../core/shared/assertions.js'
import { sameReference } from '../../decision/references.js'
import type { CaseState, Event, Mission, Proposal, Scenario, Workflow } from './model.js'
import { requireActor, sameKeys } from './state.js'

function proposalInScope(mission: Mission, proposal: Proposal, rulingId?: string) {
  check(mission.operations.includes(proposal.operationId), 'Operation is outside the mission')
  const sources = new Set(mission.sources.map(({ id }) => id))
  check(
    proposal.sourceRefs.every((ref) => sources.has(ref) || ref === rulingId),
    'Unknown mission source',
  )
}

function analysisCandidates(state: Workflow) {
  return new Map(
    [...state.analyses.values()].flatMap(({ candidates }) =>
      candidates.map((candidate) => [candidate.id, candidate] as const),
    ),
  )
}

/** Save one sealed initial contribution per planner and critic. */
export function recordAnalysis(state: Workflow, event: Event & { type: 'analysis' }) {
  const { planner, critic } = state.mission.actors
  check(event.actor === planner || event.actor === critic, 'Expected a planner or critic analysis')
  check(!state.analyses.has(event.actor), 'Initial analysis is already sealed')
  check(
    ![...state.analyses.values()].some((entry) => entry.context === event.context),
    'Initial analyses require distinct context references',
  )
  const prior = analysisCandidates(state)
  for (const candidate of event.candidates) {
    check(!prior.has(candidate.id), 'Duplicate analysis candidate ID')
    proposalInScope(state.mission, candidate)
  }
  state.analyses.set(event.actor, event)
}

function checkBasis(state: Workflow, scenario: Scenario, prior?: CaseState) {
  if (scenario.decision !== 'automate') return
  const { expected, basis, sourceRefs, criterion, ruleRevision } = scenario
  check(
    expected && basis && criterion && ruleRevision && sourceRefs.includes(basis),
    'Automation requires an expected effect, criterion and cited basis',
  )
  const ruling = prior?.ruling
  if (ruling) {
    check(
      basis === ruling.id && expected === ruling.expected && ruleRevision === ruling.ruleRevision,
      'An open rule conflict requires the owner ruling to be applied',
    )
    return
  }
  const sources = state.mission.sources.filter(({ id }) => sourceRefs.includes(id))
  const normative = sources.find(({ id }) => id === basis)
  check(normative?.kind === 'approved_rule', 'Automation requires an approved rule basis')
  check(
    !state.mission.sources.some(
      ({ kind, reference }) =>
        kind !== 'approved_rule' && sameReference(reference, normative.reference),
    ),
    'An observed or inferred reference cannot serve as the independent rule basis',
  )
}

function requireSameScope(next: Scenario, prior: CaseState) {
  const source = prior.scenario
  check(
    next.operationId === source.operationId && next.effectId === source.effectId,
    'Cannot change the operation or effect of an existing case',
  )
  check(
    sameKeys(next.candidateIds, source.candidateIds),
    'Cannot move a reconciled candidate to a different case',
  )
  if (prior.required)
    check(
      next.decision !== 'manual' && next.decision !== 'skip',
      'Cannot dismiss an automation obligation after it enters the plan',
    )
}

const risks = ['low', 'medium', 'high'] as const
function checkCandidate(scenario: Scenario, candidate: Proposal | undefined) {
  check(candidate, 'Unknown proposal referenced by plan')
  check(
    candidate.operationId === scenario.operationId && candidate.effectId === scenario.effectId,
    'Only proposals for the same operation and effect can be reconciled together',
  )
  check(
    risks.indexOf(scenario.risk) >= risks.indexOf(candidate.risk),
    'Cannot reduce the proposed risk during reconciliation',
  )
}

function checkInitialBasis(scenario: Scenario, candidateCount: number) {
  const noFindings = candidateCount === 0 && ['clarify', 'blocked'].includes(scenario.decision)
  check(
    scenario.candidateIds.length || noFindings,
    'Initial cases must derive from independent analyses or explain the absence of findings',
  )
}

function checkPlanCases(state: Workflow, event: Event & { type: 'reconcile' }) {
  const candidates = analysisCandidates(state)
  const allocated = new Set<string>()
  const effects = new Set<string>()
  for (const scenario of event.cases) {
    const prior = state.cases.get(scenario.id)
    proposalInScope(state.mission, scenario, prior?.ruling?.id)
    if (prior) requireSameScope(scenario, prior)
    if (event.revision === 1) checkInitialBasis(scenario, candidates.size)
    const effect = JSON.stringify([scenario.operationId, scenario.effectId, scenario.condition])
    check(!effects.has(effect), 'Duplicate operation, effect and condition in the plan')
    effects.add(effect)
    checkBasis(state, scenario, prior)
    for (const candidateId of scenario.candidateIds) {
      check(!allocated.has(candidateId), 'Candidate appears in more than one plan case')
      checkCandidate(scenario, candidates.get(candidateId))
      allocated.add(candidateId)
    }
  }
  check(candidates.size === allocated.size, 'Reconciliation must account for every proposal')
}

function changed(scenario: Scenario, prior: CaseState) {
  return JSON.stringify(scenario) !== JSON.stringify(prior.scenario)
}

function checkRevision(state: Workflow, event: Event & { type: 'reconcile' }) {
  check(event.revision === state.planRevision + 1, 'Expected the next plan revision')
  const requested = [...state.cases.values()].filter(({ status }) => status === 'replan')
  const issues = requested.flatMap(({ issue }) => (issue ? [issue.eventId] : []))
  check(
    sameKeys(event.addresses, issues),
    'Plan revision must address the outstanding replanning issues',
  )
  if (!state.planRevision) return
  check(requested.length, 'No plan correction is pending')
  const incoming = new Map(event.cases.map((scenario) => [scenario.id, scenario]))
  const addedCase = event.cases.length > state.cases.size
  for (const [caseId, prior] of state.cases) {
    const scenario = incoming.get(caseId)
    check(scenario, 'Cannot remove a case from a prior plan')
    if (prior.status === 'replan')
      check(
        changed(scenario, prior) || addedCase,
        'Plan correction must change the case or add a missing case',
      )
    else check(!changed(scenario, prior), 'Cannot change an unaffected case')
  }
}

function reviseCase(
  scenario: Scenario,
  event: Event & { type: 'reconcile' },
  prior?: CaseState,
): CaseState {
  if (prior && prior.status !== 'replan') return prior
  return {
    scenario,
    revision: (prior?.revision ?? 0) + 1,
    status: 'plan_review',
    changeEvent: event.id,
    required: Boolean(prior?.required) || scenario.decision === 'automate',
    ...(prior?.ruling && { ruling: prior.ruling }),
  }
}

/** Reconcile every proposal and preserve unaffected approvals across plan revisions. */
export function recordPlan(state: Workflow, event: Event & { type: 'reconcile' }) {
  requireActor(state, event, 'planner')
  check(state.analyses.size === 2, 'Reconciliation requires two sealed analyses')
  checkRevision(state, event)
  checkPlanCases(state, event)
  state.cases = new Map(
    event.cases.map((scenario) => [
      scenario.id,
      reviseCase(scenario, event, state.cases.get(scenario.id)),
    ]),
  )
  state.planRevision = event.revision
}

/** Reject agreement when contributors have conflicting expectations for a shared effect. */
export function checkIndependentExpectation(
  state: Workflow,
  item: CaseState,
  event: Event & { type: 'plan_review'; verdict: 'approve' },
) {
  const { expected, basis, candidateIds } = item.scenario
  check(
    event.expected === expected && event.basis === basis,
    'Independent review must confirm the exact expected effect and basis',
  )
  if (item.ruling) return
  const shared = state.analyses
    .get(state.mission.actors.critic)
    ?.candidates.some((candidate) => candidateIds.includes(candidate.id))
  const disagrees =
    shared &&
    [...analysisCandidates(state).values()].some(
      (candidate) =>
        candidateIds.includes(candidate.id) &&
        candidate.expected !== undefined &&
        candidate.expected !== expected,
    )
  check(!disagrees, 'Route the independent rule disagreement to the rule owner')
}
