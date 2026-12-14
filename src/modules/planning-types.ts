/** The ordering assigned to a risk, rule, or operation. */
export type Priority = 'low' | 'medium' | 'high'
/** The outcome of an assertion that reached the product. */
export type AssertionOutcome = 'passed' | 'failed'
/** Named properties and array indices into a captured value. */
export type PropertyPath = (string | number)[]

/** A runner step accepts action-specific JSON values validated by the runner. */
export interface ExperimentStep extends Record<string, unknown> {
  action: string
  saveAs?: string
  method?: string
  url?: string
  pathSegments?: unknown[]
  operator?: string
}

/** An explicit link between a risk and a numbered assertion. */
export interface RiskCheck {
  risk: string
  step: number
}

/** Product steps attributed to a cataloged operation. */
export interface OperationLink {
  name: string
  steps: number[]
}

/** The plan recorded with an experiment before its steps run. */
export interface ExperimentPlan extends Record<string, unknown> {
  steps: ExperimentStep[]
  hypothesis?: string
  expected?: string
  source?: string
  alternative?: string
  risks?: string[]
  probes?: ProbeInput[]
  riskChecks?: RiskCheck[]
  operations?: (string | OperationLink)[]
  replay?: string
  when?: 'always' | 'divergence'
  exploration?: { campaign: string; decision: number }
}

/** A reached step and its optional captured value. */
export interface Observation {
  action: string
  step: number
  saveAs?: string | undefined
  session?: string | undefined
  value?: unknown
}

/** An experiment failure with its step and observed comparison. */
export interface ExperimentError extends Observation {
  message?: string
  operator?: string
  actual?: unknown
  expected?: unknown
}

/** The runner's recorded outcome and observations. */
export interface ExperimentResult {
  status: string
  observations?: Observation[]
  error?: ExperimentError | undefined
  message?: string
  unsettledNetwork?: { message: string }[] | undefined
  durationMs?: number
  counted?: boolean
  technical?: boolean
}

/** A persisted execution entry with references to sealed evidence. */
export interface RunRecord {
  id: string
  status: string
  steps: number
  planHash?: string
  resultHash?: string
  risks?: string[]
  probes?: Probe[]
  riskChecks?: RiskCheck[]
  riskEvidence?: RiskEvidence[]
  checked?: boolean
  failureKey?: string
  replayOf?: string | undefined
  statement?: string | undefined
  started?: string
  finished?: string
  incompleteNetwork?: boolean
  hasOperations?: boolean
  counted?: boolean
  technical?: boolean
}

/** A reached assertion that can be attributed to its risk. */
export interface RiskEvidence extends RiskCheck {
  outcome: AssertionOutcome
  failureKey?: string | undefined
}

/** A declared dimension along which to vary a flow. */
export type FlowStrategy =
  | 'boundary'
  | 'state'
  | 'reuse'
  | 'order'
  | 'conservation'
  | 'representation'
  | 'concurrency'
  | 'integration'
  | 'visual'
/** The purpose of one observation in a flow comparison. */
export type ProbeRole = 'control' | 'challenge' | 'confirmation'
/** The recorded state of a probe after an execution. */
export type ProbeOutcome = AssertionOutcome | 'pending' | 'technical' | 'insufficient'

/** The transition and observable effects attached to a risk. */
export interface RiskFlow {
  from: string
  event: string
  to: string
  effects: string[]
  strategies: FlowStrategy[]
}

/** A proposed link to a specific effect and assertion. */
export interface ProbeInput extends RiskCheck {
  effect: number
  role: ProbeRole
  strategy: FlowStrategy
  condition: string
}

/** A validated probe with its setup signature and observed outcome. */
export interface Probe extends ProbeInput {
  signature: string
  signatureVersion?: number
  reached: boolean
  outcome: ProbeOutcome
  failure?: string
}

/** A proposed observation for an unresolved flow effect. */
export interface FlowSuggestion extends Omit<ProbeInput, 'step'> {
  name: string
  reason: string
  run?: string
}

/** A planned concern that can be investigated with product evidence. */
export interface Risk {
  id: string
  title: string
  area: string
  reason: string
  source: string
  priority: Priority
  after: string[]
  origin?: string | undefined
  at: string
  flow?: RiskFlow
}

/** Counts excluded by the bounds of the automatic planning stage. */
export interface OmittedRisks {
  criteria: number
  impact: number
}

/** A product capability in the session's operation catalog. */
export interface Operation {
  name: string
  area: string
  priority: Priority
}

