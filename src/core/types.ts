import type { ComparisonEntry, ComparisonTarget } from '../contracts/comparison.js'
import type { AnalysisSnapshot, IntelligenceSummary, OperationLead } from '../contracts/evidence.js'
import type {
  CoverageLedger,
  DispatchBatch,
  ExperimentStep,
  ExplorationSummary,
  OmittedRisks,
  Operation,
  Risk,
  RunRecord,
  TeamJob,
  UsageEntry,
} from '../contracts/planning.js'
import type { Delivery } from '../contracts/product-map.js'
import type { ReviewEvidenceHost } from '../contracts/review-evidence.js'

/** Limits shared by planning, execution, and reporting. */
export interface MissionBudget {
  maxRuns?: number
  maxSteps?: number
  maxMinutes?: number
  maxTokens?: number
  reserveTokens?: number
  maxAgents?: number
}

/**
 * A strict prerequisite: the child risk waits until the parent risk is proven by
 * a sealed, passed run with these exact steps and source, crediting the parent at
 * the 1-based assertion `position`. Unlike the advisory `Risk.after`, it blocks work.
 */
export interface TaskRequirement {
  parent: string
  child: string
  source: string
  position: number
  steps: ExperimentStep[]
}

/** Mission configuration read from the operator-owned JSON file. */
export interface Mission {
  url?: string
  mode: 'ticket' | 'explore'
  prompt?: string
  sources?: string[]
  database?: { path: string; tables: Record<string, string[]> }
  comparison?: { targets: ComparisonTarget[]; versionCheck?: unknown }
  project?: string
  version?: string
  mapDelivery?: Delivery
  retestEffects?: Record<
    string,
    { source: string; target: string; from: string; to: string; protected: string[] }
  >
  setup?: string
  output?: string
  blind?: boolean
  repositories?: { path: string; name?: string; base?: string; head?: string }[]
  models?: Record<string, string>
  pricing?: { input: number; cached: number; output: number; currency: string }
  ticket?: {
    id?: string
    title?: string
    description?: string
    acceptanceCriteria?: string[]
    zohoItemId?: string
  }
  budget?: MissionBudget
  /** Strict task prerequisites. Read at runtime as untrusted input and validated fail-closed. */
  requirements?: TaskRequirement[]
  documents?: string[]
  authorized?: boolean
  environment?: string
}

/** Events are append-only. Older sessions may omit the duration. */
export interface CommandEvent {
  command: string
  status: string
  elapsedMs?: number
  at?: string
  usage?: {
    channel: 'mcp'
    tool: 'orient' | 'read' | 'lookup' | 'context' | 'run' | 'replay'
    reused: boolean
  }
}

/** A business claim saved before the first execution of a plan. */
export interface Hypothesis {
  id: string
  statement: string
  at: string
  source?: string | undefined
  expected?: string | undefined
  alternative?: string | undefined
}

/** Complete session schema, including optional records contributed by each command. */
export interface RunState {
  id: string
  missionHash: string
  opened: string
  runs: RunRecord[]
  events: CommandEvent[]
  hypotheses: Hypothesis[]
  schema?: 1
  closed?: string
  reportHash?: string
  comparisons?: ComparisonEntry[]
  improvementHash?: string
  improvement?: { count: number; status: string; at: string }
  analysis?: AnalysisSnapshot
  intelligence?: Partial<Record<'graph' | 'predict' | 'diagnose', IntelligenceSummary>>
  leads?: OperationLead[]
  offeredLeads?: string[]
  contextCalls: number

  candidates?: Risk[]
  coverage?: CoverageLedger
  operations?: Operation[]
  jobs?: TeamJob[]
  batches?: DispatchBatch[]
  usage?: UsageEntry[]
  omitted?: OmittedRisks
  exploration?: ExplorationSummary
}

/** One locked session. Flush before a potentially interruptible external operation. */
export interface RunContext {
  state: RunState
  dir: string
  mission: Mission
  root: string
  flush: () => void
  /**
   * Host-trusted review session facts. When absent, reviews stay declarative and
   * any requested verification fails closed.
   */
  reviewEvidence?: ReviewEvidenceHost
}
