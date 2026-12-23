import { rational } from '../oracle/values.js'
import { type Emit, type Location, report, type Risk } from './contract-changes.js'
import { stableText } from './contract-equal.js'
import type { Schema } from './contract-view.js'

/** Two schema views at one location. `request` also covers parameters. */
export interface Pair {
  before: Schema
  after: Schema
  at: Location
  request: boolean
  emit: Emit
}

type Shift = 'tighter' | 'looser' | 'changed'
type Bound = { value: number; exclusive: boolean }

/** Tightening breaks senders; loosening may surprise readers. */
function shiftRisk(request: boolean, shift: Shift): Risk {
  if (shift === 'changed') return 'ambiguous'
  if (request) return shift === 'tighter' ? 'breaking' : 'compatible'
  return shift === 'tighter' ? 'compatible' : 'ambiguous'
}

function declaredTypes(schema: Schema): string[] {
  const list: unknown[] = Array.isArray(schema.type) ? schema.type : [schema.type]
  const declared = list.filter((name): name is string => typeof name === 'string')
  const nonNull = declared.filter((name) => name !== 'null')
  return nonNull.length ? nonNull : declared
}

function acceptsNull(schema: Schema): boolean {
  return (
    schema.nullable === true ||
    schema.type === 'null' ||
    (Array.isArray(schema.type) && schema.type.includes('null'))
  )
}

function covers(wide: string[], narrow: string[]): boolean {
  if (!wide.length) return true
  if (!narrow.length) return false
  return narrow.every(
    (name) => wide.includes(name) || (name === 'integer' && wide.includes('number')),
  )
}

function compareType({ before, after, at, request, emit }: Pair): void {
  const previous = declaredTypes(before)
  const next = declaredTypes(after)
  const widened = covers(next, previous)
  const narrowed = covers(previous, next)
  if (widened && narrowed) return
  const compatible = request ? widened : narrowed
  const direction = widened ? 'ficou mais amplo' : narrowed ? 'ficou mais restrito' : 'mudou'
  const risk = compatible ? 'compatible' : 'breaking'
  report(emit, at, { kind: 'type-changed', risk, detail: `O tipo ${direction}.` })
}

function compareNullability({ before, after, at, request, emit }: Pair): void {
  const next = acceptsNull(after)
  if (acceptsNull(before) === next) return
  const risk = request === next ? 'compatible' : 'breaking'
  const detail = next ? 'Passou a aceitar nulo.' : 'Deixou de aceitar nulo.'
  report(emit, at, { kind: 'nullability-changed', risk, detail })
}

function compareFormat({ before, after, at, request, emit }: Pair): void {
  if (before.format === after.format) return
  let shift: Shift = 'changed'
  if (before.format === undefined) shift = 'tighter'
  else if (after.format === undefined) shift = 'looser'
  const risk = shiftRisk(request, shift)
  report(emit, at, { kind: 'format-changed', risk, detail: 'O formato mudou.' })
}

function members(schema: Schema): Set<string> | undefined {
  if (!Array.isArray(schema.enum)) return
  return new Set(schema.enum.map((item: unknown) => stableText(item)))
}

function counted(count: number, verb: 'adicionado' | 'removido'): string {
  return count === 1
    ? `Um valor permitido foi ${verb}.`
    : `${count} valores permitidos foram ${verb}s.`
}

function compareEnum({ before, after, at, request, emit }: Pair): void {
  const previous = members(before)
  const next = members(after)
  const note = (shift: Shift, detail: string) =>
    report(emit, at, { kind: 'enum-changed', risk: shiftRisk(request, shift), detail })
  if (!previous || !next) {
    if (next) note('tighter', 'Os valores permitidos passaram a ser restritos.')
    if (previous) note('looser', 'A restrição de valores permitidos foi removida.')
    return
  }
  const removed = [...previous].filter((item) => !next.has(item)).length
  const added = [...next].filter((item) => !previous.has(item)).length
  if (removed) note('tighter', counted(removed, 'removido'))
  if (added) note('looser', counted(added, 'adicionado'))
}

