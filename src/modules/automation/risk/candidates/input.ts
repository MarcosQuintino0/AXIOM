import { requireThat as check } from '../../../../core/shared/assertions.js'
import { fields, list, oneOf, text } from '../../input-fields.js'
import { parseModel } from '../model.js'
import { constraintsOf } from './constraints.js'
import {
  type Claim,
  FIELD_TYPES,
  type FieldPlan,
  LOCATIONS,
  type OperationPlan,
  type Persistence,
  type Source,
  type Tri,
} from './types.js'

const OPERATION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/u
const ENDPOINT = /^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) \/\S*$/u
const ORIGINS = ['contract', 'code', 'declared'] as const

type OptionalText = 'pointer' | 'revision' | 'authority' | 'proof'

function optionalText(
  data: Record<string, unknown>,
  names: readonly OptionalText[],
  where: string,
) {
  const result: Partial<Record<OptionalText, string>> = {}
  for (const name of names) {
    if (data[name] !== undefined) result[name] = text(data[name], where + '.' + name, 500)
  }
  return result
}

function source(value: unknown, where: string): Source {
  const data = fields(
    value,
    where,
    ['origin', 'source'],
    ['line', 'pointer', 'revision', 'authority'],
  )
  const line = data.line
  check(
    line === undefined || (Number.isSafeInteger(line) && Number(line) >= 1),
    where + '.line must be a positive integer',
  )
  return {
    origin: oneOf(data.origin, where + '.origin', ORIGINS),
    source: text(data.source, where + '.source', 500),
    ...(line !== undefined && { line: Number(line) }),
    ...optionalText(data, ['pointer', 'revision', 'authority'], where),
  }
}

function sources(value: unknown, where: string) {
  return list(value, where, 20).map((item, index) => source(item, where + '[' + index + ']'))
}

function tri(value: unknown, where: string): Tri {
  check(
    typeof value === 'boolean' || value === 'unknown',
    where + ' must be true, false or unknown',
  )
  return value
}

function notes(value: unknown, where: string, max = 100) {
  return list(value ?? [], where, max).map((item) => text(item, where, 500))
}

function claim(value: unknown, where: string): Claim {
  const data = fields(
    value,
    where,
    ['location', 'name', 'type', 'required', 'nullable', 'sources'],
    ['constraints', 'pending'],
  )
  const declared = sources(data.sources, where + '.sources')
  check(declared.length, where + '.sources must not be empty')
  return {
    location: oneOf(data.location, where + '.location', LOCATIONS),
    name: text(data.name, where + '.name', 200),
    type: oneOf(data.type, where + '.type', FIELD_TYPES),
    required: tri(data.required, where + '.required'),
    nullable: tri(data.nullable, where + '.nullable'),
    constraints: constraintsOf(data.constraints ?? {}, where + '.constraints'),
    sources: declared,
    pending: notes(data.pending, where + '.pending'),
  }
}

function persistence(value: unknown, where: string): Persistence {
  const data = fields(value, where, ['persists'], ['proof', 'sources'])
  return {
    persists: tri(data.persists, where + '.persists'),
    ...optionalText(data, ['proof'], where),
    sources: sources(data.sources ?? [], where + '.sources'),
  }
}

function combinations(value: unknown, where: string) {
  const data = fields(value, where, ['parameters'], ['constraints', 'critical', 'maxCases'])
  return parseModel({ ...data, schema: 1 })
}

function operation(value: unknown, where: string): OperationPlan {
  const data = fields(
    value,
    where,
    ['id', 'fields'],
    ['endpoint', 'persistence', 'combinations', 'pending'],
  )
  const id = text(data.id, where + '.id', 100)
  check(OPERATION_ID.test(id), where + '.id must use letters, digits, - or _')
  const endpoint =
    data.endpoint === undefined ? undefined : text(data.endpoint, where + '.endpoint', 500)
  check(endpoint === undefined || ENDPOINT.test(endpoint), where + '.endpoint must be METHOD /path')
  return {
    id,
    ...(endpoint !== undefined && { endpoint }),
    ...(data.persistence !== undefined && {
      persistence: persistence(data.persistence, where + '.persistence'),
    }),
    fields: list(data.fields, where + '.fields', 300).map((item, index) =>
      claim(item, where + '.fields[' + index + ']'),
    ),
    pending: notes(data.pending, where + '.pending', 500),
    ...(data.combinations !== undefined && {
      combinations: combinations(data.combinations, where + '.combinations'),
    }),
  }
}

function caseLimit(value: unknown) {
  if (value === undefined) return {}
  check(
    Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 20000,
    'maxCases must be an integer from 1 to 20000',
  )
  return { maxCases: Number(value) }
}

/** Validate a field plan and throw on the first field that breaks the format. */
export function parseFieldPlan(value: unknown): FieldPlan {
  const data = fields(value, 'field plan', ['schema', 'operations'], ['maxCases', 'pending'])
  check(data.schema === 1, 'field plan schema must be 1')
  const operations = list(data.operations, 'operations', 500).map((item, index) =>
    operation(item, 'operations[' + index + ']'),
  )
  check(operations.length, 'operations must not be empty')
  check(
    new Set(operations.map((item) => item.id)).size === operations.length,
    'operations repeat an id',
  )
  return {
    schema: 1,
    ...caseLimit(data.maxCases),
    operations,
    pending: notes(data.pending, 'pending', 2000),
  }
}
