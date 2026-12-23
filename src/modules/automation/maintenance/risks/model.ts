import type { Risk } from '../../risk/families.js'

/** One declared or structural fact used by a proposal. */
export interface RiskSignal {
  /** Stable machine code. */
  code: string
  /** Level that the signal supports, or null when it only raises a question. */
  level: Risk | null
  /** Portuguese explanation built from closed vocabulary and counts. */
  justification: string
}

export type RiskStatus = 'declared' | 'proposal' | 'divergent' | 'pending'

/** Deterministic proposal for one operation. It never replaces the declared risk. */
export interface Classification {
  proposed: Risk | null
  declared: Risk | null
  status: RiskStatus
  signals: RiskSignal[]
  /** Questions that a person has to answer. Always present for a pending operation. */
  questions: string[]
}

export interface RiskRow extends Classification {
  endpoint: string | null
  ids: string[]
  approval: 'not-granted'
}

export interface RiskCounts {
  operations: number
  /** Count of rows by the higher of declared and proposed risk; `pending` has neither. */
  levels: Record<Risk | 'pending', number>
  statuses: Record<RiskStatus, number>
}

/** Output of `automation maintenance risks`. */
export interface RiskReport {
  schema: 1
  kind: 'automation-risks'
  status: 'review' | 'complete'
  counts: RiskCounts
  rows: RiskRow[]
  limitations: string[]
}
