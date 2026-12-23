import type { AccessPlan } from '../../access/index.js'
import type { CandidatesReport } from '../../risk/candidates/index.js'
import type { ProofState } from '../model.js'

export const COVERAGE_KINDS = ['field', 'access'] as const
export type CoverageKind = (typeof COVERAGE_KINDS)[number]

/** Declaration that one requirement proves one planned item. It never proves anything by itself. */
export interface CoverageLink {
  kind: CoverageKind
  id: string
  /** Definition hash of the item when somebody reviewed the link. */
  definition: string
  requirement: string
  /** Part of an access case that the requirement proves. Absent for fields. */
  proves?: string
}

/** Plans recomputed from their inputs, never read from a saved report. */
export interface CoverageInput {
  fields: CandidatesReport | null
  access: AccessPlan | null
  links: CoverageLink[]
}

export const COVERAGE_STATES = [
  'conflict',
  'stale',
  'mismatch',
  'ambiguous',
  'failed',
  'doubtful',
  'partial',
  'unproven',
  'unlinked',
  'undecided',
  'proven',
] as const
/** Worst first. Only `proven` is a proof; every other state says why there is none. */
export type CoverageState = (typeof COVERAGE_STATES)[number]

/** Path from a link to the comparison and to every attempt that was judged. */
export interface CoverageProof {
  requirement: string
  proves: string | null
  comparison: string | null
  state: ProofState | null
  attempts: { run: string; repeat: number; retry: number; state: ProofState }[]
}

export interface CoverageItem {
  kind: CoverageKind
  id: string
  operation: string
  endpoint: string | null
  /** Location and name of the field, or the profile, ownership and session conditions. */
  subject: string
  /** Technique of the candidate, or the approved decision when there is one. */
  aspect: string | null
  mandatory: boolean
  state: CoverageState
  /** Parts of an access case that no linked requirement proves. */
  missing: string[]
  proofs: CoverageProof[]
}

export type CoverageCounts = Record<CoverageState, number> & { total: number }

export interface CoverageView {
  /** Null means that the plan was not informed, which is different from zero items. */
  counts: { fields: CoverageCounts | null; access: CoverageCounts | null }
  items: CoverageItem[]
  /** Planned combinations have no proof link: these totals are only a declaration. */
  combinations: { operation: string; complete: boolean; cases: number; uncovered: number }[]
  /** Links whose item is not in the current plans. */
  unknownLinks: { kind: CoverageKind; id: string; requirement: string }[]
  /** Problems of the plans themselves, by plan and without their content. */
  blockers: { fields: number; access: number }
  /** Candidates that the budget left out of the plan. They stay in `items` as well. */
  accessQuestions: number
  dropped: number
}
