export const ownershipKinds = ['own', 'other', 'shared', 'not-applicable'] as const
export const sessionKinds = [
  'absent',
  'valid',
  'expired',
  'not-yet-valid',
  'revoked',
  'logged-out',
  'malformed',
] as const
export const csrfConditions = ['valid', 'absent', 'invalid'] as const
export const cookieAttributeNames = ['HttpOnly', 'Secure', 'SameSite', 'Path'] as const

export type Ownership = (typeof ownershipKinds)[number]
export type Session = (typeof sessionKinds)[number]
export type CsrfCondition = (typeof csrfConditions)[number]
export type CookieAttribute = (typeof cookieAttributeNames)[number]
export type DecisionValue = 'allow' | 'deny' | 'undecided'
export type CaseStatus = 'planned' | 'missing' | 'unknown'

export interface AccessOperation {
  id: string
  endpoint?: string
  effect: 'read' | 'write'
  credentials: 'none' | 'header' | 'cookie'
  csrf: 'yes' | 'no' | 'unknown'
  ownerships: Ownership[]
  cookieAttributes?: { attributes: CookieAttribute[]; approvedBy: string }
}

export interface AccessProfile {
  id: string
  anonymous: boolean
}

export interface ExpectedObservation {
  status?: number
  observable: string
}

export interface AccessDecision {
  operation: string
  profile: string
  ownership: Ownership
  session: Session
  csrf?: CsrfCondition
  decision: DecisionValue
  rule: string
  revision: string
  source: string
  approval: { status: 'approved'; approvedBy: string } | { status: 'pending' }
  expected?: ExpectedObservation
}

export interface AccessExclusion {
  operation: string
  profile: string
  ownership: Ownership | '*'
  session: Session | '*'
  csrf?: CsrfCondition | '*'
  reason: string
}

export interface AccessMatrix {
  schema: 1
  revision: string
  operations: AccessOperation[]
  profiles: AccessProfile[]
  sessions: Session[]
  decisions: AccessDecision[]
  notApplicable: AccessExclusion[]
}

/** One applicable or excluded point of the decision matrix. */
export interface Combination {
  id: string
  operation: string
  profile: string
  ownership: Ownership
  session: Session
  csrf?: CsrfCondition
}

export interface AccessCase extends Combination {
  definition: string
  endpoint?: string
  decision?: DecisionValue
  status: CaseStatus
  expected?: ExpectedObservation
  requiresProof: string[]
  cookieAttributes?: CookieAttribute[]
  questions: string[]
}

export interface ExcludedCombination extends Combination {
  kind: 'structural' | 'declared'
  reason: string
}

export type ConflictCode =
  | 'duplicate'
  | 'contradiction'
  | 'unused-decision'
  | 'excluded-decision'
  | 'unused-exclusion'
  | 'csrf-without-cookie'
  | 'no-cases'

export interface AccessConflict {
  code: ConflictCode
  id: string
  message: string
}

export interface StatusCounts {
  planned: number
  missing: number
  unknown: number
  excluded: number
}

export interface OperationSummary {
  operation: string
  endpoint?: string
  effect: 'read' | 'write'
  counts: StatusCounts
  questions: string[]
}

export interface DecisionChange {
  id: string
  before?: DecisionValue[]
  after?: DecisionValue[]
  needsReview: boolean
}

export interface AccessChanges {
  previousRevision: string
  added: DecisionChange[]
  removed: DecisionChange[]
  changed: DecisionChange[]
}

export interface AccessPlan {
  kind: 'automation-access-plan'
  schema: 1
  revision: string
  status: 'blocked' | 'review' | 'complete'
  acceptance: 'not-granted'
  operations: OperationSummary[]
  cases: AccessCase[]
  excluded: ExcludedCombination[]
  conflicts: AccessConflict[]
  omittedSessions: Session[]
  counts: StatusCounts & { conflicts: number }
  changes?: AccessChanges
}
