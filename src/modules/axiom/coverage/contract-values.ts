/** Values to try in one field. A value is only called valid when every known restriction allows it. */
import { digest } from '../../../core/shared/hash.js'
import { Decimal } from './contract-decimal.js'

export type Location = 'body' | 'formData' | 'query' | 'header' | 'cookie' | 'path'

/** One field of a request, with only what the contract declares about it. */
export interface Field {
  field: string
  required: boolean
  /** The field cannot be calculated. It becomes a question. */
  review: boolean
  limits: Partial<Record<string, number | Decimal>>
  type?: string | null
  nullable?: boolean
  enum?: readonly unknown[]
  /** Declared options, including those that cannot be shown. */
  enumSize?: number | null
  /** Where the field travels. The body is the default. */
  location?: Location
  /** The only option is a constant. */
  fixed?: boolean
  pattern?: string
  format?: string
  /** Declared restrictions that this reading does not calculate. */
  uncalculated?: readonly string[]
  /** Why the field needs a review. */
  reasons?: readonly string[]
  /** Only answers bring this field. */
  readOnly?: boolean
  /** Another part of the body may restrict this field, so nothing can be called valid. */
  partial?: boolean
}

/** One value to send and whether the contract accepts it. */
export interface Attempt {
  kind: string
  title: string
  input: string
  accepted: boolean
  why: string
}

export const typeNames: ReadonlyMap<string, string> = new Map([
  ['integer', 'número inteiro'],
  ['number', 'número'],
  ['string', 'texto'],
  ['boolean', 'verdadeiro ou falso'],
  ['array', 'lista'],
  ['object', 'objeto'],
])
const shownValues = 20
const one = new Decimal(1n, 0)

/** Outside a JSON body every value travels as text. */
const isText = (field: Field) => (field.location ?? 'body') !== 'body'
const isNumeric = (field: Field) => field.type === 'integer' || field.type === 'number'
const isClosed = (field: Field) => (field.enumSize ?? field.enum?.length ?? 0) > 0

const bounds: readonly (readonly [string, string])[] = [
  ['minimum', 'mínimo'],
  ['exclusiveMinimum', 'maior que'],
  ['maximum', 'máximo'],
  ['exclusiveMaximum', 'menor que'],
  ['minLength', 'mínimo de caracteres:'],
  ['maxLength', 'máximo de caracteres:'],
  ['multipleOf', 'múltiplo de'],
  ['minItems', 'mínimo de itens:'],
  ['maxItems', 'máximo de itens:'],
]

/** The options, with a code that changes when an option outside the sentence changes. */
function optionText({ enum: list = [], enumSize, fixed }: Field) {
  const withheld = (enumSize ?? list.length) - list.length
  const values = list.map(String)
  const rest = values.length - shownValues
  const code = digest(JSON.stringify(values)).slice(0, 10)
  const parts = [
    ...(values.length ? [values.slice(0, shownValues).join(', ')] : []),
    ...(rest > 0 ? [`e mais ${rest} (código da lista: ${code})`] : []),
    ...(withheld > 0 ? [`(não mostrados por segurança ou tamanho: ${withheld})`] : []),
  ]
  return parts.length ? [`${fixed ? 'valor fixo' : 'valores'}: ${parts.join(' ')}`] : []
}

function nullText(field: Field) {
  if (isText(field)) return []
  if (!field.nullable) return ['não aceita nulo']
  const unclear = isClosed(field) && !field.enum?.includes(null)
  return [unclear ? 'não está claro se aceita nulo' : 'aceita nulo']
}

/** The field in one sentence, only with what the contract says. */
export function describe(field: Field) {
  const type = typeNames.get(field.type ?? '') ?? 'tipo não informado'
  if (field.readOnly) return `${field.field}: ${type}, somente na resposta.`
  const limits = bounds.flatMap(([name, label]) => {
    const value = field.limits[name]
    return value === undefined ? [] : [`${label} ${String(Decimal.of(value) ?? value)}`]
  })
  const { pattern, format, uncalculated = [] } = field
  const parts = [
    type,
    field.required ? 'obrigatório' : 'opcional',
    ...limits,
    ...(format ? [`formato: ${format}`] : []),
    ...(pattern === undefined ? [] : [`padrão: ${pattern}`]),
    ...optionText(field),
    ...(uncalculated.length ? [`outras restrições: ${uncalculated.join(', ')}`] : []),
    ...nullText(field),
  ]
  return `${field.field}: ${parts.join(', ')}.`
}

interface Bound {
  value: Decimal
  included: boolean
}
type Side = 'min' | 'max'

