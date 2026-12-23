import { isRecord } from '../../../contracts/record.js'
import { compareText, type Location, nameLabel, report, unionNames } from './contract-changes.js'
import { equivalent, expand, type Side } from './contract-equal.js'
import { compareSchema, type Context, unresolved } from './contract-schema.js'

/** One operation as declared in a document. */
export interface Operation {
  method: string
  path: string
  endpoint: Record<string, unknown>
  operation: Record<string, unknown>
}

type Parameter = { label: string; required: boolean; value: Record<string, unknown> }
type Parameters = { known: Map<string, Parameter>; opaque: unknown[] }

const locations = new Set(['path', 'query', 'header', 'cookie'])
const comparedElsewhere = new Set(['name', 'in', 'required', 'schema'])

/** Template positions identify path parameters, so renaming one keeps its identity. */
function parameterKey(path: string, location: string, name: string): string {
  if (location === 'header') return location + '.' + name.toLowerCase()
  if (location !== 'path') return location + '.' + name
  const templates: string[] = path.match(/\{[^/{}]*\}/gu) ?? []
  const position = templates.indexOf('{' + name + '}')
  return position < 0 ? location + '.' + name : `path#${position}`
}

function collect(side: Side, { endpoint, operation, path }: Operation): Parameters {
  const result: Parameters = { known: new Map(), opaque: [] }
  for (const list of [endpoint.parameters, operation.parameters]) {
    if (list === undefined) continue
    if (!Array.isArray(list) || list.length > 100) {
      result.opaque.push(list)
      continue
    }
    for (const item of list) {
      const value = expand(side, item)
      if (!isRecord(value) || typeof value.name !== 'string' || !locations.has(String(value.in))) {
        result.opaque.push(item)
        continue
      }
      const location = String(value.in)
      result.known.set(parameterKey(path, location, value.name), {
        label: location + '.' + nameLabel(value.name),
        required: location === 'path' || value.required === true,
        value,
      })
    }
  }
  return result
}

function compareOne(context: Context, first: Parameter, second: Parameter, at: Location): void {
  if (first.required !== second.required) {
    const kind = second.required ? 'field-required' : 'field-optional'
    const risk = second.required ? 'breaking' : 'compatible'
    const detail = second.required
      ? 'Parâmetro passou a ser obrigatório.'
      : 'Parâmetro passou a ser opcional.'
    report(context.emit, at, { kind, risk, detail })
  }
  compareSchema(context, { first: first.value.schema, second: second.value.schema }, at)
  const rest = (parameter: Parameter) =>
    Object.fromEntries(
      Object.entries(parameter.value).filter(([key]) => !comparedElsewhere.has(key)),
    )
  if (!equivalent(context, { first: rest(first), second: rest(second) })) {
    const detail = 'A forma de envio do parâmetro mudou.'
    report(context.emit, at, { kind: 'body-changed', risk: 'ambiguous', detail })
  }
}

function reportMissing(
  context: Context,
  first: Parameter | undefined,
  second: Parameter | undefined,
  at: Location,
): void {
  if (second) {
    const risk = second.required ? 'breaking' : 'compatible'
    const detail = second.required ? 'Parâmetro obrigatório adicionado.' : 'Parâmetro adicionado.'
    report(context.emit, { ...at, field: second.label }, { kind: 'parameter-added', risk, detail })
  } else if (first) {
    const detail = 'Parâmetro removido.'
    report(context.emit, at, { kind: 'parameter-removed', risk: 'ambiguous', detail })
  }
}

/** Compare path-level and operation-level parameters, the latter overriding the former. */
export function compareParameters(
  context: Context,
  before: Operation,
  after: Operation,
  at: Location,
): void {
  const previous = collect(context.left, before)
  const next = collect(context.right, after)
  for (const key of unionNames(previous.known.keys(), next.known.keys())) {
    const first = previous.known.get(key)
    const second = next.known.get(key)
    const field = (second ?? first)?.label ?? ''
    const location: Location = { ...at, place: 'parameter', field }
    if (first && second) compareOne(context, first, second, location)
    else reportMissing(context, first, second, location)
  }
  const unordered = (side: Side, list: unknown[]) =>
    list
      .map((item) => ({ item, key: JSON.stringify(expand(side, item)) ?? '' }))
      .sort((left, right) => compareText(left.key, right.key))
      .map((entry) => entry.item)
  const same = equivalent(context, {
    first: unordered(context.left, previous.opaque),
    second: unordered(context.right, next.opaque),
  })
  if (!same) unresolved(context, { ...at, place: 'parameter' })
}
