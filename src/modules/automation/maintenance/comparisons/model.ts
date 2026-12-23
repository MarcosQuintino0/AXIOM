import type { Subject } from '../../diagnostics/types.js'
import type { EvidenceRun, MaintenanceFinding, Step } from '../model.js'
import type { ComparisonSummary } from '../reports.js'

export type ComparisonOutcome = 'match' | 'mismatch' | 'entity-mismatch'

/** How the readings of one row relate to the current requirements. */
export type ComparisonRelation = 'declared' | 'partially-declared' | 'without-requirement'

type StepReason = 'no-linked-requirement' | 'requirements-disagree'

/** Labels that identify one comparison. They never carry a value. */
export interface ComparisonLabel {
  criterion: string
  stage: Subject['stage']
  target: string
  field: string
  entity: string | null
}

/** Confirmed minimum per attempt in the baseline run and in the current run. */
export interface ConfirmedChange {
  before: number
  after: number
  /** Requirement IDs of the baseline linked to these readings. */
  baselineRequirements: string[]
  /** The baseline linked a requirement to these readings and the current file links none. */
  requirementLost: boolean
}

export interface ComparisonRow extends ComparisonLabel {
  case: string
  attempts: { planned: number; executed: number }
  /** Readings in each attempt, whatever their outcome. Attempts are never added up. */
  comparisons: { minimum: number; maximum: number }
  /** How many attempts had at least one reading with each outcome. */
  attemptsWithOutcome: Record<ComparisonOutcome, number>
  /** The row was compared with more than one expected value. The values are never shown. */
  expectationsVaried: boolean
  requirements: string[]
  step: Step | null
  stepReason: StepReason | null
  /** Null when the row only exists in the baseline. */
  relation: ComparisonRelation | null
  /** Null without a baseline or without a current run of the evaluated revision. */
  baseline: ConfirmedChange | null
}

/** One criterion, subject and entity across all cases, so that a moved case is judged once. */
export interface ComparisonTotal extends ComparisonLabel, ConfirmedChange {
  reduced: boolean
}

export interface CoverageGap {
  code: string
  message: string
  case: string | null
  requirement: string | null
  /** Attempts or items affected. */
  count: number
}

export interface ComparisonReport {
  schema: 1
  kind: 'automation-comparisons'
  acceptance: 'not-granted'
  status: 'review' | 'complete'
  evidence: {
    id: string
    delivery: string
    testRevision: string
    freshness: EvidenceRun['freshness']
  } | null
  baseline: string | null
  coverage: {
    state: ComparisonSummary['coverage']
    gaps: CoverageGap[]
    /** Fixed limit of the inventory, repeated in every report. */
    limit: string
  }
  summary: ComparisonSummary
  rows: ComparisonRow[]
  /** Null without a baseline or without a current run of the evaluated revision. */
  totals: ComparisonTotal[] | null
  findings: MaintenanceFinding[]
}
