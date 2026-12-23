import { safeLabel } from '../../../context/safety.js'
import { isRecord } from '../../../contracts/record.js'
import type { InventorySource } from '../../product-map/inventory/types.js'
import { strictJson } from '../json.js'
import { isSensitiveName, publishText } from './hints/safe-value.js'
import { documentReader } from './references.js'

type Reader = ReturnType<typeof documentReader>
type Contract = { paths: Record<string, unknown>; read: Reader }

const boundaries = [
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'minLength',
  'maxLength',
  'multipleOf',
  'minItems',
  'maxItems',
]

const maxEnumValues = 20

function limitsOf(value: Record<string, unknown>) {
  const limits = new Map(
    boundaries.flatMap((name) => {
      const bound = value[name]
      return typeof bound === 'number' && Number.isFinite(bound) ? [[name, bound] as const] : []
    }),
  )
  let unclear = false
  // OpenAPI 3.0 flags exclusiveness with a boolean next to the bound; 3.1 gives the bound itself.
  for (const [flag, bound] of [
    ['exclusiveMinimum', 'minimum'],
    ['exclusiveMaximum', 'maximum'],
  ] as const) {
    if (value[flag] !== true) continue
    const limit = limits.get(bound)
    if (limit === undefined) unclear = true
    else {
      limits.delete(bound)
      limits.set(flag, limit)
    }
  }
  return { limits: Object.fromEntries(limits), unclear }
}

function typeOf(value: Record<string, unknown>) {
  const declared: unknown[] = Array.isArray(value.type) ? value.type : [value.type]
  const concrete = declared.filter((type) => type !== 'null')
  return {
    type: concrete.length === 1 ? safeLabel(concrete[0], 40) || null : null,
    nullable: value.nullable === true || concrete.length < declared.length,
    unclear: concrete.length > 1,
  }
}

function patternOf(value: Record<string, unknown>, name: string) {
  if (typeof value.pattern !== 'string') return {}
  const published = publishText(name, value.pattern, 200)
  return published.omitted ? { patternOmitted: published.omitted } : { pattern: published.value }
}

function enumEntry(name: string, entry: unknown) {
  if (entry === null || typeof entry === 'boolean') return { value: entry, omitted: null }
  if (typeof entry === 'number' && Number.isFinite(entry)) return { value: entry, omitted: null }
  return typeof entry === 'string'
    ? publishText(name, entry, 80)
    : { value: null, omitted: 'non-literal' as const }
}

function enumOf(value: Record<string, unknown>, name: string) {
  const declared: unknown[] | undefined = Array.isArray(value.enum) ? value.enum : undefined
  if (!declared) return {}
  if (isSensitiveName(name)) return { enumOmitted: 'sensitive-field' as const }
  const entries = declared.slice(0, maxEnumValues).map((entry) => enumEntry(name, entry))
  const withheld = entries.find((entry) => entry.omitted)
  return {
    enum: entries.filter((entry) => !entry.omitted).map((entry) => entry.value),
    ...(declared.length > maxEnumValues && { enumTruncated: true }),
    ...(withheld && { enumOmitted: withheld.omitted }),
  }
}

function shape(value: unknown, name: string, body = false) {
  if (!isRecord(value)) return { review: true, enumSize: null, limits: {} }
  const { limits, unclear } = limitsOf(value)
  const declared = typeOf(value)
  const composite = [
    '$ref',
    'oneOf',
    'anyOf',
    'allOf',
    'not',
    'items',
    ...(body ? [] : ['properties']),
  ].some((key) => Object.hasOwn(value, key))
  return {
    type: declared.type,
    format: safeLabel(value.format, 40) || null,
    enumSize: Array.isArray(value.enum) ? value.enum.length : null,
    limits,
    nullable: declared.nullable,
    ...patternOf(value, name),
    ...enumOf(value, name),
    review: composite || unclear || declared.unclear,
  }
}

function fields(value: unknown, read: Reader) {
  if (!isRecord(value) || !isRecord(value.properties)) return []
  const required = new Set(Array.isArray(value.required) ? value.required : [])
  return Object.entries(value.properties)
    .slice(0, 60)
    .map(([name, definition]) => ({
      field: safeLabel(name),
      required: required.has(name),
      ...shape(read(definition), name),
    }))
}

function payload(source: unknown, read: Reader) {
  if (source === undefined) return null
  const body = read(source)
  if (!isRecord(body)) return { required: null, review: true, fields: [] }
  const json = isRecord(body.content) ? body.content['application/json'] : undefined
  const schema = read(isRecord(json) ? json.schema : undefined)
  const truncated =
    isRecord(schema) && isRecord(schema.properties) && Object.keys(schema.properties).length > 60
  return {
    required: body.required === true,
    ...shape(schema, 'body', true),
    fields: fields(schema, read),
    fieldsTruncated: truncated,
  }
}

function parameters(source: unknown, read: Reader) {
  if (!Array.isArray(source)) return []
  return source.slice(0, 40).map((item: unknown) => {
    const entry = read(item)
    if (!isRecord(entry) || entry.$ref) return { review: true }
    const schema = read(entry.schema ?? entry)
    return {
      name: safeLabel(entry.name),
      location: safeLabel(entry.in, 40),
      required: entry.required === true,
      ...shape(schema, typeof entry.name === 'string' ? entry.name : ''),
      fields: fields(schema, read),
    }
  })
}

function responses(value: unknown) {
  if (!isRecord(value)) return []
  return Object.keys(value)
    .filter((key) => /^(?:[1-5](?:\d\d|XX)|default)$/u.test(key))
    .sort()
}

function operationHints({ paths, read }: Contract, path: string, method: string) {
  const endpoint = read(paths[path])
  if (!isRecord(endpoint)) return null
  const operation = endpoint[method.toLowerCase()]
  if (!isRecord(operation)) return null
  return {
    parametersTruncated: [endpoint.parameters, operation.parameters].some(
      (list) => Array.isArray(list) && list.length > 40,
    ),
    pathParameters: parameters(endpoint.parameters, read),
    operationParameters: parameters(operation.parameters, read),
    body: payload(operation.requestBody, read),
    responseCodes: responses(operation.responses),
  }
}

/** Extract bounded JSON constraints. Examples, defaults and live responses never become expected values. */
export function inspectContracts(sources: readonly InventorySource[]) {
  const paths = new Map<string, Contract>()
  for (const source of sources) {
    if (source.kind !== 'openapi') continue
    let doc: unknown
    try {
      doc = strictJson(source.content.replace(/^\uFEFF/u, ''))
    } catch (error) {
      if (error instanceof SyntaxError && error.message.includes('Repeated'))
        throw new Error('Ambiguous OpenAPI JSON in ' + source.id, { cause: error })
      continue
    }
    if (isRecord(doc) && isRecord(doc.paths))
      paths.set(source.id, { paths: doc.paths, read: documentReader(doc) })
  }
  return (sourceId: string, path: string, method: string) => {
    const table = paths.get(sourceId)
    return table ? operationHints(table, path, method) : null
  }
}
