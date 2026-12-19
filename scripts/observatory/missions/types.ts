/** Ordered mission stages. The judge stages stay apart from the operator's own work. */
export const stages = [
  'interpretation',
  'planning',
  'execution',
  'observation',
  'report',
  'judge-material',
  'judge-decision',
] as const

export type Stage = (typeof stages)[number]

/** Explicit reasons for a missing value. Zero is always a measured number. */
export const gaps = ['not-measured', 'technical-failure', 'not-applicable'] as const

type Gap = (typeof gaps)[number]

/** A measured non-negative number or the reason it is absent. */
export type Metric = number | Gap

export type StageResult = 'pass' | 'fail' | Gap

/** Operator tokens form the mission cost. Judge and preparation are reported in their own columns. */
export type Role = 'operator' | 'judge' | 'preparation'

/** Fresh input excludes cache reads and writes, so the four counters never overlap. */
export interface Usage {
  input: Metric
  output: Metric
  cacheRead: Metric
  cacheWrite: Metric
}

export interface StageRecord {
  stage: Stage
  objective: string
  permission: string
  action: string
  proof: string | null
  result: StageResult
  durationMs: Metric
  usage: Usage
  failures: string[]
}

type Verdict = 'correct' | 'incorrect' | 'abandoned' | Gap

export const missionSchema = 'qa-mission/1'
export const legacySchema = 'qa-mission-legacy/1'

/** One attempt by one agent. Product, family and mission identifiers must be synthetic or anonymized. */
export interface MissionRecord {
  schema: typeof missionSchema
  date: string
  protocol: string
  sha: string
  package: string
  client: string
  model: string
  effort: { requested: string; observed: string }
  configuration: string
  product: string
  delivery: string
  family: string
  mission: string
  arm: string
  pair: string | null
  attempt: number
  agent: string
  role: Role
  stages: StageRecord[]
  verdict: Verdict
  proven: boolean
  humanMs: Metric
  interventions: Metric
  clientCost: { amount: Metric; currency: string | null }
}

export interface LegacyIndicator {
  label: string
  reference: string
  candidate: string
}

export type CriterionStatus = 'pass' | 'fail' | 'not-measured'

export interface Criterion {
  name: string
  status: CriterionStatus
  detail: string
}

export type Decision = 'adopt-candidate' | 'keep-reference' | 'undetermined'

/** Published aggregate only. It never yields pairs, attempts or stage records. */
export interface LegacySummary {
  schema: typeof legacySchema
  source: string
  digest: string
  indicators: LegacyIndicator[]
  criteria: Criterion[]
  decision: Decision
}

export interface Attribution {
  first: Stage | null
  affected: Stage[]
  uncertain: string[]
}

export interface TokenColumns {
  input: number | null
  output: number | null
  cacheRead: number | null
  cacheWrite: number | null
  total: number | null
}

type CostReason = 'ok' | 'no-successes' | 'incomplete'

export interface ArmCost {
  missions: number
  proven: number
  abandoned: number
  operator: TokenColumns
  judge: TokenColumns
  preparation: TokenColumns
  tokensPerProven: number | null
  reason: CostReason
  medianMs: number | null
  humanMs: number | null
  interventions: number | null
  clientCost: number | null
  currency: string | null
}

export interface ComponentPoint {
  stage: Stage
  firstFailures: number
  uncertain: number
  denominator: number
}

export interface VersionReport {
  version: string
  arm: string
  date: string
  missions: string[]
  cost: ArmCost
  components: ComponentPoint[]
  attributions: Record<string, Attribution>
  regressions: string[]
  gains: string[]
  action: string
}

export interface SeriesReport {
  context?: string
  protocol: string
  client: string
  tasks: string[]
  versions: VersionReport[]
  economy: 'claimable' | 'not-claimable'
}

export interface MissionReport {
  series: SeriesReport[]
  legacy: LegacySummary[]
  incompatible: { file: string; schema: string }[]
}
