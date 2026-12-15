import { safeLabel } from '../../../context/safety.js'
import { isRecord } from '../../../contracts/record.js'
import { httpMethods } from './text.js'
import type { Discovery, InventorySignal } from './types.js'

const unsupportedOpenApiKeys = new Set(['webhooks', 'callbacks', 'additionalOperations'])
export const maxItems = 1000
const maxFixtureDepth = 12

function parseJson(content: string): { value: unknown } | undefined {
  try {
    const value: unknown = JSON.parse(content.replace(/^\uFEFF/, ''))
    return { value }
  } catch {
    return undefined
  }
}

function isOpenApi(value: unknown): value is Record<string, unknown> {
  return (
    isRecord(value) &&
    (value.swagger === '2.0' ||
      (typeof value.openapi === 'string' && /^3\.\d+\.\d+$/.test(value.openapi)))
  )
}

function pointerSegment(value: string) {
  return value.replaceAll('~', '~0').replaceAll('/', '~1')
}

function operationSignals(path: string, pathItem: Record<string, unknown>, notes: Set<string>) {
  const items: InventorySignal[] = []
  if (Object.hasOwn(pathItem, '$ref')) notes.add('unresolved-path-reference')
  if (Object.keys(pathItem).some((key) => unsupportedOpenApiKeys.has(key))) {
    notes.add('additional-openapi-operations-not-enumerated')
  }
  for (const method of httpMethods) {
    if (!Object.hasOwn(pathItem, method)) continue
    const operation = pathItem[method]
    if (!isRecord(operation) || Object.hasOwn(operation, '$ref')) {
      notes.add('unsupported-operation')
      continue
    }
    if (Object.hasOwn(operation, 'callbacks'))
      notes.add('additional-openapi-operations-not-enumerated')
    const operationId = safeLabel(operation.operationId)
    items.push({
      kind: 'api-operation',
      pointer: '/paths/' + pointerSegment(path) + '/' + method,
      method: method.toUpperCase(),
      path,
      ...(operationId && { operationId }),
    })
  }
  return items
}

function supportedPath(path: string) {
  return (
    path.startsWith('/') && path.length <= 500 && !/\s/.test(path) && safeLabel(path, 500) === path
  )
}

/** Enumerate explicit path operations from a JSON OpenAPI or Swagger document. */
export function discoverOpenApi(content: string): Discovery {
  const parsed = parseJson(content)
  if (!parsed) return { items: [], status: 'unreadable', notes: ['invalid-json'] }
  if (!isOpenApi(parsed.value)) {
    return { items: [], status: 'unreadable', notes: ['unsupported-openapi-document'] }
  }
  const { paths, webhooks } = parsed.value
  if (!isRecord(paths)) return { items: [], status: 'partial', notes: ['missing-paths-object'] }
  const items: InventorySignal[] = []
  const notes = new Set<string>()
  if (webhooks !== undefined) notes.add('additional-openapi-operations-not-enumerated')
  for (const path of Object.keys(paths).sort()) {
    if (path.startsWith('x-')) continue
    const pathItem = paths[path]
    if (!supportedPath(path) || !isRecord(pathItem)) {
      notes.add('unsupported-path-item')
      continue
    }
    items.push(...operationSignals(path, pathItem, notes))
  }
  return { items, status: notes.size ? 'partial' : 'enumerated', notes: [...notes].sort() }
}

type FixtureSignal = Extract<InventorySignal, { kind: 'fixture-shape' }>
type FixtureState = { shapes: Map<string, FixtureSignal>; notes: Set<string> }

function valueType(value: unknown): FixtureSignal['valueType'] {
  if (Array.isArray(value)) return 'array'
  if (isRecord(value)) return 'object'
  if (value === null) return 'null'
  if (typeof value === 'number' || typeof value === 'boolean')
    return typeof value === 'number' ? 'number' : 'boolean'
  return 'string'
}

function fixtureKeys(value: Record<string, unknown>, state: FixtureState) {
  return Object.keys(value)
    .sort()
    .filter((key) => {
      if (key.length <= 120 && safeLabel(key, 120) === key) return true
      state.notes.add('fixture-field-name-omitted')
      return false
    })
}

function collectFixture(value: unknown, field: FixtureSignal['field'], state: FixtureState) {
  if (state.shapes.size >= maxItems) {
    state.notes.add('item-limit-reached')
    return
  }
  const shapeType = valueType(value)
  const key = JSON.stringify([field, shapeType])
  state.shapes.set(key, { kind: 'fixture-shape', field, valueType: shapeType })
  if (shapeType !== 'array' && shapeType !== 'object') return
  if (field.length >= maxFixtureDepth) {
    state.notes.add('fixture-depth-limit-reached')
    return
  }
  if (Array.isArray(value)) {
    const entries: unknown[] = value
    for (const entry of entries) collectFixture(entry, [...field, null], state)
  } else if (isRecord(value)) {
    for (const name of fixtureKeys(value, state))
      collectFixture(value[name], [...field, name], state)
  }
}

/** Collect JSON fixture field paths and observed value types without serializing the values. */
export function discoverFixture(content: string): Discovery {
  const parsed = parseJson(content)
  if (!parsed) return { items: [], status: 'unreadable', notes: ['invalid-json'] }
  const state: FixtureState = { shapes: new Map(), notes: new Set() }
  collectFixture(parsed.value, [], state)
  const items = [...state.shapes.keys()]
    .sort()
    .flatMap((key) => state.shapes.get(key) ?? [])
    .sort((left, right) => left.field.length - right.field.length)
  return {
    items,
    status: state.notes.size ? 'partial' : 'enumerated',
    notes: [...state.notes].sort(),
  }
}
