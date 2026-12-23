import { type Alternative, alternatives, declaredTypes, draft, type Field } from './claims.js'
import { hasInvertedRange, lowerBounds, rangeConflict, upperBounds } from './ranges.js'
import { type Draft, type FieldType, NUMERIC_BOUNDS, type NumericBound } from './types.js'
import { neighbours, stepFor } from './values.js'

type Position = 'below' | 'at' | 'above'

const LABELS: Record<NumericBound, string> = {
  minimum: 'o mínimo',
  maximum: 'o máximo',
  exclusiveMinimum: 'o mínimo exclusivo',
  exclusiveMaximum: 'o máximo exclusivo',
}

/** The limit itself plus the nearest value on the side that the limit refuses. */
const MANDATORY: Record<NumericBound, readonly Position[]> = {
  minimum: ['below', 'at'],
  maximum: ['at', 'above'],
  exclusiveMinimum: ['at', 'above'],
  exclusiveMaximum: ['below', 'at'],
}

interface Numeric {
  field: Field
  types: Alternative<FieldType>[]
  steps: Alternative<number>[]
  integer: boolean
  /** No numeric type was declared, so the neighbours remain an open question. */
  untyped: boolean
}

const describe = (position: Position, name: NumericBound, value: number) => {
  const lead = { below: 'Logo abaixo d', at: 'Sobre ', above: 'Logo acima d' }[position]
  return lead + LABELS[name] + ': ' + value
}

function precisionGap(context: Numeric, name: NumericBound, limit: number): Draft {
  return draft({
    technique: name,
    variant: 'review',
    mandatory: false,
    input: { mode: 'none' },
    value: 'Vizinhos não calculados para ' + limit,
    question: 'Que vizinhos de ' + limit + ' a regra aceita, dado o passo ou a precisão?',
    basis: [name, limit, 'review'],
    sources: context.field.sources,
    gap: true,
  })
}

function boundDrafts(
  context: Numeric,
  name: NumericBound,
  alternative: Alternative<number>,
  disputed: Alternative<unknown>[],
): Draft[] {
  const limit = alternative.value
  // A fraction next to a whole limit would test the type of an untyped field, not its limit.
  const whole = context.untyped && !context.steps.length && Number.isInteger(limit)
  const step = stepFor(limit, context.integer || whole, context.steps[0]?.value)
  const positions = step === undefined ? undefined : neighbours(limit, step)
  if (!positions) return [precisionGap(context, name, limit)]
  return (['below', 'at', 'above'] as const).flatMap((position) => {
    const value = positions[position]
    if (value === undefined) return []
    return [
      draft(
        {
          technique: name,
          variant: position,
          mandatory: positions.at === undefined || MANDATORY[name].includes(position),
          input: { mode: 'literal', value },
          value: describe(position, name, value),
          basis: [name, limit, context.integer, step],
          sources: alternative.sources,
          gap: context.untyped,
          ...(context.untyped && { question: 'Qual é o tipo numérico do campo?' }),
        },
        disputed,
        context.types,
        context.steps,
      ),
    ]
  })
}

/** A value between two multiples and inside the limits, or `undefined` when none is safe. */
function offStepValue(context: Numeric, step: number) {
  if (context.integer && !Number.isInteger(step)) return undefined
  const lower = lowerBounds(context.field)[0]?.value.limit ?? 0
  const offset = context.integer ? 1 : step / 2
  const value = Number((Math.ceil(lower / step) * step + offset).toFixed(12))
  if (!Number.isSafeInteger(Math.trunc(value)) || Number.isInteger(value / step)) return undefined
  const upper = upperBounds(context.field)[0]?.value.limit
  return upper === undefined || value < upper ? value : undefined
}

/** One value that breaks only `multipleOf`. */
function offStep(context: Numeric, multiple: Alternative<number>): Draft[] {
  const step = multiple.value
  if (context.integer && step === 1) return []
  const value = offStepValue(context, step)
  const found = value !== undefined
  return [
    draft(
      {
        technique: 'multipleOf',
        variant: found ? 'off' : 'review',
        mandatory: found,
        input: found ? { mode: 'literal', value } : { mode: 'none' },
        value: found ? 'Fora do passo: ' + value : 'Valor fora do passo não calculado',
        basis: ['multipleOf', step, context.integer],
        sources: multiple.sources,
        gap: !found || context.untyped,
        ...(!found && { question: 'Que valor fora do passo ' + step + ' cabe nos limites?' }),
      },
      context.steps,
      context.types,
    ),
  ]
}

function mismatch(field: Field, types: Alternative<FieldType>[]): Draft {
  return draft({
    technique: 'range',
    variant: 'type-mismatch',
    mandatory: false,
    input: { mode: 'none' },
    value: 'Limite numérico em campo que não é número',
    question: 'O limite numérico não combina com o tipo do campo. O que vale?',
    basis: ['numeric-limit', types.map((item) => item.value)],
    sources: field.sources,
    gap: true,
  })
}

/** Values just below, on and just above each numeric limit, plus one value off the step. */
export function numericDrafts(field: Field): Draft[] {
  const steps = alternatives(field, (claim) => claim.constraints.multipleOf)
  const bounds = NUMERIC_BOUNDS.map((name) => ({
    name,
    found: alternatives(field, (claim) => claim.constraints[name]),
  }))
  if (!steps.length && bounds.every((item) => !item.found.length)) return []
  const types = declaredTypes(field).filter((item) => item.value !== 'unknown')
  const numeric = types.filter((item) => item.value === 'integer' || item.value === 'number')
  if (types.length && !numeric.length) return [mismatch(field, types)]
  const context: Numeric = {
    field,
    types,
    steps,
    integer: numeric.length > 0 && numeric.every((item) => item.value === 'integer'),
    untyped: !numeric.length,
  }
  const lower = lowerBounds(field)
  const upper = upperBounds(field)
  if (hasInvertedRange(lower, upper)) return [rangeConflict(lower, upper)]
  return [
    ...bounds.flatMap(({ name, found }) => {
      const disputed = name.toLowerCase().endsWith('minimum') ? lower : upper
      return found.flatMap((item) => boundDrafts(context, name, item, disputed))
    }),
    ...steps.flatMap((item) => offStep(context, item)),
  ]
}
