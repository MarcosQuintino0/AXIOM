type Risk = 'high' | 'medium' | 'low'
type Decision = 'automate' | 'clarify' | 'investigate' | 'blocked' | 'manual' | 'skip'
type SourceKind = 'approved_rule' | 'inference' | 'implementation' | 'measurement'
export type Source = { id: string; reference: string; kind: SourceKind }
export type Actors = {
  planner: string
  critic: string
  author: string
  reviewer: string
  owner: string
  adjudicator?: string
}

export type Budget = {
  maxEvents: number
  maxWorkUnits: number
  maxElapsedMs: number
  maxReturnsPerStageItem: number
}

export type Mission = {
  id: string
  objective: string
  environment: string
  operations: string[]
  sources: Source[]
  actors: Actors
  startedAt: string
  budget: Budget
}

export type Proposal = {
  id: string
  operationId: string
  effectId: string
  condition: string
  expected?: string
  risk: Risk
  evidence: string
  fault: string
  sourceRefs: string[]
}

export type Scenario = Proposal & {
  candidateIds: string[]
  decision: Decision
  reason: string
  criterion?: { id: string; revision: string }
  basis?: string
  ruleRevision?: string
}

export type Issue = { key: string; detail: string; evidence: string; closeWhen: string }
export type EventHeader = {
  id: string
  missionId: string
  at: string
  actor: string
  units: number
}
type Analysis = { type: 'analysis'; context: string; candidates: Proposal[] }
type Reconcile = {
  type: 'reconcile'
  revision: number
  reason: string
  cases: Scenario[]
  addresses: string[]
}
type PlanReview = { type: 'plan_review'; caseId: string; caseRevision: number } & (
  | { verdict: 'approve'; rationale: string; expected?: string; basis?: string }
  | { verdict: 'revise' | 'rule_conflict'; issue: Issue }
)
type AttemptStart = {
  type: 'start_attempt'
  caseId: string
  caseRevision: number
  attemptId: string
  specRef: string
  specRevision: string
}
type AttemptResult = {
  type: 'record_attempt'
  attemptId: string
  outcome: 'recorded' | 'interrupted'
  evidence: string
}
type ProofReview = { type: 'proof_review'; attemptId: string } & (
  | { verdict: 'accept'; rationale: string; evidence: string }
  | { verdict: 'implementation' | 'omission' | 'product' | 'technical'; issue: Issue }
)
type Resolution = {
  type: 'resolve'
  caseId: string
  issueId: string
  disposition: 'reopen' | 'defer'
  reason: string
  evidence: string
  ruling?: { expected: string; ruleRevision: string }
}

export type Event = EventHeader &
  (
    | Analysis
    | Reconcile
    | PlanReview
    | AttemptStart
    | AttemptResult
    | ProofReview
    | Resolution
    | { type: 'pause' | 'resume'; reason: string }
  )

export type IssueStage = 'plan' | 'proof'
type IssueKind = 'revision' | 'rule' | 'investigation' | 'technical' | 'disposition'
export type CaseStatus =
  | 'plan_review'
  | 'replan'
  | 'author'
  | 'attempt_open'
  | 'proof_review'
  | 'complete'
  | 'disposed'
  | 'rule_owner'
  | 'recovery'
  | 'investigation'
  | 'third_opinion'
  | 'return_limit'
  | 'deferred'

export type OpenIssue = Issue & {
  eventId: string
  openedBy: string
  stage: IssueStage
  kind: IssueKind
}

/** Latest decision that reopened an issue, kept apart from the published case state. */
type Reopening = Pick<EventHeader, 'actor' | 'at'> &
  Pick<Resolution, 'reason' | 'evidence'> & { eventId: string }

export type CaseState = {
  scenario: Scenario
  revision: number
  status: CaseStatus
  changeEvent: string
  required: boolean
  issue?: OpenIssue
  ruling?: EventHeader & NonNullable<Resolution['ruling']>
  lastAttempt?: string
  reviewEvent?: string
}

type Attempt = AttemptStart &
  EventHeader & { result?: AttemptResult & EventHeader; review?: ProofReview & EventHeader }

export type Workflow = {
  mission: Mission
  analyses: Map<string, Analysis & EventHeader>
  cases: Map<string, CaseState>
  fingerprints: Map<string, Set<string>>
  returns: Map<string, number>
  attempts: Map<string, Attempt>
  /** Keyed by the event ID of the criticism each decision answered. */
  reopenings: Map<string, Reopening>
  planRevision: number
  frozenRevision: number
  pause?: EventHeader & { reason: string }
}

export type WorkflowInput = {
  schemaVersion: 1
  mission: Mission
  asOf?: string
  events: Event[]
}
