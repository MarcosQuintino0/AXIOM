import type { Attempt } from '../diagnostics/types.js'
import type { MaintenanceFinding, ProofState, Step } from './model.js'

/** Requirement as shown in reports: every label and never the expected value. */
export interface RequirementView {
  id: string
  rule: string
  revision: string
  operation: string
  family: string
  kind: 'field' | 'effect'
  condition: string
  step: Step
  stage: string
  target: string
  field: string
  entity: string | null
  /** `entity` means the identity bound in each attempt, never a stored literal. */
  expectedType: 'text' | 'number' | 'boolean' | 'null' | 'entity'
  times: number
  mandatory: boolean
  case: string
  protects: string | null
  /** Present only when the author marked the proof as critical. */
  critical?: true
}

export interface ProofView {
  requirement: RequirementView
  state: ProofState
  reason: string
  attempts: { attempt: Attempt; state: ProofState; reason: string; matches: number }[]
}

export type ChangeState =
  'preserved' | 'added' | 'approved' | 'review' | 'weakened' | 'changed' | 'lost'

export interface ProofChange {
  state: ChangeState
  /** Requirement ID in the baseline, or in the current file when it was added. */
  requirement: string
  rule: string
  mandatory: boolean
  reason: string
  /** Short Portuguese explanation without values. */
  detail: string
  /** Current requirement that carries the proof, when it was found under another ID or case. */
  carriedBy?: string
  approval?: { reviewer: string; reason: string }
  /** Present when the baseline proof was critical: an unapproved break blocks, even if optional. */
  critical?: true
}

/** Counts that the local map shows about the comparison inventory. */
export interface ComparisonSummary {
  comparisons: number
  /** Distinct comparisons that no current requirement declares. */
  withoutRequirement: number
  /** Distinct comparisons that the current run confirms fewer times than the baseline. */
  reduced: number | null
  coverage: 'complete' | 'partial' | 'not-executed'
}

/** Counts that the local map shows about the work sheets for agents. */
export interface TaskSummary {
  items: number
  /** UTF-8 bytes of the smallest and the largest sheet; null when the queue is empty. */
  bytes: { smallest: number; largest: number } | null
  itemsWithOmissions: number
  redundancyCandidates: number
}

/** Round 1: proofs per requirement and their comparison with the baseline. */
export interface ProofReport {
  schema: 1
  kind: 'automation-proofs'
  /** `blocked` on unapproved loss or weakening of a mandatory proof, `review` on any doubt. */
  status: 'blocked' | 'review' | 'complete'
  /** The tool never grants acceptance, not even when every test is green. */
  acceptance: 'not-granted'
  evidence: { id: string; delivery: string; testRevision: string; freshness: string } | null
  summary: Record<ProofState, number> & { requirements: number; rulesWithoutRequirement: string[] }
  proofs: ProofView[]
  comparison: {
    baseline: string
    summary: Record<ChangeState, number>
    changes: ProofChange[]
  } | null
  findings: MaintenanceFinding[]
}

export interface ProtectedHistory {
  requirement: string
  protects: string
  rule: string
  /** One entry per run of the declared history, oldest first. */
  entries: { evidence: string; delivery: string; testRevision: string; state: ProofState }[]
  alert: 'lost-proof' | 'never-proven' | 'in-doubt' | null
}

export interface MaintenanceItem {
  position: number
  id: string
  risk: 'high' | 'medium' | 'low'
  certainty: 'confirmed' | 'ambiguous'
  /** What changed, in Portuguese and without values. */
  changes: string[]
  operation: string | null
  rules: { code: string; revision: string; title: string; source: string }[]
  requirements: string[]
  cases: { id: string; spec: string; reach: 'direct' | 'transitive' }[]
  files: string[]
  exceptions: string[]
  questions: string[]
  /** Smallest set of files that the maintainer needs to open. */
  context: string[]
}

/** Round 3: what a change reaches, in a deterministic order of work. */
export interface ImpactReport {
  schema: 1
  kind: 'automation-impact'
  status: 'blocked' | 'review' | 'no-impact'
  /** An ambiguous change widens the scope instead of guessing which cases it reaches. */
  scope: 'targeted' | 'widened'
  changes: { origin: 'contract' | 'rule' | 'file' | 'proof'; id: string; detail: string }[]
  queue: MaintenanceItem[]
  retest: { affected: string[]; onAcceptance: string[]; reason: string }
  history: ProtectedHistory[]
  findings: MaintenanceFinding[]
}

export interface TrialView {
  requirement: string
  rule: string
  state: 'demonstrated' | 'not-detected' | 'false-positive' | 'pending'
  reason: string
  evidence: { correct: string; defective: string; control: string | null }
  falsePositiveControl: 'passed' | 'failed' | 'pending'
}

export interface TransitionView {
  id: string
  rule: string
  case: string
  target: string
  field: string
  entity: string
  steps: number
  state: 'observed' | 'out-of-order' | 'incomplete' | 'not-executed'
  attempts: { attempt: Attempt; state: TransitionView['state']; reached: number }[]
}

/** Round 4: whether the proofs of each rule are known to detect a defect. */
export interface EfficacyReport {
  schema: 1
  kind: 'automation-efficacy'
  status: 'review' | 'complete'
  rules: {
    code: string
    state: 'demonstrated' | 'partial' | 'not-demonstrated' | 'pending'
    demonstrated: number
    requirements: number
    pending: string[]
  }[]
  trials: TrialView[]
  transitions: TransitionView[]
  findings: MaintenanceFinding[]
}
