import type { PhaseReading } from '../../api/capture/runner/api-capture-model.js'
import type { discoverApi } from '../../api/discovery.js'
import type { Attempt } from '../../diagnostics/types.js'
import type { ResolvedCase } from '../../rules/model.js'
import type { MaintenanceFinding, ProofState, Step } from '../model.js'
import type {
  EfficacyReport,
  ImpactReport,
  MaintenanceItem,
  ProofChange,
  ProofReport,
  ProtectedHistory,
  RequirementView,
  TransitionView,
  TrialView,
} from '../reports.js'

export type Discovery = Awaited<ReturnType<typeof discoverApi>>
type DiscoveredOperation = Discovery['operations'][number]
type Criterion = DiscoveredOperation['criteria'][number]

/** Outputs that the map composes. It never recomputes what they decided. */
export interface MapParts {
  discovery: Discovery | null
  proofs: ProofReport
  efficacy: EfficacyReport
  impact: ImpactReport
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

export interface OperationNode {
  anchor: string
  endpoint: string | null
  ids: string[]
  sources: SourceRef[]
  inInventory: boolean
  official: OfficialRow[]
  possibleAliases: string[]
  clients: string[]
  risk: string | null
  rules: RuleNode[]
  cases: string[]
  families: FamilyCell[]
  queue: number[]
  pendencies: Pendency[]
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
}

interface Changes {
  changes: ProofChange[]
}
