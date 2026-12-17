import { safeLabel } from '../../../context/safety.js'
import { isRecord } from '../../../contracts/record.js'
import type { InventorySource } from '../../product-map/inventory/types.js'
import { strictJson } from '../json.js'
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

function shape(value: unknown) {
  if (!isRecord(value)) return { review: true }
  const limits = Object.fromEntries(
    boundaries.flatMap((name) => {
      const bound = value[name]
      return typeof bound === 'number' && Number.isFinite(bound) ? [[name, bound]] : []
    }),
  )
  return {
    type: safeLabel(value.type, 40) || null,
    format: safeLabel(value.format, 40) || null,
    enumSize: Array.isArray(value.enum) ? value.enum.length : null,
    limits,
    review: ['$ref', 'oneOf', 'anyOf', 'allOf', 'not', 'items', 'properties'].some((key) =>
      Object.hasOwn(value, key),
    ),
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
      ...shape(read(definition)),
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
    ...shape(schema),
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
      ...shape(schema),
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
