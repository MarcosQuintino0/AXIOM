import type {
  NativeAttempt,
  PhaseReading,
  Reading,
} from '../api/capture/runner/api-capture-model.js'
import type { Attempt, Batch, Scalar, Subject, Terminal } from '../diagnostics/types.js'
import type { Family } from '../risk/families.js'
import type { Operation } from '../risk/input.js'
import type { CatalogManifest, ResolvedCatalogRule } from '../rules/model.js'
import type { inventoryCases } from '../standards/inventory.js'
import type { CoverageInput } from './coverage/model.js'

export const STEPS = ['preparation', 'action', 'readback', 'cleanup'] as const
/** Moment of the test in which a proof is due. It is not the review, the run or the approval. */
export type Step = (typeof STEPS)[number]

/** One proof that a rule requires under one condition. `expected` never leaves the process. */
export interface Requirement {
  id: string
  rule: string
  /** Revision of the rule source that this requirement was written for. */
  revision: string
  /** Operation ID of the requirements or risk file. */
  operation: string
  family: Family
  kind: 'field' | 'effect'
  condition: string
  step: Step
  subject: Subject
  /** Alias of the entity whose identity the capture must confirm. */
  entity?: string
  expected: Scalar
  /** The expected value is the identity bound to `entity` in each attempt; `expected` is null. */
  expectedFrom?: 'entity'
  /** Minimum number of confirmed comparisons in every attempt. */
  times: number
  mandatory: boolean
  case: string
  /** Criterion label written in the capture. Defaults to the rule code. */
  criterion: string
  /** Regression that this proof guards, as the team names it. */
  protects?: string
  /** Opt-in: any change of this proof needs a decision that restates the new expected value. */
  critical?: true
}

/** Ordered states that one entity must be observed in, inside a single attempt of one case. */
export interface TransitionRequirement {
  id: string
  rule: string
  revision: string
  case: string
  target: string
  field: string
  entity: string
  sequence: Scalar[]
  /** One persistence target per state. It turns on the step-by-step evaluation. */
  targets?: string[]
}

/** Join an operation ID to the method and path found in the inventory and to its client files. */
export interface OperationLink {
  id: string
  endpoint: string
  clients: string[]
}

export interface RequirementSet {
  author: string
  operations: OperationLink[]
  requirements: Requirement[]
  transitions: TransitionRequirement[]
}

export interface AttemptEvidence {
  attempt: Attempt
  terminal: Terminal
  nativeStatus: NativeAttempt['status']
  phases: PhaseReading[]
  readings: Reading[]
}

/** One execution, converted by the official API capture and never merged with another one. */
export interface EvidenceRun {
  /** Playwright project selected from the capture. Empty for the unnamed project. */
  nativeProject?: string
  id: string
  batch: Batch
  attempts: AttemptEvidence[]
  foreignAttempts: number
  /** Whether the run is of the delivery and test revision under evaluation. */
  freshness: 'current' | 'other-revision' | 'not-declared'
}

export type ProofState = 'proven' | 'failed' | 'missing' | 'doubtful' | 'not-executed'

export interface AttemptProof {
  attempt: Attempt
  state: ProofState
  /** Stable machine code. Never carries an observed or expected value. */
  reason: string
  matches: number
}

/** Whether one requirement was proven by a run. A proven requirement is not an approval. */
export interface RequirementProof {
  requirement: Requirement
  state: ProofState
  reason: string
  attempts: AttemptProof[]
}

export interface MaintenanceFinding {
  severity: 'blocker' | 'review'
  code: string
  message: string
  rule?: string
  requirement?: string
  file?: string
}

export const APPROVED_CHANGES = ['removed', 'weakened', 'changed'] as const

/** Decision that the reviewer keeps outside the suite about one requirement of the baseline. */
export interface ProofApproval {
  requirement: string
  kind: (typeof APPROVED_CHANGES)[number]
  reviewer: string
  reason: string
  /** Rule revision that supports the change. */
  revision: string
  /** New expectation derived by the reviewer from the rule. Never shown in a report. */
  expectation?: Pick<Requirement, 'expected' | 'expectedFrom'>
}

export interface Trial {
  requirement: string
  correct: string
  defective: string
  /** Correct but different implementation: a failure here is a false positive. */
  control?: string
}

/** Paths of one maintenance request. Suite files are relative to the project, the others to QA. */
export interface MaintenanceRequest {
  project: string
  profile?: string
  specRoot?: string
  rules: string
  requirements: string
  /** Same file as `automation risk plan`. */
  operations?: string
  /** Same inputs as `automation api discover`. */
  inventory?: string
  catalog?: string
  under?: { delivery: string; testRevision: string }
  evidence: EvidenceSource[]
  current?: string
  baseline?: { evidence: string; requirements: string; rules?: string }
  approvals?: string
  /** Links between planned items (fields and access) and requirements. */
  coverage?: string
  contract?: { before: string; after: string }
  changedFiles: string[]
  trials: Trial[]
  /** Evidence IDs from the oldest to the newest. */
  history: string[]
}

export type EvidenceSource =
  { id: string; plan: string; report: string } | { id: string; normalized: string }

export interface MaintenanceContext {
  root: string
  request: MaintenanceRequest
  inventory: ReturnType<typeof inventoryCases>
  catalog: Pick<CatalogManifest, 'title' | 'domains'> & { rules: ResolvedCatalogRule[] }
  requirements: RequirementSet
  operations: Operation[]
  evidence: ReadonlyMap<string, EvidenceRun>
  current: EvidenceRun | undefined
  baseline:
    | {
        requirements: RequirementSet
        evidence: EvidenceRun
        rules: CatalogManifest['rules'] | undefined
      }
    | undefined
  approvals: ProofApproval[]
  /** Absent when the request names no coverage file: not informed, never zero. */
  coverage?: CoverageInput
  findings: MaintenanceFinding[]
}
