import { alternatives, declaredTypes, draft, type Field } from './claims.js'
import type { CandidateInput, Draft, FieldType } from './types.js'

type Wrong = readonly [variant: string, value: unknown]

const WRONG: Record<Exclude<FieldType, 'unknown'>, readonly Wrong[]> = {
  string: [
    ['number', 123],
    ['boolean', true],
    ['array', ['a']],
    ['object', { a: 1 }],
  ],
  integer: [
    ['string', '1'],
    ['decimal', 1.5],
    ['boolean', true],
  ],
  number: [
    ['string', '1'],
    ['boolean', true],
  ],
  boolean: [
    ['string', 'true'],
    ['number', 1],
  ],
  array: [
    ['object', { a: 1 }],
    ['string', 'a'],
  ],
  object: [
    ['array', ['a']],
    ['string', 'a'],
  ],
}

const literal = (value: unknown): CandidateInput => ({ mode: 'literal', value })

function omission(field: Field): Draft[] {
  if (field.location === 'path') return []
  const required = alternatives(field, (claim) => claim.required)
  const question = required.length ? undefined : 'O campo é obrigatório?'
  return [
    draft(
      {
        technique: 'omission',
        variant: 'absent',
        mandatory: required.some((item) => item.value),
        input: { mode: 'absent' },
        value: 'Campo ausente',
        basis: ['required', required.map((item) => item.value)],
        sources: field.sources,
        gap: !required.length,
        ...(question !== undefined && { question }),
      },
      required,
    ),
  ]
}

function explicitNull(field: Field): Draft[] {
  if (field.location !== 'body') return []
  const nullable = alternatives(field, (claim) => claim.nullable)
  const question = nullable.length ? undefined : 'O campo aceita nulo?'
  return [
    draft(
      {
        technique: 'null',
        variant: 'explicit',
        mandatory: nullable.some((item) => !item.value),
        input: { mode: 'null' },
        value: 'Nulo explícito',
        basis: ['nullable', nullable.map((item) => item.value)],
        sources: field.sources,
        gap: !nullable.length,
        ...(question !== undefined && { question }),
      },
      nullable,
    ),
  ]
}

/** Outside the body every value travels as text, so only numbers and booleans can be mistyped. */
function wrongValues(field: Field, type: Exclude<FieldType, 'unknown'>): readonly Wrong[] {
  if (field.location === 'body') return WRONG[type]
  return type === 'integer' || type === 'number' || type === 'boolean' ? [['string', 'abc']] : []
}

function unknownType(field: Field): Draft {
  return draft({
    technique: 'type',
    variant: 'review',
    mandatory: false,
    input: { mode: 'none' },
    value: 'Tipo não declarado',
    question: 'Qual é o tipo do campo?',
    basis: ['type', 'unknown'],
    sources: field.sources,
    gap: true,
  })
}

function wrongType(field: Field): Draft[] {
  const types = declaredTypes(field)
  if (!types.length) return [unknownType(field)]
  return types.flatMap(({ value: type, sources }) =>
    type === 'unknown'
      ? []
      : wrongValues(field, type).map(([variant, value], index) =>
          draft(
            {
              technique: 'type',
              variant,
              mandatory: index === 0,
              input: literal(value),
              value: 'Tipo errado: ' + JSON.stringify(value),
              basis: ['type', type, variant],
              sources,
            },
            types,
          ),
        ),
  )
}

const EMPTY = { string: '', array: [], object: {} } as const

function empty(field: Field): Draft[] {
  if (field.location === 'path') return []
  const types = declaredTypes(field)
  const required = alternatives(field, (claim) => claim.required)
  return types.flatMap(({ value: type, sources }) => {
    if (type !== 'string' && type !== 'array' && type !== 'object') return []
    if (type !== 'string' && field.location !== 'body') return []
    return [
      draft(
        {
          technique: 'empty',
          variant: type,
          mandatory: required.some((item) => item.value),
          input: literal(EMPTY[type]),
          value: 'Vazio: ' + JSON.stringify(EMPTY[type]),
          basis: ['type', type, 'empty'],
          sources,
        },
        types,
      ),
    ]
  })
}

function falsy(field: Field): Draft[] {
  const types = declaredTypes(field)
  const kinds = new Set(
    types.flatMap(({ value }) => {
      if (value === 'boolean') return ['false' as const]
      return value === 'integer' || value === 'number' ? ['zero' as const] : []
    }),
  )
  return [...kinds].map((variant) => {
    const value = variant === 'zero' ? 0 : false
    return draft(
      {
        technique: 'falsy',
        variant,
        mandatory: false,
        input: literal(value),
        value: 'Valor falso: ' + String(value),
        basis: ['type', variant],
        sources: field.sources,
      },
      types,
    )
  })
}

/** Absence, null, wrong type, empty and falsy values, each changing a single condition. */
export function presenceDrafts(field: Field): Draft[] {
  return [
    ...omission(field),
    ...explicitNull(field),
    ...wrongType(field),
    ...empty(field),
    ...falsy(field),
  ]
}
