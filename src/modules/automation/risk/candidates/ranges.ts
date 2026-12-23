import { type Alternative, alternatives, draft, type Field, mergeSources } from './claims.js'
import type { Draft } from './types.js'

export interface Limit {
  limit: number
  exclusive: boolean
}

type Side = 'minimum' | 'maximum'

/** The effective limit of one claim: inclusive and exclusive forms are one property. */
function side(field: Field, name: Side): Alternative<Limit>[] {
  const lower = name === 'minimum'
  return alternatives(field, (claim) => {
    const inclusive = claim.constraints[name]
    const exclusive = claim.constraints[lower ? 'exclusiveMinimum' : 'exclusiveMaximum']
    if (exclusive === undefined)
      return inclusive === undefined ? undefined : { limit: inclusive, exclusive: false }
    const tighter =
      inclusive === undefined || (lower ? exclusive >= inclusive : exclusive <= inclusive)
    return tighter ? { limit: exclusive, exclusive: true } : { limit: inclusive, exclusive: false }
  })
}

/** Declared lower limits, one entry per distinct effective value. */
export const lowerBounds = (field: Field) => side(field, 'minimum')

/** Declared upper limits, one entry per distinct effective value. */
export const upperBounds = (field: Field) => side(field, 'maximum')

/** Whether any declared pair of limits admits no value at all. */
export function hasInvertedRange(lower: Alternative<Limit>[], upper: Alternative<Limit>[]) {
  return lower.some(({ value: from }) =>
    upper.some(
      ({ value: to }) =>
        from.limit > to.limit || (from.limit === to.limit && (from.exclusive || to.exclusive)),
    ),
  )
}

/** One conflict replaces the boundary cases of an empty range, listing every declared limit. */
export function rangeConflict(lower: Alternative<unknown>[], upper: Alternative<unknown>[]): Draft {
  const declared = (items: Alternative<unknown>[]) => items.map((item) => item.value)
  const conflict = draft({
    technique: 'range',
    variant: 'inverted',
    mandatory: false,
    input: { mode: 'none' },
    value: 'Intervalo sem nenhum valor possível',
    question:
      'O limite inferior ' +
      JSON.stringify(declared(lower)) +
      ' não admite o superior ' +
      JSON.stringify(declared(upper)) +
      '. Qual está certo?',
    basis: ['range', declared(lower), declared(upper)],
    sources: mergeSources([...lower, ...upper].flatMap((item) => item.sources)),
  })
  return { ...conflict, status: 'conflict' }
}
