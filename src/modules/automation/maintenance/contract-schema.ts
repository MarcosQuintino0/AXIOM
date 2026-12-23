import { isRecord } from '../../../contracts/record.js'
import { type Emit, type Location, nameLabel, report, unionNames } from './contract-changes.js'
import { equivalent, type Sides, stableText, type ValuePair } from './contract-equal.js'
import { compareKeywords, type Pair } from './contract-keywords.js'
import { type Schema, viewSchema } from './contract-view.js'

/** Shared state of one document comparison. */
export interface Context extends Sides {
  emit: Emit
  /** Remaining schema comparisons, bounding recursive and highly shared documents. */
  budget: number
}

type Visit = { depth: number; stack: ReadonlySet<string> }

const maxDepth = 12
const handled = new Set([
  'type',
  'nullable',
  'format',
  'enum',
  'properties',
  'required',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'minLength',
  'maxLength',
  'minItems',
  'maxItems',
  'multipleOf',
  'pattern',
  'default',
])

/** Report a difference that cannot be compared exactly. */
export function unresolved(context: Context, at: Location): void {
  const detail = 'Mudança que exige revisão manual.'
  report(context.emit, at, { kind: 'unresolved', risk: 'ambiguous', detail })
}

function referencePair(first: unknown, second: unknown): string | undefined {
  const refs = [first, second].map((value) => (isRecord(value) ? value.$ref : undefined))
  return refs.every((ref) => typeof ref === 'string') ? stableText(refs) : undefined
}

function fieldsOf(schema: Schema): Map<string, unknown> {
  return new Map(isRecord(schema.properties) ? Object.entries(schema.properties) : [])
}

function requiredOf(schema: Schema): Set<unknown> {
  return new Set(Array.isArray(schema.required) ? schema.required : [])
}

function reportPresence(context: Context, pair: Pair, name: string, at: Location): void {
  const added = fieldsOf(pair.after).has(name)
  if (added) {
    const needed = pair.request && requiredOf(pair.after).has(name)
    const detail = needed ? 'Campo obrigatório adicionado.' : 'Campo adicionado.'
    const risk = needed ? 'breaking' : 'compatible'
    report(context.emit, at, { kind: 'field-added', risk, detail })
    return
  }
  const rejected = pair.after.additionalProperties === false
  const risk = !pair.request || rejected ? 'breaking' : 'ambiguous'
  report(context.emit, at, { kind: 'field-removed', risk, detail: 'Campo removido.' })
}

function reportRequirement(context: Context, pair: Pair, name: string, at: Location): void {
  const next = requiredOf(pair.after).has(name)
  if (requiredOf(pair.before).has(name) === next) return
  const risk = pair.request === next ? 'breaking' : 'compatible'
  const detail = next ? 'Campo passou a ser obrigatório.' : 'Campo passou a ser opcional.'
  report(context.emit, at, { kind: next ? 'field-required' : 'field-optional', risk, detail })
}

function compareFields(context: Context, pair: Pair, visit: Visit): void {
  const previous = fieldsOf(pair.before)
  const next = fieldsOf(pair.after)
  const listed = [...requiredOf(pair.before), ...requiredOf(pair.after)]
  const required = listed.filter((name): name is string => typeof name === 'string')
  for (const name of unionNames(unionNames(previous.keys(), next.keys()), required)) {
    const base = pair.at.field ? pair.at.field + '.' : ''
    const at = { ...pair.at, field: base + nameLabel(name) }
    if (previous.has(name) !== next.has(name)) {
      reportPresence(context, pair, name, at)
      continue
    }
    reportRequirement(context, pair, name, at)
    if (previous.has(name))
      compareSchema(context, { first: previous.get(name), second: next.get(name) }, at, {
        depth: visit.depth + 1,
        stack: visit.stack,
      })
  }
}

function compareRemainder(context: Context, pair: Pair): void {
  const { before, after, at, request } = pair
  const bothItems = Object.hasOwn(before, 'items') && Object.hasOwn(after, 'items')
  const rest = (schema: Schema) =>
    Object.fromEntries(
      Object.entries(schema).filter(
        ([key]) => !handled.has(key) && !(bothItems && key === 'items'),
      ),
    )
  const changed = (detail: string) =>
    report(context.emit, at, { kind: 'body-changed', risk: 'ambiguous', detail })
  if (!equivalent(context, { first: rest(before), second: rest(after) }))
    changed('Outra regra do esquema mudou.')
  if (!request) return
  const fallback = (schema: Schema) =>
    Object.hasOwn(schema, 'default') ? { default: schema.default } : {}
  if (!equivalent(context, { first: fallback(before), second: fallback(after) }))
    changed('O valor padrão mudou.')
}

/**
 * Compare two schemas recursively. `at.place` decides the direction: everything except responses is
 * data sent by the client.
 */
export function compareSchema(
  context: Context,
  { first, second }: ValuePair,
  at: Location,
  visit: Visit = { depth: 0, stack: new Set() },
): void {
  const request = at.place !== 'response'
  if (equivalent(context, { first, second }, request)) return
  const refs = referencePair(first, second)
  if (refs && visit.stack.has(refs)) return
  context.budget -= 1
  const before = viewSchema(context.left, first)
  const after = viewSchema(context.right, second)
  if (!before || !after || context.budget < 0 || visit.depth > maxDepth) {
    unresolved(context, at)
    return
  }
  const stack = refs ? new Set([...visit.stack, refs]) : visit.stack
  const pair: Pair = { before, after, at, request, emit: context.emit }
  compareKeywords(pair)
  compareFields(context, pair, { depth: visit.depth, stack })
  compareRemainder(context, pair)
  compareItems(context, pair, { depth: visit.depth, stack })
}

/** Items declared on both sides are compared; a one-sided declaration is part of the remainder. */
function compareItems(context: Context, { before, after, at }: Pair, visit: Visit): void {
  if (!Object.hasOwn(before, 'items') || !Object.hasOwn(after, 'items')) return
  const item = { ...at, field: (at.field ?? '') + '[]' }
  compareSchema(context, { first: before.items, second: after.items }, item, {
    depth: visit.depth + 1,
    stack: visit.stack,
  })
}
