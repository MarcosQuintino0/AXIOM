export type Scalar = string | number | boolean | null
export type ObservedValue = Scalar | { kind: 'missing' | 'object' | 'array' }
type Stage = 'request' | 'api' | 'persistence' | 'ui'

export interface Subject {
  stage: Stage
  target: string
  field: string
}

export interface Checkpoint {
  subject: Subject
  expected: Scalar
}

export interface Reference {
  source: string
  revision: string
}

export interface Scope {
  organization: string
  product: string
  environment: string
  project: string
  profile: string
  testRevision: string
}

export interface Attempt {
  run: string
  caseId: string
  repeat: number
  retry: number
}

export interface Observation {
  kind: 'observation'
  sequence: number
  subject: Subject
  value: ObservedValue
}

export type Operand = { kind: 'literal'; value: Scalar } | { kind: 'observed'; sequence: number }

export interface Comparison {
  kind: 'comparison'
  sequence: number
  actual: number
  expected: Operand
}

export type TraceEvent = Observation | Comparison

export type Terminal =
  | { kind: 'passed' }
  | { kind: 'failed'; sequence: number }
  | { kind: 'interrupted' | 'skipped'; code: string }

export interface Trace {
  scope: Scope
  delivery: string
  attempt: Attempt
  events: TraceEvent[]
  terminal: Terminal
}

export interface Batch {
  scope: Scope
  delivery: string
  expected: Attempt[]
  traces: Trace[]
}

export interface DoctorInput {
  schema: 1
  reference: Reference
  effect: Checkpoint
  baseline: Batch
  contrast: Batch
}

export interface ForensicsInput {
  schema: 1
  reference: Reference
  checkpoints: Checkpoint[]
  batch: Batch
}