const sides = {
  min: {
    names: ['minimum', 'exclusiveMinimum'],
    refused: 'below-min',
    exact: ['Valor mínimo', 'Abaixo do mínimo'],
    near: ['Primeiro valor acima do limite', 'Valor logo acima do limite'],
    equal: 'Igual ao limite não incluído',
  },
  max: {
    names: ['maximum', 'exclusiveMaximum'],
    refused: 'above-max',
    exact: ['Valor máximo', 'Acima do máximo'],
    near: ['Último valor abaixo do limite', 'Valor logo abaixo do limite'],
    equal: 'Igual ao limite superior não incluído',
  },
} as const

/** OpenAPI 3.1 allows both forms of a limit together. The most restrictive one is in force. */
function boundOf(field: Field, side: Side): Bound | undefined {
  const [inclusive, exclusive] = sides[side].names
  const included = Decimal.of(field.limits[inclusive])
  const excluded = Decimal.of(field.limits[exclusive])
  if (!excluded) return included && { value: included, included: true }
  if (!included) return { value: excluded, included: false }
  const order = excluded.compare(included) * (side === 'min' ? 1 : -1)
  return order >= 0 ? { value: excluded, included: false } : { value: included, included: true }
}

/** Whether a value respects one limit. A limit that does not exist refuses nothing. */
function respects(value: Decimal, bound: Bound | undefined, side: Side) {
  if (!bound) return true
  const order = value.compare(bound.value) * (side === 'min' ? 1 : -1)
  return order > 0 || (order === 0 && bound.included)
}
const allows = (field: Field, value: Decimal) =>
  respects(value, boundOf(field, 'min'), 'min') && respects(value, boundOf(field, 'max'), 'max')

/** Distance between valid values. A plain decimal number has none. */
function gridOf(field: Field) {
  const multiple = Decimal.of(field.limits.multipleOf)
  if (field.type !== 'integer') return multiple
  return multiple ? multiple.commonMultiple(one) : one
}

interface Edge {
  inside: Decimal
  outside: Decimal
}

/** The valid and the refused value next to a lower limit. */
function lowerEdge({ value, included }: Bound, grid: Decimal | undefined, step: Decimal): Edge {
  if (!grid)
    return included
      ? { inside: value, outside: value.plus(step.negated()) }
      : { inside: value.plus(step), outside: value }
  const first = value.ceilTo(grid)
  const inside = included || first.compare(value) ? first : first.plus(grid)
  return { inside, outside: inside.plus(grid.negated()) }
}

/** An upper limit is a lower limit seen in a mirror. */
function edgeOf(field: Field, side: Side, bound: Bound): Edge {
  const mirrored = side === 'max'
  const start = mirrored ? { ...bound, value: bound.value.negated() } : bound
  const at = (places: number): Edge => {
    const { inside, outside } = lowerEdge(start, gridOf(field), Decimal.step(places))
    return mirrored ? { inside: inside.negated(), outside: outside.negated() } : { inside, outside }
  }
  const scales = (['min', 'max'] as const).map((name) => boundOf(field, name)?.value.scale ?? 0)
  const places = Math.max(2, ...scales)
  const edge = at(places)
  // A narrow range needs one more decimal place to have a value between its limits.
  return allows(field, edge.inside) ? edge : at(places + 1)
}

function boundary(kind: string, title: string, input: string, accepted: boolean): Attempt {
  const why = accepted
    ? 'O próprio limite costuma ser recusado por engano.'
    : 'Um valor fora do limite não pode ser gravado.'
  return { kind, title, input, accepted, why }
}

function rangeAttempts(field: Field, side: Side): Attempt[] {
  const bound = boundOf(field, side)
  if (!bound) return []
  const { inside, outside } = edgeOf(field, side, bound)
  const { exact, near, equal, refused } = sides[side]
  const isLimit = inside.compare(bound.value) === 0
  const valid = isLimit ? exact[0] : near[gridOf(field) ? 0 : 1]
  const invalid = outside.compare(bound.value) === 0 ? equal : exact[1]
  return [
    boundary(side, valid, String(inside), true),
    boundary(refused, invalid, String(outside), false),
  ]
}

function textOf(count: number) {
  if (count === 0) return 'Texto vazio'
  return `Texto com ${count} ${count === 1 ? 'caractere' : 'caracteres'}`
}

function lengths(field: Field): Attempt[] {
  const { minLength: shortest, maxLength: longest } = field.limits
  const list: Attempt[] = []
  if (typeof shortest === 'number' && shortest > 0) {
    list.push(boundary('min-length', 'Menor texto aceito', textOf(shortest), true))
    list.push(boundary('below-length', 'Texto curto demais', textOf(shortest - 1), false))
  }
  if (typeof longest === 'number') {
    list.push(boundary('max-length', 'Maior texto aceito', textOf(longest), true))
    list.push(boundary('above-length', 'Texto longo demais', textOf(longest + 1), false))
  }
  return list
}

