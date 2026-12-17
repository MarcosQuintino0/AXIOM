import type { CoverageLedger, RunRecord } from '../../../contracts/planning.js'
import type { Binding, Criterion, Delivery, Observation } from '../../../contracts/product-map.js'
import { requireThat as check } from '../../../core/shared/assertions.js'
import type { RunContext } from '../../../core/types.js'
import { emptyLedger } from '../../coverage-review/ledger.js'
import { evidenceReader, snapshot } from '../../coverage-review/snapshot.js'
import {
  checkRunArtifact,
  validateRecordedPlan,
  validateRecordedResult,
} from '../../evidence-trace/artifacts.js'
import { readOnlySession } from '../../evidence-trace/session.js'
import { sameDelivery } from '../engine/delivery.js'
import { parseDelivery } from '../validation.js'
import { hasBehavioralComparison, hasComparisonProof, observedLayer } from './comparison.js'

/** A reviewed binding points to an exact numbered assertion in the session ledger. */
export interface SessionAssertionReference {
  binding: string
  link: string
  rule: string
  run: string
  step: number
  planHash: string
  resultHash?: string
}

/** The caller grants a named session and requests its recorded deployment. */
export interface SessionEvidenceScope {
  delivery: Delivery
  session: string
  missionHash: string
  links: readonly SessionAssertionReference[]
}

type CoverageLink = CoverageLedger['links'][number]
type GetEvidence = ReturnType<typeof evidenceReader>

interface SessionEvidence {
  observations: Observation[]
  supportedBindings: string[]
  rejectedBindings: string[]
}

interface InspectedAssertion {
  observation: Observation
  creditable: boolean
}
function byId<T extends { id: string }>(rows: readonly T[], id: string) {
  const matches = rows.filter((row) => row.id === id)
  check(matches.length <= 1, 'Duplicate session reference')
  return matches[0]
}

function validateScope(ctx: RunContext, scope: SessionEvidenceScope) {
  const { mission, state } = ctx
  const { delivery, session, missionHash } = scope
  check(state.id === session && state.missionHash === missionHash, 'Session identity mismatch')
  check(
    mission.project === delivery.product &&
      mission.version === delivery.version &&
      mission.environment === delivery.environment,
    'Mission delivery mismatch',
  )
  check(
    mission.mapDelivery !== undefined,
    'Mission mapDelivery is required to import session evidence',
  )
  check(sameDelivery(parseDelivery(mission.mapDelivery), delivery), 'Mission delivery mismatch')
  check(
    mission.blind === undefined || mission.blind === false,
    'Blind mission cannot supply map evidence',
  )
}

function selectedLink(ledger: CoverageLedger, ref: SessionAssertionReference) {
  const link = byId(ledger.links, ref.link)
  if (!link || link.rule !== ref.rule || link.run !== ref.run) return undefined
  check(
    Array.isArray(link.assertions) &&
      link.assertions.every((step) => Number.isSafeInteger(step) && step > 0),
    'Invalid session assertion links',
  )
  if (!link.assertions.includes(ref.step)) return undefined
  const rule = byId(ledger.rules, link.rule)
  const hypothesis = byId(ledger.hypotheses, link.hypothesis)
  check(
    typeof rule?.statement === 'string' &&
      Array.isArray(hypothesis?.rules) &&
      hypothesis.rules.includes(rule.id),
    'Invalid session rule link',
  )
  return { link, rule }
}

function validateReceipt(run: RunRecord, ref: SessionAssertionReference, binding: Binding) {
  const hash = /^[a-f0-9]{64}$/
  check(
    typeof ref.planHash === 'string' &&
      hash.test(ref.planHash) &&
      run.planHash === ref.planHash &&
      ref.planHash === binding.testRevision,
    'Plan receipt or binding revision mismatch',
  )
  check(
    run.resultHash === ref.resultHash &&
      (ref.resultHash === undefined
        ? run.status === 'interrupted'
        : typeof ref.resultHash === 'string' && hash.test(ref.resultHash)),
    'Result receipt mismatch',
  )
}

