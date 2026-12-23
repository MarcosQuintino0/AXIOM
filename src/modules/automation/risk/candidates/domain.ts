import { type Alternative, alternatives, declaredTypes, draft, type Field } from './claims.js'
import { lowerBounds, upperBounds } from './ranges.js'
import type { Draft, FieldType, Scalar } from './types.js'

/** One refused sample per known format. Unknown formats never receive a made-up value. */
const INVALID_FORMATS = new Map([
  ['date', '2024-02-30'],
  ['date-time', '2024-13-01T00:00:00Z'],
  ['email', 'sem-arroba'],
  ['uuid', 'nao-e-uuid'],
  ['uri', 'endereco sem esquema'],
  ['ipv4', '999.1.1.1'],
])

const matchesType = (value: Scalar, type: FieldType) => {
  if (value === null || type === 'unknown') return true
  if (type === 'integer') return Number.isInteger(value)
  return typeof value === type
}

/** A value that is certainly outside the list, when the list has one scalar kind. */
function outsideOf(values: Scalar[]): Scalar | undefined {
  if (values.every((item) => typeof item === 'string')) {
    let candidate = 'fora-do-enum'
    while (values.includes(candidate)) candidate += '-x'
    return candidate
  }
  if (values.every((item) => typeof item === 'number')) {
    const above = Math.max(...values) + 1
    return values.includes(above) || !Number.isSafeInteger(Math.trunc(above)) ? undefined : above
  }
  if (values.every((item) => typeof item === 'boolean'))
    return [true, false].find((item) => !values.includes(item))
  return undefined
}

function enumOutside(field: Field, values: Scalar[]): Parameters<typeof draft>[0] {
  const outside = outsideOf(values)
  const open = outside === undefined
  return {
    technique: 'enum',
    variant: 'outside',
    mandatory: !open,
    input: open ? { mode: 'none' } : { mode: 'literal', value: outside },
    value: open ? 'Sem valor seguro fora da lista' : 'Fora da lista: ' + JSON.stringify(outside),
    basis: ['enum', values],
    sources: field.sources,
    gap: open,
    ...(open && { question: 'Que valor deve ficar fora da lista?' }),
  }
}

function enumDrafts(field: Field): Draft[] {
  const found = alternatives(field, (claim) => claim.constraints.enum)
  const types = declaredTypes(field)
  return found.flatMap(({ value: values, sources }) => {
    const members = values.map((member, index) => {
      const mismatched = types.some((item) => !matchesType(member, item.value))
      const built = draft(
        {
          technique: 'enum',
          variant: 'member-' + (index + 1),
          mandatory: false,
          input: { mode: 'literal', value: member },
          value: 'Valor da lista: ' + JSON.stringify(member),
          basis: ['enum', values],
          sources,
        },
        found,
      )
      return mismatched
        ? {
            ...built,
            status: 'conflict' as const,
            question: 'O valor da lista não combina com o tipo. O que vale?',
          }
        : built
    })
    return [...members, draft({ ...enumOutside(field, values), sources }, found)]
  })
}

function formatDrafts(field: Field): Draft[] {
  const found = alternatives(field, (claim) => claim.constraints.format)
  return found.map(({ value: format, sources }) => {
    const sample = INVALID_FORMATS.get(format)
    return draft(
      {
        technique: 'format',
        variant: 'invalid',
        mandatory: sample !== undefined,
        input: sample === undefined ? { mode: 'none' } : { mode: 'literal', value: sample },
        value:
          sample === undefined ? 'Formato sem exemplo seguro: ' + format : 'Recusado: ' + sample,
        basis: ['format', format],
        sources,
        gap: sample === undefined,
        ...(sample === undefined && {
          question: 'Quais valores cumprem e quais violam o formato ' + format + '?',
        }),
      },
      found,
    )
  })
}

function patternDrafts(field: Field): Draft[] {
  const found = alternatives(field, (claim) => claim.constraints.pattern)
  return found.map(({ value: pattern, sources }) =>
    draft(
      {
        technique: 'pattern',
        variant: 'review',
        mandatory: false,
        input: { mode: 'none' },
        value: 'Padrão declarado, sem valor inventado',
        question: 'Quais valores cumprem e quais violam o padrão?',
        basis: ['pattern', pattern],
        sources,
        gap: true,
      },
      found,
    ),
  )
}

const PROPERTIES: readonly [string, (field: Field) => Alternative<unknown>[]][] = [
  ['type', declaredTypes],
  ['required', (field) => alternatives(field, (claim) => claim.required)],
  ['nullable', (field) => alternatives(field, (claim) => claim.nullable)],
  ['format', (field) => alternatives(field, (claim) => claim.constraints.format)],
  ['pattern', (field) => alternatives(field, (claim) => claim.constraints.pattern)],
  ['enum', (field) => alternatives(field, (claim) => claim.constraints.enum)],
  ['lower-limit', lowerBounds],
  ['upper-limit', upperBounds],
  ['multipleOf', (field) => alternatives(field, (claim) => claim.constraints.multipleOf)],
  ['minLength', (field) => alternatives(field, (claim) => claim.constraints.minLength)],
  ['maxLength', (field) => alternatives(field, (claim) => claim.constraints.maxLength)],
  ['minItems', (field) => alternatives(field, (claim) => claim.constraints.minItems)],
  ['maxItems', (field) => alternatives(field, (claim) => claim.constraints.maxItems)],
]

/** One explicit record per property on which the sources disagree. */
function disagreements(field: Field): Draft[] {
  return PROPERTIES.flatMap(([property, read]) => {
    const found = read(field)
    if (found.length < 2) return []
    const values = found.map((item) => item.value)
    const shown = JSON.stringify(values).slice(0, 200)
    return [
      draft(
        {
          technique: property,
          variant: 'disagreement',
          mandatory: false,
          input: { mode: 'none' },
          value: 'Fontes discordam sobre ' + property,
          question: 'As fontes discordam sobre ' + property + ': ' + shown + '. Qual vale?',
          basis: [property, values],
          sources: found.flatMap((item) => item.sources),
        },
        found,
      ),
    ]
  })
}

function pendingDrafts(field: Field): Draft[] {
  const notes = new Set(field.claims.flatMap((claim) => claim.pending))
  return [...notes].map((note, index) =>
    draft({
      technique: 'review',
      variant: 'pending-' + (index + 1),
      mandatory: false,
      input: { mode: 'none' },
      value: 'Dúvida aberta',
      question: note,
      basis: ['pending', note],
      sources: field.sources,
      gap: true,
    }),
  )
}

/** Enumerations, formats and patterns, then every disagreement and open doubt. */
export function domainDrafts(field: Field): Draft[] {
  return [
    ...enumDrafts(field),
    ...formatDrafts(field),
    ...patternDrafts(field),
    ...disagreements(field),
    ...pendingDrafts(field),
  ]
}
