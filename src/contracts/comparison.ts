export interface ComparisonTarget {
  version: string
  url: string
  databasePath?: unknown
}

/** Distinct authorized versions compared against the same route. */
export interface ComparisonTargets {
  baseline: ComparisonTarget
  candidate: ComparisonTarget
}

export interface ArtifactReceipt {
  path: string
  hash: string
  bytes: number
}

export type ComparisonStatus = 'unchanged' | 'regression' | 'expected-change' | 'inconclusive'

export interface SavedExecution {
  id: string
  side: 'baseline' | 'candidate'
  viewport: string
  attempt: number
  steps: number
  started: string
  status: 'passed' | 'failed' | 'error' | 'interrupted'
  plan: ArtifactReceipt
  finished?: string
  result?: ArtifactReceipt
  artifacts?: Record<string, ArtifactReceipt>
  evidenceError?: string
}

export interface ComparisonEntry extends ComparisonTargets {
  id: string
  started: string
  status: 'started' | ComparisonStatus
  fixture: { id: string }
  runs: SavedExecution[]
  request: ArtifactReceipt
  finished?: string
  counts?: Record<ComparisonStatus, number>
  result?: ArtifactReceipt
  resultHash?: string
}
