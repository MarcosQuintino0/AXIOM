import { safeLabel } from '../../../context/safety.js'

/** Kind of structural difference between two API contracts. */
type ContractChangeKind =
  | 'operation-added'
  | 'operation-removed'
  | 'method-changed'
  | 'path-changed'
  | 'field-added'
  | 'field-removed'
  | 'field-required'
  | 'field-optional'
  | 'type-changed'
  | 'format-changed'
  | 'enum-changed'
  | 'limit-changed'
  | 'nullability-changed'
  | 'status-added'
  | 'status-removed'
  | 'parameter-added'
  | 'parameter-removed'
  | 'body-changed'
  | 'security-changed'
  | 'unresolved'

/** One difference. It carries names and short sentences, never contract literal values. */
export interface ContractChange {
  kind: ContractChangeKind
  /** 'POST /orders/{id}' as written in the AFTER document, or BEFORE when removed. */
  operation: string
  previousOperation?: string
  place: 'operation' | 'parameter' | 'request' | 'response'
  /** Dotted path, arrays as [] and parameters as 'query.page'. */
  field?: string
  status?: string
  risk: 'breaking' | 'compatible' | 'ambiguous'
  /** Short Portuguese sentence. */
  detail: string
}

/** Deterministic comparison result. */
export interface ContractDiff {
  operations: string[]
  changes: ContractChange[]
  ambiguous: boolean
}

export type Risk = ContractChange['risk']
export type Location = Omit<ContractChange, 'kind' | 'risk' | 'detail'>
export type Emit = (change: ContractChange) => void
/** What was found, independent of where it was found. */
export type Finding = Pick<ContractChange, 'kind' | 'risk' | 'detail'>

/** Keep a contract name only when it is safe to repeat. */
export function nameLabel(name: string): string {
  const label = safeLabel(name)
  const unsafe = !label.trim() || label !== name || /[\p{Cc}\u2028\u2029]/u.test(name)
  return unsafe ? '(nome omitido)' : label
}

/** Report one change at a location. */
export function report(emit: Emit, at: Location, { kind, risk, detail }: Finding): void {
  emit({ ...at, kind, risk, detail })
}

/** Code-unit ordering, independent of the host locale. */
export function compareText(left: string, right: string): number {
  if (left === right) return 0
  return left < right ? -1 : 1
}

/** Sorted union of the names of two collections. */
export function unionNames(left: Iterable<string>, right: Iterable<string>): string[] {
  return [...new Set([...left, ...right])].sort(compareText)
}

function sortKey(change: ContractChange): string {
  return JSON.stringify([
    change.operation,
    change.place,
    change.status ?? '',
    change.field ?? '',
    change.kind,
    change.risk,
    change.detail,
    change.previousOperation ?? '',
  ])
}

/** Remove repeated changes and order the rest. */
export function orderChanges(changes: readonly ContractChange[]): ContractChange[] {
  const unique = new Map(changes.map((change) => [sortKey(change), change]))
  return [...unique.keys()].sort(compareText).flatMap((key) => unique.get(key) ?? [])
}
