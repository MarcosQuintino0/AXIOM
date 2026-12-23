import { type Alternative, alternatives, declaredTypes, draft, type Field } from './claims.js'
import { hasInvertedRange, type Limit, rangeConflict } from './ranges.js'
import type { CandidateInput, Draft, FieldType, SizeBound } from './types.js'

interface Family {
  type: FieldType
  minimum: SizeBound
  maximum: SizeBound
  unit: string
  build: (size: number) => CandidateInput
}

const FAMILIES: readonly Family[] = [
  {
    type: 'string',
    minimum: 'minLength',
    maximum: 'maxLength',
    unit: 'caracteres',
    build: (length) => ({ mode: 'length', length }),
  },
  {
    type: 'array',
    minimum: 'minItems',
    maximum: 'maxItems',
    unit: 'itens',
    build: (count) => ({ mode: 'items', count }),
  },
]

interface Context {
  family: Family
  field: Field
  types: Alternative<FieldType>[]
  disputed: Alternative<number>[]
  question: string | undefined
}

/** A length needs a real value, so an undeclared type, pattern or format leaves an open question. */
function openQuestion(field: Field, types: Alternative<FieldType>[], family: Family) {
  if (!types.length) return 'Qual é o tipo do campo?'
  if (!types.some((item) => item.value === family.type))
    return 'O limite de tamanho não combina com o tipo do campo. O que vale?'
  const shaped = field.claims.some(
    ({ constraints }) => constraints.pattern !== undefined || constraints.format !== undefined,
  )
  return shaped ? 'Que valor com esse tamanho respeita o padrão ou formato?' : undefined
}

function sizeDrafts(context: Context, name: SizeBound, item: Alternative<number>): Draft[] {
  const { family, question } = context
  const atMinimum = name === family.minimum
  const positions = [
    ['below', item.value - 1],
    ['at', item.value],
    ['above', item.value + 1],
  ] as const
  return positions.flatMap(([variant, size]) => {
    if (size < 0) return []
    return [
      draft(
        {
          technique: name,
          variant,
          mandatory: variant === 'at' || variant === (atMinimum ? 'below' : 'above'),
          input: family.build(size),
          value: size + ' ' + family.unit,
          basis: [name, item.value],
          sources: item.sources,
          gap: question !== undefined,
          ...(question !== undefined && { question }),
        },
        context.disputed,
        context.types,
      ),
    ]
  })
}

function familyDrafts(field: Field, family: Family): Draft[] {
  const minimum = alternatives(field, (claim) => claim.constraints[family.minimum])
  const maximum = alternatives(field, (claim) => claim.constraints[family.maximum])
  if (!minimum.length && !maximum.length) return []
  const types = declaredTypes(field).filter((item) => item.value !== 'unknown')
  const asLimit = (items: Alternative<number>[]): Alternative<Limit>[] =>
    items.map((item) => ({ ...item, value: { limit: item.value, exclusive: false } }))
  if (hasInvertedRange(asLimit(minimum), asLimit(maximum))) return [rangeConflict(minimum, maximum)]
  const question = openQuestion(field, types, family)
  const sides = [
    { name: family.minimum, found: minimum },
    { name: family.maximum, found: maximum },
  ]
  return sides.flatMap(({ name, found }) =>
    found.flatMap((item) =>
      sizeDrafts({ family, field, types, disputed: found, question }, name, item),
    ),
  )
}

/** Lengths and item counts just below, on and just above each limit. */
export function sizeFieldDrafts(field: Field): Draft[] {
  return FAMILIES.flatMap((family) => familyDrafts(field, family))
}
