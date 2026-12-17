import { isRecord, requireThat as check } from '../../../../core/shared/assertions.js'
import { choice, entries, fields, label, unique } from '../../../product-map/validation.js'
import { boundedInteger, instant, labels } from './input-fields.js'
import type { Event, EventHeader, Issue, Proposal, Scenario } from './model.js'

const envelope = 'id missionId at actor units type '
const proposalFields = 'id operationId effectId condition expected risk evidence fault sourceRefs'
const types = [
  'analysis',
  'reconcile',
  'plan_review',
  'start_attempt',
  'record_attempt',
  'proof_review',
  'resolve',
  'pause',
  'resume',
] as const

function proposal(raw: Record<string, unknown>): Proposal {
  return {
    id: label(raw.id),
    operationId: label(raw.operationId),
    effectId: label(raw.effectId),
    condition: label(raw.condition, 500),
    ...(raw.expected !== undefined && { expected: label(raw.expected, 500) }),
    risk: choice(raw.risk, ['high', 'medium', 'low']),
    evidence: label(raw.evidence, 500),
    fault: label(raw.fault, 500),
    sourceRefs: labels(raw.sourceRefs),
  }
}

function criterion(value: unknown) {
  const raw = fields(value, 'id revision')
  return { id: label(raw.id), revision: label(raw.revision) }
}

function scenario(value: unknown): Scenario {
  const raw = fields(
    value,
    proposalFields + ' candidateIds decision reason criterion basis ruleRevision',
  )
  return {
    ...proposal(raw),
    candidateIds: labels(raw.candidateIds),
    decision: choice(raw.decision, [
      'automate',
      'clarify',
      'investigate',
      'blocked',
      'manual',
      'skip',
    ]),
    reason: label(raw.reason, 500),
    ...(raw.ruleRevision !== undefined && { ruleRevision: label(raw.ruleRevision) }),
    ...(raw.criterion !== undefined && { criterion: criterion(raw.criterion) }),
    ...(raw.basis !== undefined && { basis: label(raw.basis) }),
  }
}

function issue(value: unknown): Issue {
  const raw = fields(value, 'key detail evidence closeWhen')
  return {
    key: label(raw.key),
    detail: label(raw.detail, 750),
    evidence: label(raw.evidence, 500),
    closeWhen: label(raw.closeWhen, 500),
  }
}

function analysis(value: unknown, header: EventHeader): Event {
  const raw = fields(value, envelope + 'context candidates')
  const candidates = entries(
    raw.candidates,
    (entry) => proposal(fields(entry, proposalFields)),
    200,
  )
  unique(candidates, 'analysis candidate')
  return { ...header, type: 'analysis', context: label(raw.context), candidates }
}

function reconcile(value: unknown, header: EventHeader): Event {
  const raw = fields(value, envelope + 'revision reason cases addresses')
  const cases = entries(raw.cases, scenario, 400)
  unique(cases, 'scenario')
  check(cases.length, 'Expected at least one scenario decision')
  return {
    ...header,
    type: 'reconcile',
    revision: boundedInteger(raw.revision, 1, 1000),
    reason: label(raw.reason, 750),
    cases,
    addresses: labels(raw.addresses),
  }
}

function planReview(value: unknown, header: EventHeader): Event {
  const raw = fields(value, envelope + 'caseId caseRevision verdict rationale expected basis issue')
  const base = {
    ...header,
    type: 'plan_review' as const,
    caseId: label(raw.caseId),
    caseRevision: boundedInteger(raw.caseRevision, 1, 1000),
  }
  const verdict = choice(raw.verdict, ['approve', 'revise', 'rule_conflict'])
  if (verdict !== 'approve') {
    check(
      raw.rationale === undefined && raw.expected === undefined && raw.basis === undefined,
      'Expected a plan criticism with an issue',
    )
    return { ...base, verdict, issue: issue(raw.issue) }
  }
  check(raw.issue === undefined, 'Plan approval cannot carry an open issue')
  return {
    ...base,
    verdict,
    rationale: label(raw.rationale, 750),
    ...(raw.expected !== undefined && { expected: label(raw.expected, 500) }),
    ...(raw.basis !== undefined && { basis: label(raw.basis) }),
  }
}

function startAttempt(value: unknown, header: EventHeader): Event {
  const raw = fields(value, envelope + 'caseId caseRevision attemptId specRef specRevision')
  return {
    ...header,
    type: 'start_attempt',
    caseId: label(raw.caseId),
    caseRevision: boundedInteger(raw.caseRevision, 1, 1000),
    attemptId: label(raw.attemptId),
    specRef: label(raw.specRef, 500),
    specRevision: label(raw.specRevision),
  }
}

function recordAttempt(value: unknown, header: EventHeader): Event {
  const raw = fields(value, envelope + 'attemptId outcome evidence')
  return {
    ...header,
    type: 'record_attempt',
    attemptId: label(raw.attemptId),
    outcome: choice(raw.outcome, ['recorded', 'interrupted']),
    evidence: label(raw.evidence, 500),
  }
}

function proofReview(value: unknown, header: EventHeader): Event {
  const raw = fields(value, envelope + 'attemptId verdict rationale evidence issue')
  const base = { ...header, type: 'proof_review' as const, attemptId: label(raw.attemptId) }
  const verdict = choice(raw.verdict, [
    'accept',
    'implementation',
    'omission',
    'product',
    'technical',
  ])
  if (verdict !== 'accept') {
    check(
      raw.rationale === undefined && raw.evidence === undefined,
      'Expected a proof criticism with an issue',
    )
    return { ...base, verdict, issue: issue(raw.issue) }
  }
  check(raw.issue === undefined, 'Proof approval cannot carry an open issue')
  return {
    ...base,
    verdict,
    rationale: label(raw.rationale, 750),
    evidence: label(raw.evidence, 500),
  }
}

function ruling(value: unknown) {
  const raw = fields(value, 'expected ruleRevision')
  return { expected: label(raw.expected, 500), ruleRevision: label(raw.ruleRevision) }
}

function resolve(value: unknown, header: EventHeader): Event {
  const raw = fields(value, envelope + 'caseId issueId disposition reason evidence ruling')
  return {
    ...header,
    type: 'resolve',
    caseId: label(raw.caseId),
    issueId: label(raw.issueId),
    disposition: choice(raw.disposition, ['reopen', 'defer']),
    reason: label(raw.reason, 750),
    evidence: label(raw.evidence, 500),
    ...(raw.ruling !== undefined && { ruling: ruling(raw.ruling) }),
  }
}

function pauseOrResume(value: unknown, header: EventHeader): Event {
  const raw = fields(value, envelope + 'reason')
  return { ...header, type: choice(raw.type, ['pause', 'resume']), reason: label(raw.reason, 750) }
}

const parsers = {
  analysis,
  reconcile,
  plan_review: planReview,
  start_attempt: startAttempt,
  record_attempt: recordAttempt,
  proof_review: proofReview,
  resolve,
  pause: pauseOrResume,
  resume: pauseOrResume,
}

/** Validate a closed event schema before applying state transitions. */
export function parseEvent(value: unknown): Event {
  check(isRecord(value), 'Expected a workflow event')
  const type = choice(value.type, types)
  const raw = value
  const header = {
    id: label(raw.id),
    missionId: label(raw.missionId),
    at: instant(raw.at),
    actor: label(raw.actor),
    units: boundedInteger(raw.units, 0, 1_000_000_000),
  }
  return parsers[type](value, header)
}