function limitAttempts(field: Field): Attempt[] {
  if (isNumeric(field)) return [...rangeAttempts(field, 'min'), ...rangeAttempts(field, 'max')]
  return field.type === 'string' ? lengths(field) : []
}

const wrongValue: ReadonlyMap<string, string> = new Map([
  ['integer', '"texto"'],
  ['number', '"texto"'],
  ['string', '123'],
  ['boolean', '"texto"'],
])

function absence({ required }: Field): Attempt {
  return {
    kind: 'absent',
    title: required ? 'Campo obrigatório ausente' : 'Campo opcional ausente',
    input: 'Campo ausente',
    accepted: !required,
    why: required
      ? 'Sem este campo, a operação ficaria com dados incompletos.'
      : 'O contrato permite enviar o pedido sem este campo.',
  }
}

function shapes(field: Field): Attempt[] {
  const type = field.type ?? ''
  const list = [absence(field)]
  const wrong = wrongValue.get(type)
  // Any value sent as text is a valid text, even `123` or `null`.
  if (wrong && !(isText(field) && type === 'string'))
    list.push({
      kind: 'type',
      title: 'Tipo diferente',
      input: isText(field) ? 'texto' : wrong,
      accepted: false,
      why: 'Um tipo trocado pode ser convertido em silêncio e gravar outro valor.',
    })
  if (type === 'integer')
    list.push({
      kind: 'fraction',
      title: 'Número quebrado',
      input: '1.5',
      accepted: false,
      why: 'O campo só aceita número inteiro. Um arredondamento mudaria o que a pessoa pediu.',
    })
  if (!field.nullable && type && !isText(field))
    list.push({
      kind: 'null',
      title: 'Valor nulo',
      input: 'null',
      accepted: false,
      why: 'O contrato não permite nulo neste campo.',
    })
  return list
}

function options(field: Field): Attempt[] {
  if (!field.enum?.length || field.enumSize !== field.enum.length) return []
  return [
    {
      kind: 'outside-list',
      title: field.fixed ? 'Valor diferente do fixo' : 'Valor fora da lista',
      input: field.fixed ? 'Um valor diferente do valor fixo' : 'Um valor que não está na lista',
      accepted: false,
      why: 'Um valor desconhecido pode deixar o registro em uma situação que não existe.',
    },
  ]
}

const formatSizes: ReadonlyMap<string, Decimal> = new Map([
  ['int32', new Decimal(2n ** 31n, 0)],
  ['int64', new Decimal(2n ** 63n, 0)],
])
const freeFormats = new Set(['float', 'double', 'password'])

/** Whether the format can refuse a value that the limits allow. */
function formatRestricts(field: Field, inputs: readonly string[]) {
  if (!field.format || freeFormats.has(field.format)) return false
  const size = formatSizes.get(field.format)
  if (!size || !isNumeric(field)) return true
  return inputs.some((input) => {
    const value = Decimal.of(input)
    return !value || value.compare(size.negated()) < 0 || value.compare(size) >= 0
  })
}

function contradicts(field: Field, inputs: readonly string[]) {
  const { minLength = 0, maxLength = Infinity } = field.limits
  if (field.type === 'string') return Number(minLength) > Number(maxLength)
  return inputs.some((input) => {
    const value = Decimal.of(input)
    return !value || !allows(field, value)
  })
}

/** What prevents a value at the limit from being called valid. */
function obstacles(field: Field): string[] {
  const inputs = limitAttempts(field).flatMap(({ accepted, input }) => (accepted ? [input] : []))
  if (!inputs.length) return []
  return [
    ...(contradicts(field, inputs) ? ['nenhum valor cabe entre os limites'] : []),
    ...(formatRestricts(field, inputs) ? ['o formato também restringe o valor'] : []),
    ...(field.pattern === undefined ? [] : ['o padrão também restringe o valor']),
  ]
}

/** Restrictions that leave part of the field without a calculated case. */
export function doubtsOf(field: Field): string[] {
  const other = (field.uncalculated ?? []).map((name) => `${name} não foi calculado`)
  // The list already says every valid value, so its limits need no other answer.
  return [...(isClosed(field) ? [] : obstacles(field)), ...other]
}

/** Every value to try in one field. A compound field is a question instead. */
export function attemptsOf(field: Field): Attempt[] {
  const open = !isClosed(field) && !doubtsOf(field).length
  const limits = limitAttempts(field).filter((attempt) => open || !attempt.accepted)
  const list = [...shapes(field), ...limits, ...options(field)]
  return field.partial ? list.filter((attempt) => !attempt.accepted) : list
}
