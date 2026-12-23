import { attemptKey } from '../../diagnostics/identity.js'
import type { AttemptEvidence, MaintenanceContext, Requirement } from '../model.js'
import { STEPS } from '../model.js'
import type { ProofView, TrialView } from '../reports.js'
import { compareText, viewRequirement } from '../view.js'
import type {
  CaseNode,
  ExecutionNode,
  MapParts,
  OfficialRow,
  RequirementNode,
  RuleNode,
} from './model.js'

type Rule = MaintenanceContext['catalog']['rules'][number]

/** Lookups shared by every node, built once per map. */
export interface Index {
  context: MaintenanceContext
  parts: MapParts
  proofs: Map<string, ProofView>
  attempts: Map<string, AttemptEvidence[]>
  criteria: Map<string, (OfficialRow & { bindings: string[] })[]>
}

/** Index the reports by requirement, case and official criterion. */
export function indexParts(context: MaintenanceContext, parts: MapParts): Index {
  const rows = [
    ...(parts.discovery?.operations.flatMap(({ criteria }) => criteria) ?? []),
    ...(parts.discovery?.unassigned ?? []),
  ]
  return {
    context,
    parts,
    proofs: new Map(parts.proofs.proofs.map((proof) => [proof.requirement.id, proof])),
    attempts: Map.groupBy(context.current?.attempts ?? [], (item) => item.attempt.caseId),
    criteria: Map.groupBy(rows, (row) => row.criterion),
  }
}

function execution({ attempt, terminal, nativeStatus, phases }: AttemptEvidence): ExecutionNode {
  return {
    attempt,
    terminal: terminal.kind,
    nativeStatus,
    phases: phases.map(({ phase, status }) => ({ phase, status })),
  }
}

function executionsOf(index: Index, caseId: string) {
  return (index.attempts.get(caseId) ?? [])
    .map(execution)
    .sort((left, right) => compareText(attemptKey(left.attempt), attemptKey(right.attempt)))
}

/** Attempts judged by the proof, plus any execution of the case that the proof did not list. */
function requirementAttempts(index: Index, item: Requirement) {
  const executions = executionsOf(index, item.case)
  const judged = index.proofs.get(item.id)?.attempts ?? []
  const byKey = new Map(judged.map((entry) => [attemptKey(entry.attempt), entry]))
  const seen = new Set(executions.map(({ attempt }) => attemptKey(attempt)))
  const unreported = judged
    .filter(({ attempt }) => !seen.has(attemptKey(attempt)))
    .map(({ attempt }) => ({
      attempt,
      terminal: 'not-reported',
      nativeStatus: 'not-reported',
      phases: [],
    }))
  return [...executions, ...unreported].map((entry) => {
    const found = byKey.get(attemptKey(entry.attempt))
    const proof = found
      ? { state: found.state, reason: found.reason, matches: found.matches }
      : null
    return { ...entry, proof }
  })
}

// Contradictory evidence takes precedence, regardless of the order of the trials.
function summaryTrial(trials: TrialView[], requirement: string) {
  const rank: TrialView['state'][] = ['false-positive', 'not-detected', 'demonstrated', 'pending']
  return trials
    .filter((trial) => trial.requirement === requirement)
    .sort(
      (a, b) => rank.indexOf(a.state) - rank.indexOf(b.state) || compareText(a.reason, b.reason),
    )[0]
}

/** Describe one requirement with its separate facts, without the expected value. */
export function requirementNode(index: Index, item: Requirement): RequirementNode {
  const proof = index.proofs.get(item.id)
  const official = (index.criteria.get(item.rule) ?? []).filter(
    (row) => row.revision === item.revision,
  )
  const trial = summaryTrial(index.parts.efficacy.trials, item.id)
  const authorities = [...new Set(official.map((row) => row.authority))].sort(compareText)
  return {
    requirement: viewRequirement(item),
    proof: {
      state: proof?.state ?? 'not-executed',
      reason: proof?.reason ?? 'not-reported',
    },
    // Disagreeing criteria give the least favourable authority instead of the first one.
    approval: authorities.find((value) => value !== 'approved') ?? authorities[0] ?? null,
    testReview: official.some((row) => row.bindings.length) ? 'reviewed-in-map' : null,
    attempts: requirementAttempts(index, item),
    efficacy: trial ? { state: trial.state, reason: trial.reason } : null,
  }
}

function caseNode(index: Index, rule: Rule, id: string, requirements: Requirement[]): CaseNode {
  const linked = rule.cases.find((entry) => entry.id === id)
  const own = requirements.filter((item) => item.case === id)
  return {
    id,
    spec: linked?.spec ?? null,
    state: linked?.state ?? 'outside-rule',
    executions: executionsOf(index, id),
    steps: STEPS.map((step) => ({
      step,
      requirements: own
        .filter((item) => item.step === step)
        .sort((left, right) => compareText(left.id, right.id))
        .map((item) => requirementNode(index, item)),
    })).filter((group) => group.requirements.length),
    transitions: index.parts.efficacy.transitions.filter(
      (entry) => entry.rule === rule.code && entry.case === id,
    ),
  }
}

/** Build rule -> case -> requirement for one scope; only the given requirements are nested. */
export function ruleNode(index: Index, rule: Rule, requirements: Requirement[]): RuleNode {
  const own = requirements.filter((item) => item.rule === rule.code)
  const transitions = index.parts.efficacy.transitions.filter((entry) => entry.rule === rule.code)
  const ids = [
    ...new Set([
      ...rule.cases.map((entry) => entry.id),
      ...own.map((item) => item.case),
      ...transitions.map((entry) => entry.case),
    ]),
  ].sort(compareText)
  return {
    code: rule.code,
    title: rule.title ?? rule.name,
    description: rule.description,
    source: {
      title: rule.source.title,
      revision: rule.source.revision,
      path: rule.source.path ?? null,
    },
    gap: rule.gap ?? null,
    pending: rule.pending ?? null,
    efficacy: index.parts.efficacy.rules.find((entry) => entry.code === rule.code) ?? null,
    cases: ids.map((id) => caseNode(index, rule, id, own)),
  }
}
