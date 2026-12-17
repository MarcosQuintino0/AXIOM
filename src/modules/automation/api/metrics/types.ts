export type Method =
  'minimum' | 'maximum' | 'zero' | 'rubric' | 'contrast' | 'stability' | 'budget' | 'time'
export type Verdict = 'passed' | 'failed' | 'pending'

export interface Minimums {
  total: number
  dimensions?: readonly DimensionMinimum[]
  repetitions?: Repetitions
}

export interface DimensionMinimum {
  key: string
  each: number
  values?: readonly string[]
  distinct?: number
  allowOtherValues?: true
  unique?: true
}

interface Repetitions {
  key: string
  distinct: number
  generations: readonly string[]
}

export interface Population {
  name: string
  minimums: Minimums
  method?: 'minimum' | 'zero'
}

export interface MetricRule {
  method: Method
  target: number
  minimums: Minimums
  populations?: readonly Population[]
  allAdverseCritical?: true
  parent?: string
}

interface Exclusion {
  reason: string
  evidence: string
}

export interface Opportunity {
  id: string
  population: string
  labels: Record<string, string>
  exclusion: Exclusion | null
  limits: Budget | null
  timeLimit: number | null
}

export interface Budget {
  minutes: number
  tokens: number
  rounds: number
  attempts: number
  cost: number | null
}

interface ObservationBase {
  id: string
  evidence: string
  reviewers: string[]
}

export interface Observation extends ObservationBase {
  status: 'evaluated' | 'lost' | 'inconclusive' | 'refused'
  value: unknown
}

export interface MetricInput {
  id: string
  opportunities: Opportunity[]
  observations: Observation[]
}

export interface Sample {
  version: string
  flow: string
  tranche: 'reference' | 'development' | 'reserve'
  track: 'open' | 'maintenance' | 'guided'
  manifest: string
  metrics: MetricInput[]
}

export interface Row {
  opportunity: Opportunity
  observation: Observation | undefined
}

export interface TimedPair {
  currentMinutes: number
  newMinutes: number
  currentCompleted: boolean
  newCompleted: boolean
}

export interface Scored {
  row: Row
  numerator: number
  denominator: number
  state: 'measured' | 'missing' | 'lost' | 'inconclusive' | 'refused'
  violations: string[]
}
