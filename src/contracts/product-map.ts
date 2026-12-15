/** A map is a read-only projection for exactly one product delivery. */
export type Layer = 'frontend' | 'backend'
export type Authority = 'approved' | 'candidate' | 'conflict' | 'stale'
type Outcome = 'passed' | 'failed' | 'inconclusive'
export type Execution = Outcome | 'unstable' | 'historical' | 'not-run'

export interface Delivery {
  organization: string
  product: string
  version: string
  environment: string
  profile: string
  components: Record<string, string>
}

export interface Criterion {
  id: string
  revision: string
  layer: Layer
  module: string
  area: string
  operation?: string
  expected: string
  source: string
  authority: Authority
  reviewer?: string
  mode: 'automated' | 'manual'
  risk: 'high' | 'medium' | 'low'
}

export interface Binding {
  sessionStep?: number
  id: string
  criterion: string
  revision: string
  test: string
  kind: 'automated' | 'manual'
  status: 'declared' | 'reviewed' | 'rejected'
  reviewer?: string
  assertion?: string
  testRevision: string
}

export interface Observation {
  binding: string
  run: string
  testRevision: string
  delivery: Delivery
  checked: boolean
  outcome: Outcome
}

export interface ProductInput {
  schema: 1
  delivery: Delivery
  criteria: Criterion[]
  bindings: Binding[]
  observations: Observation[]
}

export interface MapCounts {
  approved: number
  eligible: number
  covered: number
  percent: number | null
  pending: number
  verified: number
  failures: number
  unstable: number
}

export type MapAttempt = Omit<Observation, 'binding'> & { execution: Execution }

export interface MapTest {
  attempts: MapAttempt[]
  id: string
  test: string
  assertion?: string
  credited: boolean
  execution: Execution
  runs: string[]
}

export interface MapRow extends Criterion {
  eligible: boolean
  covered: boolean
  execution: Execution
  tests: MapTest[]
  reasons: string[]
}

export interface MapArea extends MapCounts {
  name: string
  operation?: string
  rows: MapRow[]
}

export interface MapModule extends MapCounts {
  name: string
  areas: MapArea[]
}

export interface MapLayer extends MapCounts {
  layer: Layer
  modules: MapModule[]
}

export interface ReportScope {
  withheld: number
  partial: number
  unavailable: number
  changed: number
}

export interface ProductReport {
  scope?: ReportScope
  schema: 1
  delivery: Delivery
  frontend: MapLayer
  backend: MapLayer
}
