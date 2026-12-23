import { isRecord } from '../../../contracts/record.js'
import { requireThat } from '../../../core/shared/assertions.js'
import {
  type ContractChange,
  type ContractDiff,
  type Location,
  orderChanges,
  report,
  unionNames,
} from './contract-changes.js'
import { equivalent, sideOf } from './contract-equal.js'
import {
  type Declared,
  declaredOperations,
  type Match,
  matchOperations,
  operationName,
  sameRoute,
} from './contract-operations.js'
import { compareParameters } from './contract-parameters.js'
import { compareRequest, compareResponses } from './contract-payload.js'
import { type Context, unresolved } from './contract-schema.js'
import { compareSecurity } from './contract-security.js'

export type { ContractChange, ContractDiff } from './contract-changes.js'

const maxComparisons = 20_000

function contract(value: unknown, label: string) {
  requireThat(
    isRecord(value) && isRecord(value.paths),
    `The ${label} document must be an OpenAPI object with a paths object`,
  )
  requireThat(
    value.swagger === undefined,
    `The ${label} document is Swagger 2.0, which is not supported; convert it to OpenAPI 3.x`,
  )
  const { openapi } = value
  requireThat(
    openapi === undefined || (typeof openapi === 'string' && openapi.startsWith('3.')),
    `The ${label} document must use OpenAPI 3.x`,
  )
  return { side: sideOf(value), paths: value.paths }
}

function compareMove(context: Context, before: Declared, after: Declared, at: Location): void {
  if (before.method !== after.method) {
    const identified = before.id !== '' && before.id === after.id
    const risk = identified ? 'breaking' : 'ambiguous'
    report(context.emit, at, { kind: 'method-changed', risk, detail: 'O método HTTP mudou.' })
  } else if (before.path !== after.path) {
    const renamed = sameRoute(before, after)
    const detail = renamed ? 'Só o nome de um parâmetro do caminho mudou.' : 'O caminho mudou.'
    const risk = renamed ? 'compatible' : 'breaking'
    report(context.emit, at, { kind: 'path-changed', risk, detail })
  }
}

function compareOperation(context: Context, before: Declared, after: Declared): void {
  const operation = operationName(after)
  const previous = operationName(before)
  const at: Location = {
    operation,
    place: 'operation',
    ...(previous !== operation && { previousOperation: previous }),
  }
  compareMove(context, before, after, at)
  if (before.opaque !== undefined || after.opaque !== undefined) {
    if (!equivalent(context, { first: before.opaque, second: after.opaque }))
      unresolved(context, at)
    return
  }
  compareSecurity(context, before, after, at)
  compareParameters(context, before, after, at)
  const request: Location = { ...at, place: 'request' }
  compareRequest(context, before.operation.requestBody, after.operation.requestBody, request)
  compareResponses(context, before.operation.responses, after.operation.responses, at)
}

function compareMatch(context: Context, { before, after }: Match): string {
  if (before && after) {
    compareOperation(context, before, after)
    return operationName(after)
  }
  const declared = after ?? before
  requireThat(declared, 'A match needs at least one operation')
  const operation = operationName(declared)
  const at: Location = { operation, place: 'operation' }
  report(
    context.emit,
    at,
    after
      ? { kind: 'operation-added', risk: 'compatible', detail: 'Operação adicionada.' }
      : { kind: 'operation-removed', risk: 'breaking', detail: 'Operação removida.' },
  )
  return operation
}

/**
 * Compare two parsed OpenAPI 3.x documents without network or file access. The output is
 * deterministic and names operations and fields, never literal contract values.
 * Throws when a side is not an OpenAPI 3.x object with `paths`.
 */
export function diffContracts(before: unknown, after: unknown): ContractDiff {
  const previous = contract(before, 'before')
  const next = contract(after, 'after')
  const changes: ContractChange[] = []
  const context: Context = {
    left: previous.side,
    right: next.side,
    budget: maxComparisons,
    emit: (change) => changes.push(change),
  }
  const matches = matchOperations(
    declaredOperations(previous.side, previous.paths),
    declaredOperations(next.side, next.paths),
  )
  const names = matches.map((match) => compareMatch(context, match))
  const ordered = orderChanges(changes)
  return {
    operations: unionNames(names, []),
    changes: ordered,
    ambiguous: ordered.some((change) => change.risk === 'ambiguous'),
  }
}