function rangeBound(schema: Schema, side: 'minimum' | 'maximum'): Bound | undefined {
  const exclusiveKey = side === 'minimum' ? 'exclusiveMinimum' : 'exclusiveMaximum'
  const plain = schema[side]
  const exclusive = schema[exclusiveKey]
  const inclusive =
    typeof plain === 'number' ? { value: plain, exclusive: exclusive === true } : undefined
  if (typeof exclusive !== 'number') return inclusive
  const strict = { value: exclusive, exclusive: true }
  if (!inclusive) return strict
  const direction = side === 'minimum' ? 1 : -1
  return (inclusive.value - exclusive) * direction > 0 ? inclusive : strict
}

function sizeBound(schema: Schema, key: string): Bound | undefined {
  const value = schema[key]
  if (typeof value !== 'number' || (key.startsWith('min') && value <= 0)) return
  return { value, exclusive: false }
}

function boundShift(
  previous: Bound | undefined,
  next: Bound | undefined,
  lower: boolean,
): Shift | undefined {
  if (!previous || !next) {
    if (next) return 'tighter'
    return previous ? 'looser' : undefined
  }
  if (previous.value !== next.value)
    return next.value > previous.value === lower ? 'tighter' : 'looser'
  if (previous.exclusive === next.exclusive) return
  return next.exclusive ? 'tighter' : 'looser'
}

function isMultiple(value: number, base: number): boolean {
  const amount = rational(value)
  const divisor = rational(base)
  if (!amount || !divisor || divisor.n <= 0n || amount.n <= 0n) return false
  return (amount.n * divisor.d) % (amount.d * divisor.n) === 0n
}

/** Keywords without a numeric order: a changed value is comparable only for divisibility. */
function presenceShift(previous: unknown, next: unknown): Shift | undefined {
  if (previous === next) return
  if (previous === undefined) return 'tighter'
  if (next === undefined) return 'looser'
  if (typeof previous !== 'number' || typeof next !== 'number') return 'changed'
  if (isMultiple(next, previous)) return 'tighter'
  return isMultiple(previous, next) ? 'looser' : 'changed'
}

const sizes = [
  ['minLength', 'O tamanho mínimo'],
  ['maxLength', 'O tamanho máximo'],
  ['minItems', 'A quantidade mínima de itens'],
  ['maxItems', 'A quantidade máxima de itens'],
] as const

function limitShifts(before: Schema, after: Schema): [string, Shift | undefined][] {
  const ranges = (['minimum', 'maximum'] as const).map((key): [string, Shift | undefined] => [
    key === 'minimum' ? 'O limite mínimo' : 'O limite máximo',
    boundShift(rangeBound(before, key), rangeBound(after, key), key === 'minimum'),
  ])
  const lengths = sizes.map(([key, label]): [string, Shift | undefined] => [
    label,
    boundShift(sizeBound(before, key), sizeBound(after, key), key.startsWith('min')),
  ])
  return [
    ...ranges,
    ...lengths,
    ['A regra de múltiplo', presenceShift(before.multipleOf, after.multipleOf)],
    ['O padrão de texto', presenceShift(before.pattern, after.pattern)],
  ]
}

function compareLimits({ before, after, at, request, emit }: Pair): void {
  for (const [label, shift] of limitShifts(before, after)) {
    if (!shift) continue
    let effect = 'mudou'
    if (shift !== 'changed')
      effect = shift === 'tighter' ? 'ficou mais restrito' : 'ficou menos restrito'
    // Agreement follows the leading article of the label.
    if (label.startsWith('A ')) effect = effect.replace('restrito', 'restrita')
    const risk = shiftRisk(request, shift)
    report(emit, at, { kind: 'limit-changed', risk, detail: `${label} ${effect}.` })
  }
}

/** Compare the scalar keywords of two schemas, honoring the direction of the data. */
export function compareKeywords(pair: Pair): void {
  compareType(pair)
  compareNullability(pair)
  compareFormat(pair)
  compareEnum(pair)
  compareLimits(pair)
}