function checkedReader(ctx: RunContext): GetEvidence {
  const getEvidence = evidenceReader(ctx)
  const checkedRuns = new Map<string, ReturnType<GetEvidence>>()
  return (id) => {
    check(typeof id === 'string', 'Invalid experiment ID')
    const cached = checkedRuns.get(id)
    if (cached) return cached
    const run = byId(ctx.state.runs, id)
    check(run, 'Unknown experiment in session link')
    checkRunArtifact(ctx.dir, id, 'plan')
    if (run.resultHash) checkRunArtifact(ctx.dir, id, 'result')
    const evidence = getEvidence(id)
    validateRecordedPlan(evidence.plan, run)
    validateRecordedResult(evidence.result, evidence.plan, run)
    checkedRuns.set(id, evidence)
    return evidence
  }
}

function checkedOutcome(link: CoverageLink, step: number, evidence: ReturnType<GetEvidence>) {
  const { run, result } = evidence
  if (run.technical || result.technical || run.incompleteNetwork || result.unsettledNetwork?.length)
    return undefined
  const view = snapshot({ ...emptyLedger(), links: [link] }, () => evidence)
  const assertion = view.links[0]?.checked.find((assertion) => assertion.step === step)
  if (assertion && hasComparisonProof(evidence, step, assertion.outcome, run.failureKey))
    return assertion.outcome
  return undefined
}

interface Inspection {
  ctx: RunContext
  delivery: Delivery
  bindings: readonly Binding[]
  getEvidence: GetEvidence
  criteria: readonly Criterion[] | undefined
}

function matchBinding({ ctx, bindings, criteria }: Inspection, ref: SessionAssertionReference) {
  const binding = byId(bindings, ref.binding)
  check(binding?.kind === 'automated', 'Expected a registered automated session binding')
  if (binding.sessionStep !== ref.step) return undefined
  const ledger = ctx.state.coverage
  const selected = ledger && selectedLink(ledger, ref)
  if (!selected) return undefined
  const { link, rule } = selected
  const criterion = criteria && byId(criteria, binding.criterion)
  if (criteria && criterion?.expected.trim() !== rule.statement.trim()) return undefined
  return { link, criterion, binding }
}

function inspectAssertion(
  inspection: Inspection,
  ref: SessionAssertionReference,
): InspectedAssertion | undefined {
  const match = matchBinding(inspection, ref)
  if (!match) return undefined
  const { link, criterion, binding } = match
  const { ctx, delivery, getEvidence } = inspection
  const run = byId(ctx.state.runs, link.run)
  check(run, 'Unknown experiment in session link')
  validateReceipt(run, ref, binding)
  const evidence = getEvidence(link.run)
  if (criterion && observedLayer(evidence.plan, ref.step) !== criterion.layer) return undefined
  const creditable = hasBehavioralComparison(evidence.plan, evidence.result, ref.step)
  const outcome = creditable ? checkedOutcome(link, ref.step, evidence) : undefined
  return {
    creditable,
    observation: {
      binding: ref.binding,
      run: ctx.state.id + '/' + link.run + '#' + ref.step,
      testRevision: ref.planHash,
      delivery,
      checked: outcome !== undefined,
      outcome: outcome ?? 'inconclusive',
    },
  }
}

/** Import sealed observations and classify each binding reference independently of execution. */
export function readSessionEvidence(
  folder: string,
  scope: SessionEvidenceScope,
  bindings: readonly Binding[],
  criteria?: readonly Criterion[],
): SessionEvidence {
  return readOnlySession(folder, (ctx) => {
    validateScope(ctx, scope)
    const getEvidence = checkedReader(ctx)
    const observations: Observation[] = []
    const supportedBindings = new Set<string>()
    const rejectedBindings = new Set<string>()
    const inspection = { ctx, delivery: scope.delivery, bindings, getEvidence, criteria }
    for (const ref of scope.links) {
      const result = inspectAssertion(inspection, ref)
      const decisions = result?.creditable ? supportedBindings : rejectedBindings
      decisions.add(ref.binding)
      if (result) observations.push(result.observation)
    }
    return {
      observations,
      supportedBindings: [...supportedBindings].sort(),
      rejectedBindings: [...rejectedBindings].sort(),
    }
  })
}

/** Read only the observations when the caller has no automated binding credit to update. */
export function readSessionObservations(
  folder: string,
  scope: SessionEvidenceScope,
  bindings: readonly Binding[],
  criteria?: readonly Criterion[],
) {
  return readSessionEvidence(folder, scope, bindings, criteria).observations
}