/** One investigator's cumulative token usage. */
export interface UsageSample {
  agent: string
  input: number
  output: number
  cached?: number
}

/** The most recent token usage sample for an investigator. */
export interface UsageEntry extends UsageSample {
  cached: number
  at: string
}

/** Available steps, executions, time, and tokens in the shared ledger. */
export interface BudgetRemaining {
  runs: number
  steps: number
  seconds: number
  tokens: number | null
  stop: boolean
  usage: { total: number; cached: number; uncachedAndOutput: number } | null
}

/** A reserved assignment and its execution outcome. */
export interface TeamJob {
  id: string
  risk: string
  priority: Priority
  role: string
  reason: string
  action: string
  model: string
  effort: string
  triggered: string[]
  title: string
  source: string
  steps: number
  tokens: number | null
  agent: string
  status: string
  at: string
  until: string
  note?: string
  run?: string
  finished?: string
}

/** The resumable ledger for a sequence of experiment plans. */
export interface DispatchBatch {
  id: string
  signature: string
  started: string
  executed: {
    index: number
    id: string
    status: string
    risk: string
    priority?: Priority
    triggered?: string[]
  }[]
  skipped: number[]
  current?: { index: number; id: string }
  finished?: string
}

interface Entry {
  id: string
  at: string
}

/** A behavioral expectation and the source for that expectation. */
export interface CoverageRule extends Entry {
  statement: string
  source: string
  priority: Priority
  status: 'candidate' | 'approved'
  reason?: string
}

/** An explanation and the condition that distinguishes it from an alternative. */
export interface CoverageHypothesis extends Entry {
  statement: string
  alternative: string
  discriminator: string
  rules: string[]
  risks: string[]
  fromRun?: string
}

/** A recorded connection between a rule, hypothesis, and observed assertions. */
export interface CoverageLink extends Entry {
  hypothesis: string
  rule: string
  run: string
  role: ProbeRole
  assertions: number[]
  condition: string
}

/** A documented choice about a finding or investigation direction. */
export interface CoverageDecision extends Entry {
  subject: string
  action: 'approve' | 'prioritize' | 'defer' | 'discard' | 'resume'
  considered: string[]
  reason: string
  review?: string
  appliedTo?: string
}

/** A missing observation or decision identified during a coverage review. */
export interface CoverageGap {
  kind: string
  subject: string
  next: string
  postponed: boolean
  decision?: string
  title?: string
  probe?: Omit<ProbeInput, 'step'> & { reason: string }
  rule?: string
  discriminator?: string
  runs?: string[]
  assertions?: number[]
  signals?: number[]
  omitted?: OmittedRisks
}

/** Totals for the recorded and evidence-backed coverage stages. */
export interface CoverageCounts {
  cataloged: number
  hypotheses: number
  decisions: number
  links: number
  reviews: number
  approved: number
  planned: number
  attempted: number
  verified: number
  divergent: number
  contrasted: number
}

/** A persisted snapshot of coverage with prioritized follow-up work. */
export interface CoverageReview extends Entry {
  budget: BudgetRemaining
  counts: CoverageCounts
  totals: Record<string, number>
  priorities: CoverageGap[]
  next: CoverageGap | null
  automatic?: boolean
  remainingGaps: number
  throughRun: string | null
  throughDecision: string | null
}

/** The session's persisted rules, hypotheses, links, decisions, and reviews. */
export interface CoverageLedger {
  schema: number
  rules: CoverageRule[]
  hypotheses: CoverageHypothesis[]
  decisions: CoverageDecision[]
  links: CoverageLink[]
  reviews: CoverageReview[]
}

/** A compact reference to the latest exploration campaign. */
export interface ExplorationSummary {
  id: string
  stop: 'budget' | 'case-limit' | 'completed'
  attempts: number
  divergences: number
  reproduced: number
}

/** Recognize a JSON object suitable for named property access. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/** Restrict a dynamically read property to the supported priority levels. */
export function isPriority(value: unknown): value is Priority {
  return value === 'low' || value === 'medium' || value === 'high'
}

declare module '../core/types.js' {
  interface RunState {
    candidates?: Risk[]
    coverage?: CoverageLedger
    operations?: Operation[]
    jobs?: TeamJob[]
    batches?: DispatchBatch[]
    usage?: UsageEntry[]
    omitted?: OmittedRisks
    exploration?: ExplorationSummary
  }
}
