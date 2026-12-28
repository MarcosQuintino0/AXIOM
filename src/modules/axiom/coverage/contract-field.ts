/** Read the schema of one field. What cannot be calculated is named instead of ignored. */
import { safeLabel } from '../../../context/safety.js'
import { isRecord } from '../../../contracts/record.js'
import { digest } from '../../../core/shared/hash.js'
import { isSensitiveName, publishText } from '../../automation/api/hints/safe-value.js'
import { Decimal } from './contract-decimal.js'
import { type Field, type Location, typeNames } from './contract-values.js'

export type Json = Record<string, unknown>

/** Where a field is and whether the request needs it. */
export interface Place {
  name: string
  required: boolean
  location: Location
  /** Another part of the body may restrict it. */
  partial?: boolean
}

const wordSet = (text: string) => new Set(text.split(' '))

const notes = wordSet(
  '$comment title description default example examples deprecated externalDocs xml readOnly writeOnly nullable',
)
/** Keywords that explain a schema without restricting its values. */
export const isNote = (key: string) => notes.has(key) || key.startsWith('x-')

const numberLimits = ['minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf']
const sizeLimits = ['minLength', 'maxLength', 'minItems', 'maxItems']
const understood = new Set([
  ...numberLimits,
  ...sizeLimits,
  ...['type', 'format', 'pattern', 'enum', 'const'],
])

/** Keywords whose meaning depends on other schemas. */
const compound: ReadonlyMap<string, string> = new Map([
  ['items', 'é uma lista de itens'],
  ['properties', 'tem campos internos'],
  ['required', 'usa required dentro do próprio campo'],
  ...['$ref', 'oneOf', 'anyOf', 'allOf', 'not', 'if', 'then', 'else', 'content'].map(
    (key) => [key, `usa ${key}`] as const,
  ),
])

interface Limits {
  limits: Field['limits']
  /** Limits written in a way that has no meaning. */
  unread: string[]
}

function readNumbers(schema: Json, { limits, unread }: Limits) {
  for (const name of numberLimits) {
    const value = schema[name]
    if (value === undefined || typeof value === 'boolean') continue
    const exact = typeof value === 'string' ? undefined : Decimal.of(value)
    if (!exact || (name === 'multipleOf' && exact.units <= 0n)) unread.push(name)
    else limits[name] = typeof value === 'number' ? value : exact
  }
}

function readSizes(schema: Json, { limits, unread }: Limits) {
  for (const name of sizeLimits) {
    const value = schema[name]
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) limits[name] = value
    else if (value !== undefined) unread.push(name)
  }
}

/** OpenAPI 3.0 marks an exclusive limit with a boolean next to it. OpenAPI 3.1 gives the limit. */
function moveExclusive(schema: Json, { limits, unread }: Limits) {
  for (const [flag, name] of [
    ['exclusiveMinimum', 'minimum'],
    ['exclusiveMaximum', 'maximum'],
  ] as const) {
    if (schema[flag] !== true) continue
    const { [name]: limit, ...others } = limits
    if (limit === undefined) unread.push(flag)
    else limits = { ...others, [flag]: limit }
  }
  return { limits, unread }
}

function limitsOf(schema: Json): Limits {
  const found: Limits = { limits: {}, unread: [] }
  readNumbers(schema, found)
  readSizes(schema, found)
  return moveExclusive(schema, found)
}

function typeOf(schema: Json) {
  const declared: unknown[] = Array.isArray(schema.type) ? schema.type : [schema.type]
  const concrete = declared.filter((type) => type !== 'null')
  const [only] = concrete
  const known = concrete.length === 1 && typeof only === 'string' && typeNames.has(only)
  const marked = schema.nullable === true || schema['x-nullable'] === true
  return { type: known ? only : null, nullable: marked || concrete.length < declared.length }
}

function isShown(value: unknown, name: string) {
  if (typeof value === 'string') return publishText(name, value, 80).omitted === null
  if (typeof value === 'number') return Number.isFinite(value)
  return value === null || typeof value === 'boolean' || value instanceof Decimal
}

/** Options that can be shown. The declared amount tells when some of them were withheld. */
function optionsOf(schema: Json, name: string): Partial<Field> {
  const fixed = Object.hasOwn(schema, 'const')
  const list: unknown[] = Array.isArray(schema.enum) ? schema.enum : []
  const declared = fixed ? [schema.const] : list
  if (!declared.length) return {}
  const shown = isSensitiveName(name) ? [] : declared.filter((value) => isShown(value, name))
  return { enum: shown, enumSize: declared.length, ...(fixed && { fixed }) }
}

function patternOf({ pattern }: Json, name: string): Partial<Field> {
  if (typeof pattern !== 'string') return {}
  const code = digest(pattern).slice(0, 10)
  return { pattern: publishText(name, pattern, 200).value ?? `não mostrado (código: ${code})` }
}

/** Declared restrictions that no case will cover. */
function uncalculatedOf(schema: Json, unread: readonly string[]) {
  const unknown = Object.keys(schema).filter(
    (key) => !isNote(key) && !understood.has(key) && !compound.has(key),
  )
  const isBroken: Record<string, boolean> = {
    enum:
      Object.hasOwn(schema, 'enum') &&
      (Object.hasOwn(schema, 'const') || !Array.isArray(schema.enum) || !schema.enum.length),
    pattern: schema.pattern !== undefined && typeof schema.pattern !== 'string',
    format: schema.format !== undefined && typeof schema.format !== 'string',
    minItems: schema.minItems !== undefined,
    maxItems: schema.maxItems !== undefined,
  }
  const broken = Object.keys(isBroken).filter((key) => isBroken[key])
  return [...new Set([...unread, ...unknown.map((key) => safeLabel(key, 40)), ...broken])]
}

/** Name for people. A name that was cut or hidden keeps a code, so that two fields never become one. */
function labelOf(name: string) {
  const label = safeLabel(name)
  return label === name ? name : `${label.slice(0, 60)} (código: ${digest(name).slice(0, 10)})`
}

/** A field that only opens a question, with its reason. */
export function unclearField({ name, required, location }: Place, reason: string): Field {
  return { field: labelOf(name), required, location, review: true, limits: {}, reasons: [reason] }
}

/** Read one field with only what its schema declares. */
export function fieldOf(place: Place, schema: unknown): Field {
  if (!isRecord(schema)) return unclearField(place, 'a descrição não pôde ser lida')
  const { name, required, location, partial } = place
  const { limits, unread } = limitsOf(schema)
  const { type, nullable } = typeOf(schema)
  const uncalculated = uncalculatedOf(schema, unread)
  const format = safeLabel(schema.format, 40)
  const reasons = Object.keys(schema).flatMap((key) => compound.get(key) ?? [])
  if (!type) reasons.push('não tem um tipo único conhecido')
  return {
    ...{ field: labelOf(name), required, location, type, nullable, limits, reasons },
    review: reasons.length > 0,
    ...(partial && { partial }),
    ...(format && { format }),
    ...patternOf(schema, name),
    ...optionsOf(schema, name),
    ...(uncalculated.length && { uncalculated }),
    ...(schema.readOnly === true && { readOnly: true }),
  }
}
