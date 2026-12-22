import { requireThat as check } from '../../../../core/shared/assertions.js'
import { digest } from '../../../../core/shared/hash.js'
import { readMapJson } from '../../../product-map/files.js'
import { strictJson } from '../../json.js'
import { parseWorkflow } from './input.js'
import type { CaseState, Workflow } from './model.js'
import { replay } from './replay.js'
import { summarizePending } from './summary.js'

const usage = 'Expected automation api brief JOURNAL.json [CASE_ID ...]'

/** Require a reconciled and frozen plan; no analysis content is included in the refusal. */
function requireFrozenPlan(state: Workflow) {
  check(state.planRevision, 'No frozen plan: the initial analyses have not been reconciled')
  const awaiting = [...state.cases.values()]
    .filter(({ status }) => status === 'plan_review' || status === 'replan')
    .map(({ scenario, status }) => scenario.id + ' (' + status + ')')
  check(
    state.frozenRevision === state.planRevision,
    'Plan revision ' + state.planRevision + ' is not frozen; awaiting ' + awaiting.join(', '),
  )
}

/** A brief releases authoring work, so a stopped mission is refused instead of flagged. */
function requireOpenMission(state: Workflow, exhausted: string[]) {
  check(!state.pause, 'The mission is paused; no authoring work is released')
  check(
    !exhausted.length,
    'Workflow budget exhausted (' + exhausted.join(', ') + '); no authoring work is released',
  )
}

function isReady({ scenario, status }: CaseState) {
  return scenario.decision === 'automate' && status === 'author'
}

/** Keep the plan order, whatever the order of the requested identifiers. */
function selectCases(state: Workflow, caseIds: string[]) {
  const all = [...state.cases.values()]
  if (!caseIds.length) return all.filter(isReady)
  const requested = new Set<string>()
  for (const caseId of caseIds) {
    const item = state.cases.get(caseId)
    check(item, 'Unknown case ID ' + caseId + ': not in the reconciled plan')
    const current = 'status ' + item.status + ', decision ' + item.scenario.decision
    check(!requested.has(caseId), 'Repeated case ID ' + caseId + ': ' + current)
    check(isReady(item), 'Case ' + caseId + ' is not ready for authoring: ' + current)
    requested.add(caseId)
  }
  return all.filter(({ scenario }) => requested.has(scenario.id))
}

/** The cited basis is either the owner ruling recorded for the case or a mission source. */
function ruleOf(state: Workflow, { scenario, ruling }: CaseState) {
  const { basis, ruleRevision: revision } = scenario
  if (ruling && basis === ruling.id) {
    const { id: eventId, actor, at } = ruling
    return { basis, revision, kind: 'owner_ruling', eventId, actor, at }
  }
  const source = state.mission.sources.find(({ id }) => id === basis)
  return { basis, revision, kind: source?.kind, reference: source?.reference }
}

/** A reopening applies only to the criticism it answered, never to a later one. */
function resolutionOf({ issue, reopening }: CaseState) {
  if (!reopening || reopening.issueId !== issue?.eventId) return undefined
  const { eventId, actor, at, reason, evidence } = reopening
  return { eventId, actor, at, reason, evidence }
}

/** Open proof-stage criticism that sent the case back to the author. */
function correctionOf(item: CaseState) {
  const { issue } = item
  if (issue?.stage !== 'proof') return undefined
  const { key, detail, evidence, closeWhen, eventId } = issue
  const resolution = resolutionOf(item)
  return { key, detail, evidence, closeWhen, eventId, ...(resolution && { resolution }) }
}

function briefCase(state: Workflow, item: CaseState) {
  const { scenario, revision, changeEvent, reviewEvent } = item
  const { id, operationId, effectId, criterion, condition, expected } = scenario
  const { risk, fault, evidence, reason, sourceRefs } = scenario
  const correction = correctionOf(item)
  return {
    id,
    revision,
    planEvent: changeEvent,
    reviewEvent,
    operationId,
    effectId,
    criterion,
    condition,
    expected,
    risk,
    fault,
    evidence,
    reason,
    rule: ruleOf(state, item),
    sources: sourceRefs.flatMap((ref) => state.mission.sources.filter((entry) => entry.id === ref)),
    ...(correction && { correction }),
  }
}

/** Unfinished cases left out of the brief remain visible without their plan content. */
function pendingOutside(state: Workflow, included: CaseState[]) {
  const ids = new Set(included.map(({ scenario }) => scenario.id))
  return summarizePending(state)
    .filter(({ caseId }) => !ids.has(caseId))
    .map(({ caseId, caseRevision, status, owner }) => ({ caseId, caseRevision, status, owner }))
}

/**
 * Build the compact authoring brief from a replayed journal. Refuses unfrozen plans, paused or
 * exhausted missions and identifiers that are not ready. Elapsed time is measured up to `asOf`
 * or the last event, never the clock, so equal input yields equal output.
 */
export async function briefCommand(root: string, args: string[]) {
  const [file, ...caseIds] = args
  check(file, usage)
  let sha256 = ''
  const data = await readMapJson(root, file, (text) => {
    sha256 = digest(text)
    return strictJson(text)
  })
  const { state, budget } = replay(parseWorkflow(data))
  requireFrozenPlan(state)
  requireOpenMission(state, budget.exhausted)
  const selected = selectCases(state, caseIds)
  const { id: missionId, objective, environment } = state.mission
  return {
    schemaVersion: 1 as const,
    missionId,
    objective,
    environment,
    plan: { revision: state.planRevision, file, sha256 },
    cases: selected.map((item) => briefCase(state, item)),
    pending: pendingOutside(state, selected),
  }
}
