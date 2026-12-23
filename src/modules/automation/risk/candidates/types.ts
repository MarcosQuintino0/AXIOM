import type { Model } from '../model.js'
import type { pairwise } from '../pairwise.js'

export const LOCATIONS = ['body', 'query', 'path', 'header', 'cookie'] as const
export type Location = (typeof LOCATIONS)[number]

export const FIELD_TYPES = [
  'string',
  'integer',
  'number',
  'boolean',
  'array',
  'object',
  'unknown',
] as const
export type FieldType = (typeof FIELD_TYPES)[number]

export const NUMERIC_BOUNDS = [
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
] as const
export const SIZE_BOUNDS = ['minLength', 'maxLength', 'minItems', 'maxItems'] as const
export type NumericBound = (typeof NUMERIC_BOUNDS)[number]
export type SizeBound = (typeof SIZE_BOUNDS)[number]

export type Tri = boolean | 'unknown'
export type Scalar = string | number | boolean | null

export interface Source {
  origin: 'contract' | 'code' | 'declared'
  source: string
  line?: number
  pointer?: string
  revision?: string
  authority?: string
}

export type Constraints = Partial<Record<NumericBound | SizeBound | 'multipleOf', number>> & {
  enum?: Scalar[]
  pattern?: string
  format?: string
}

/** What one source (or group of sources) says about one field. */
export interface Claim {
  location: Location
  name: string
  type: FieldType
  required: Tri
  nullable: Tri
  constraints: Constraints
  sources: Source[]
  pending: string[]
}

export interface Persistence {
  persists: Tri
  proof?: string
  sources: Source[]
}

export interface OperationPlan {
  id: string
  endpoint?: string
  persistence?: Persistence
  fields: Claim[]
  pending: string[]
  combinations?: Model
}

export interface FieldPlan {
  schema: 1
  maxCases?: number
  operations: OperationPlan[]
  /** Doubts that belong to no operation, such as hints that could not be linked. */
  pending: string[]
}

export type CandidateInput =
  | { mode: 'absent' | 'null' | 'none' }
  | { mode: 'literal'; value: unknown }
  | { mode: 'length'; length: number }
  | { mode: 'items'; count: number }

export type Status = 'candidate' | 'conflict' | 'gap'

/** A candidate before it receives its identifier and definition hash. */
export interface Draft {
  technique: string
  variant: string
  mandatory: boolean
  status: Status
  input: CandidateInput
  value: string
  question?: string
  /** The originating constraint; its hash becomes the definition. */
  basis: unknown
  sources: Source[]
}

export interface Candidate {
  id: string
  definition: string
  operation: string
  endpoint?: string
  location: Location | 'operation'
  field: string
  technique: string
  variant: string
  mandatory: boolean
  status: Status
  selected: boolean
  input: CandidateInput
  value: string
  expected: null
  review: 'required'
  question?: string
  sources: Source[]
}

export interface Question {
  id: string
  operation: string
  field: string
  question: string
}

export type Combination = { operation: string } & Pick<
  ReturnType<typeof pairwise>,
  'complete' | 'pairs' | 'cases' | 'infeasible' | 'uncovered' | 'unresolved'
>

export interface Budget {
  maxCases: number | null
  used: number
  dropped: string[]
  blockers: string[]
}

export interface CandidatesReport {
  schema: 1
  kind: 'automation-risk-candidates'
  notice: string
  complete: boolean
  reviewRequired: true
  summary: {
    operations: number
    candidates: number
    mandatory: number
    conflicts: number
    gaps: number
    combinationCases: number
  }
  candidates: Candidate[]
  conflicts: Question[]
  gaps: Question[]
  combinations: Combination[]
  budget: Budget
}
