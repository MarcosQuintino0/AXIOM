import { isRecord, requireThat as check } from '../../../core/shared/assertions.js'
import { fields, list, oneOf } from '../input-fields.js'
import { calculate } from './calculation.js'
import { canonical, compare, type Json, jsonValue, type Rational, rational } from './values.js'

/** The set of observations that a comparison or a rule accepts. */
export type Constraint =
  | { kind: 'values'; values: Json[] }
  | { kind: 'range'; type: 'number' | 'string'; min?: Rational; max?: Rational }
  | { kind: 'presence'; presence: 'present' | 'absent' }

export type Relation = 'same' | 'weaker' | 'narrower' | 'different'

type Range = Extract<Constraint, { kind: 'range' }>

const OPERATORS = ['equals', 'one-of', 'range', 'tolerance', 'absent', 'present'] as const

function values(value: unknown, where: string): Constraint {
  const items = list(value, where, 100)
  check(items.length > 0, where + ' must not be empty')
  return { kind: 'values', values: items.map((item) => jsonValue(item, where)) }
}

function bound(value: unknown, where: string) {
  const parsed = rational(value)
  check(
    parsed && (typeof value === 'number' || typeof value === 'string'),
    where + ' must be a number or a decimal string',
  )
  const type: Range['type'] = typeof value === 'number' ? 'number' : 'string'
  return { parsed, type, raw: value }
}

function range(value: unknown, where: string): Constraint {
  const raw = fields(value, where, [], ['min', 'max'])
  const min = raw.min === undefined ? undefined : bound(raw.min, where + ' min')
  const max = raw.max === undefined ? undefined : bound(raw.max, where + ' max')
  const first = min ?? max
  check(first, where + ' requires min or max')
  if (min && max) {
    check(min.type === max.type, where + ' bounds must share one type')
    const order = compare(min.parsed, max.parsed)
    check(order <= 0, where + ' min is above max')
    if (order === 0) return { kind: 'values', values: [min.raw] }
  }
  return {
    kind: 'range',
    type: first.type,
    ...(min && { min: min.parsed }),
    ...(max && { max: max.parsed }),
  }
}

function tolerance(expected: unknown, distance: unknown): Constraint {
  const center = bound(expected, 'expected')
  const width = bound(distance, 'comparison tolerance').parsed
  check(width.n >= 0n, 'comparison tolerance must not be negative')
  if (width.n === 0n) return { kind: 'values', values: [center.raw] }
  const { n, d } = center.parsed
  return {
    kind: 'range',
    type: center.type,
    min: { n: n * width.d - width.n * d, d: d * width.d },
    max: { n: n * width.d + width.n * d, d: d * width.d },
  }
}

/** Read a declared comparison together with its expected value. */
export function declaredConstraint(comparison: unknown, expected: unknown): Constraint {
  check(isRecord(comparison), 'comparison must be an object')
  const operator = oneOf(comparison.operator, 'comparison operator', OPERATORS)
  const extra = operator === 'tolerance' ? ['tolerance'] : []
  fields(comparison, 'comparison', ['operator', ...extra])
  if (operator === 'absent' || operator === 'present') {
    check(expected === undefined, operator + ' does not take an expected value')
    return { kind: 'presence', presence: operator }
  }
  check(expected !== undefined, operator + ' requires expected')
  if (operator === 'equals') return { kind: 'values', values: [jsonValue(expected, 'expected')] }
  if (operator === 'one-of') return values(expected, 'expected')
  if (operator === 'range') return range(expected, 'expected')
  return tolerance(expected, comparison.tolerance)
}

/** Read the outcome approved by the authority. */
export function outcomeConstraint(value: unknown): Constraint {
  check(isRecord(value) && Object.keys(value).length === 1, 'outcome requires exactly one form')
  const raw = fields(value, 'outcome', [], ['equals', 'oneOf', 'range', 'calculation', 'presence'])
  if (Object.hasOwn(raw, 'equals'))
    return { kind: 'values', values: [jsonValue(raw.equals, 'outcome equals')] }
  if (Object.hasOwn(raw, 'oneOf')) return values(raw.oneOf, 'outcome oneOf')
  if (Object.hasOwn(raw, 'range')) return range(raw.range, 'outcome range')
  if (Object.hasOwn(raw, 'calculation'))
    return { kind: 'values', values: [calculate(raw.calculation)] }
  const presence = oneOf(raw.presence, 'outcome presence', ['present', 'absent'])
  return { kind: 'presence', presence }
}

function within(scope: Range, value: Rational) {
  return (
    (!scope.min || compare(value, scope.min) >= 0) && (!scope.max || compare(value, scope.max) <= 0)
  )
}

/** Whether the range accepts this observed value, with its type. */
function contains(scope: Range, value: Json) {
  const parsed = typeof value === scope.type ? rational(value) : undefined
  return parsed !== undefined && within(scope, parsed)
}

/** Whether an observed value satisfies the constraint; `undefined` stands for an absent field. */
export function satisfies(constraint: Constraint, observed: Json | undefined) {
  if (constraint.kind === 'presence')
    return (constraint.presence === 'absent') === (observed === undefined)
  if (observed === undefined) return false
  if (constraint.kind === 'range') return contains(constraint, observed)
  const wanted = canonical(observed)
  return constraint.values.some((item) => canonical(item) === wanted)
}

function bounded(outer: Range, inner: Range) {
  const low = !outer.min || (inner.min !== undefined && within(outer, inner.min))
  const high = !outer.max || (inner.max !== undefined && within(outer, inner.max))
  return outer.type === inner.type && low && high
}

/** Whether `outer` accepts everything that `inner` accepts. */
function covers(outer: Constraint, inner: Constraint) {
  if (outer.kind === 'presence') {
    const absent = inner.kind === 'presence' && inner.presence === 'absent'
    return outer.presence === 'absent' ? absent : !absent
  }
  if (inner.kind === 'presence') return false
  if (inner.kind === 'values') return inner.values.every((item) => satisfies(outer, item))
  return outer.kind === 'range' && bounded(outer, inner)
}

/** How a declared comparison stands against the reference. */
export function relate(declared: Constraint, reference: Constraint): Relation {
  const loose = covers(declared, reference)
  const strict = covers(reference, declared)
  if (loose) return strict ? 'same' : 'weaker'
  return strict ? 'narrower' : 'different'
}
