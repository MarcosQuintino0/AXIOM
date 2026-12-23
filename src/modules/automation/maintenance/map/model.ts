import type { PhaseReading } from '../../api/capture/runner/api-capture-model.js'
import type { Attempt } from '../../diagnostics/types.js'
import type { Risk } from '../../risk/families.js'
import type { ResolvedCase } from '../../rules/model.js'
import type { CoverageView } from '../coverage/model.js'
import type { MaintenanceFinding, ProofState, Step } from '../model.js'
import type {
  ComparisonSummary,
  EfficacyReport,
  ImpactReport,
  MaintenanceItem,
  ProofChange,
  ProofReport,
  ProtectedHistory,
  RequirementView,
  TaskSummary,
  TransitionView,
  TrialView,
} from '../reports.js'
import type { Classification, RiskCounts } from '../risks/model.js'
import type { Discovered, Discovery } from '../risks/union.js'

export type { Discovery }
type Criterion = Discovered['criteria'][number]

/** Outputs that the map composes. It never recomputes what they decided. */
export interface MapParts {
  discovery: Discovery | null
  proofs: ProofReport
  efficacy: EfficacyReport
  impact: ImpactReport
  /** Absent means "not informed", never zero. */
  comparisons?: ComparisonSummary
  tasks?: TaskSummary
}

export interface CaseLinks {
  linked: number
  /** Cases of the operation's rules that no requirement of this operation names. */
  withoutRequirement: string[]
  /** Requirement IDs whose case the static inventory did not find. */
  missingFromInventory: string[]
}

export type GapKind =
  | 'failing'
  | 'doubtful'
  | 'missing-proof'
  | 'missing-case'
  | 'no-rule'
  | 'no-requirement'
  | 'family-gap'
  | 'no-plan'

export interface GapItem {
  anchor: string
  operation: string
  level: Risk | null
  /** Where the level came from: the risk file, the proposal or neither. */
  basis: 'declared' | 'proposed' | 'pending'
  kind: GapKind
  detail: string
  next: string
}

/** Short status of the other rounds. Null means that the summary was not informed. */
interface Rounds {
  comparisons: ComparisonSummary | null
  risks: RiskCounts
  tasks: TaskSummary | null
}

export type MapStatus = 'blocked' | 'review' | 'complete'

/** Official product map data, copied as received and never recomputed. */
export type OfficialRow = Pick<
  Criterion,
  'criterion' | 'revision' | 'authority' | 'covered' | 'execution'
>

export interface SourceRef {
  id: string
  path: string | null
  pointer: string | null
  line: number | null
}

export interface ExecutionNode {
  attempt: Attempt
  terminal: string
  nativeStatus: string
  phases: PhaseReading[]
}

export interface RequirementNode {
  requirement: RequirementView
  proof: { state: ProofState; reason: string }
  /** Authority of the official criterion with the rule code and revision, when there is one. */
  approval: string | null
  testReview: 'reviewed-in-map' | null
  attempts: (ExecutionNode & {
    proof: { state: ProofState; reason: string; matches: number } | null
  })[]
  efficacy: { state: TrialView['state']; reason: string } | null
}

export interface CaseNode {
  id: string
  spec: string | null
  state: ResolvedCase['state'] | 'outside-rule'
  executions: ExecutionNode[]
  steps: { step: Step; requirements: RequirementNode[] }[]
  transitions: TransitionView[]
}

export interface RuleNode {
  code: string
  title: string
  description: string
  source: { title: string; revision: string; path: string | null }
  gap: string | null
  pending: string | null
  efficacy: EfficacyReport['rules'][number] | null
  cases: CaseNode[]
}

export type CellStatus =
  | 'proven'
  | 'failed'
  | 'doubtful'
  | 'gap'
  | 'declared'
  | 'not-applicable'
  | 'recommended'
  | 'not-assessed'

export interface FamilyCell {
  family: string
  status: CellStatus
  reason: string | null
  /** Set when a written justification was refused because the family is mandatory. */
  contested: boolean
  requirements: string[]
}

export interface Pendency {
  code: string
  detail: string | null
}

/**
 * `confirmed`: a contract source declares it. `candidate`: only a static hint of code or document.
 * `unknown`: no source of the inventory shows it, or there is no inventory.
 */
export type Presence = 'confirmed' | 'candidate' | 'unknown'

export interface OperationNode {
  anchor: string
  endpoint: string | null
  ids: string[]
  sources: SourceRef[]
  inInventory: boolean
  presence: Presence
  official: OfficialRow[]
  possibleAliases: string[]
  clients: string[]
  risk: string | null
  rules: RuleNode[]
  cases: string[]
  families: FamilyCell[]
  queue: number[]
  pendencies: Pendency[]
  classification: Classification
  links: CaseLinks
}

export interface MapSummary {
  operations: number
  operationsInInventory: number
  operationsWithoutRule: number
  rules: number
  rulesWithoutOperation: number
  requirements: number
  requirementsWithoutOperation: number
  proofs: Record<ProofState, number>
  familyGaps: number
  queue: number
  notAssessedCells: number
  operationsWithoutPlan: number
  requirementsWithoutCase: number
  presence: Record<Presence, number>
}

export interface ApiMap {
  schema: 1
  kind: 'automation-api-map'
  project: string
  status: MapStatus
  acceptance: ProofReport['acceptance']
  delivery: {
    evidence: ProofReport['evidence']
    runs: string[]
    inventory: Discovery['delivery'] | null
  }
  summary: MapSummary
  families: { id: string; label: string }[]
  operations: OperationNode[]
  semOperacao: { rules: RuleNode[]; requirements: RequirementNode[] }
  comparison: (Omit<NonNullable<ProofReport['comparison']>, 'changes'> & Changes) | null
  history: ProtectedHistory[]
  queue: MaintenanceItem[]
  impact: Pick<ImpactReport, 'status' | 'scope' | 'changes' | 'retest'>
  efficacy: Pick<EfficacyReport, 'status' | 'rules' | 'transitions' | 'trials'>
  findings: MaintenanceFinding[]
  limitations: string[]
  gaps: GapItem[]
  rounds: Rounds
  /** Null means that no coverage file was informed. */
  coverage: CoverageView | null
}

interface Changes {
  changes: ProofChange[]
}
