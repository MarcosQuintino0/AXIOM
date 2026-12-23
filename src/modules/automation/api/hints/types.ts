export type Framework = 'spring' | 'fastapi'

export interface RouteHint {
  sourceId: string
  line: number
  framework: Framework
  method: string | null
  declaredPath: string | null
  path: string | null
  localPath: string | null
  status: 'resolved' | 'partial'
  reason: string | null
  handler: string | null
}

export type Location = 'body' | 'query' | 'path' | 'unknown'

export type Omission =
  'non-literal' | 'sensitive-field' | 'looks-secret' | 'too-long' | 'non-finite'

export type HintValue = number | boolean | string | null

/** One constraint seen on a field or parameter, before provenance and linking are attached. */
export interface Constraint {
  line: number
  constraint: string
  value: HintValue
  omitted: Omission | null
  ambiguity: string[]
}

export interface OperationLink {
  line: number
  method: string | null
  path: string | null
}

export interface ValidatorHint extends Constraint {
  sourceId: string
  model: string | null
  field: string
  location: Location
  origin: 'code-hint'
  authority: 'unreviewed'
  operations: OperationLink[]
  unlinkedReason: string | null
}

export interface SourceHints {
  routes: RouteHint[]
  validators: ValidatorHint[]
}
