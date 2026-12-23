import type { MaintenanceContext, MaintenanceFinding, RequirementProof } from '../model.js'
import { assessCurrent, assessRequirement } from '../proof.js'
import type { ChangeState, ProofChange, ProofReport } from '../reports.js'
import { compareText, viewProof } from '../view.js'
import { applyApprovals } from './approvals.js'
import { compareProofs } from './changes.js'
import { byLabel } from './pairing.js'
import { undeclaredReductions } from './undeclared.js'

const BLOCKING: ChangeState[] = ['lost', 'weakened', 'changed']

function compare(context: MaintenanceContext, current: RequirementProof[]) {
  const { baseline } = context
  if (!baseline) {
    const idle = applyApprovals(context, [])
    return { comparison: null, findings: idle.findings }
  }
  const before = baseline.requirements.requirements.map((item) =>
    assessRequirement(item, baseline.evidence),
  )
  const { changes, findings } = applyApprovals(context, compareProofs(before, current))
  if (context.current) {
    const declared = [...baseline.requirements.requirements, ...context.requirements.requirements]
    findings.push(...undeclaredReductions(baseline.evidence, context.current, declared))
  }
  return {
    comparison: { baseline: baseline.evidence.id, summary: countChanges(changes), changes },
    findings,
  }
}

function countChanges(changes: ProofChange[]) {
  const count = (state: ChangeState) => changes.filter((item) => item.state === state).length
  return {
    preserved: count('preserved'),
    added: count('added'),
    approved: count('approved'),
    review: count('review'),
    weakened: count('weakened'),
    changed: count('changed'),
    lost: count('lost'),
  }
}

function summarize(context: MaintenanceContext, proofs: RequirementProof[]) {
  const count = (state: RequirementProof['state']) =>
    proofs.filter((item) => item.state === state).length
  const covered = new Set(proofs.map(({ requirement }) => requirement.rule))
  return {
    proven: count('proven'),
    failed: count('failed'),
    missing: count('missing'),
    doubtful: count('doubtful'),
    'not-executed': count('not-executed'),
    requirements: proofs.length,
    rulesWithoutRequirement: context.catalog.rules
      .map(({ code }) => code)
      .filter((code) => !covered.has(code))
      .sort(compareText),
  }
}

function identify({ current }: MaintenanceContext): ProofReport['evidence'] {
  if (!current) return null
  const { id, batch, freshness } = current
  return { id, delivery: batch.delivery, testRevision: batch.scope.testRevision, freshness }
}

function statusOf(report: Omit<ProofReport, 'status'>): ProofReport['status'] {
  const changes = report.comparison?.changes ?? []
  const broken = changes.filter(({ state }) => BLOCKING.includes(state))
  if (broken.some(({ mandatory, critical }) => mandatory || critical)) return 'blocked'
  const doubt =
    broken.length > 0 ||
    changes.some(({ state }) => state === 'review') ||
    report.proofs.some((item) => item.requirement.mandatory && item.state !== 'proven') ||
    report.findings.length > 0 ||
    report.summary.rulesWithoutRequirement.length > 0 ||
    report.evidence?.freshness !== 'current'
  return doubt ? 'review' : 'complete'
}

function findingKey({ code, requirement, rule, file, message }: MaintenanceFinding) {
  return JSON.stringify([code, requirement ?? '', rule ?? '', file ?? '', message])
}

/**
 * Report which proofs the current run gives and what was lost since the baseline. A green run
 * with fewer comparisons, or with a swapped critical expectation, is blocked, and no status grants
 * acceptance.
 */
export function reportProofs(context: MaintenanceContext): ProofReport {
  const proofs = [...context.requirements.requirements]
    .sort(byLabel)
    .map((item) => assessCurrent(item, context.current))
  const { comparison, findings } = compare(context, proofs)
  const report: Omit<ProofReport, 'status'> = {
    schema: 1,
    kind: 'automation-proofs',
    acceptance: 'not-granted',
    evidence: identify(context),
    summary: summarize(context, proofs),
    proofs: proofs.map(viewProof),
    comparison,
    findings: [...context.findings, ...findings].sort((left, right) =>
      compareText(findingKey(left), findingKey(right)),
    ),
  }
  return { ...report, status: statusOf(report) }
}
