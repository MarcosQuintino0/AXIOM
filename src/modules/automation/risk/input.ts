import { requireThat as check } from '../../../core/shared/assertions.js'
import { fields, list, oneOf, text } from '../input-fields.js'
import { type Family, FAMILY_IDS, RISKS, TRAIT_IDS } from './families.js'

const OPERATION_FIELDS = [
  'kind',
  'method',
  'dependsOn',
  'effects',
  'exceptions',
  'uncertainties',
  'covered',
  'notApplicable',
  'sources',
]

function items<T>(value: unknown, where: string, parse: (item: unknown, at: string) => T): T[] {
  const supplied = value === undefined ? [] : value
  return list(supplied, where, 200).map((item, index) => parse(item, where + '[' + index + ']'))
}

function unique<T>(values: T[], where: string, key: (value: T) => string) {
  const keys = values.map(key)
  const repeated = keys.find((item, index) => keys.indexOf(item) !== index)
  check(repeated === undefined, where + ' repeats ' + repeated)
  return values
}

const line = (value: unknown, where: string) => text(value, where, 300)

function lines(value: unknown, where: string) {
  return unique(items(value, where, line), where, (item) => item)
}

function rule(value: unknown, where: string) {
  const data = fields(value, where, ['code', 'revision'])
  return { code: line(data.code, where), revision: line(data.revision, where) }
}

function effect(value: unknown, where: string) {
  const data = fields(value, where, ['id', 'required'], ['proof', 'family'])
  check(typeof data.required === 'boolean', where + '.required must be a boolean')
  return {
    id: line(data.id, where),
    required: data.required,
    family: oneOf(data.family ?? 'persistence', where + '.family', FAMILY_IDS),
    ...(data.proof !== undefined && { proof: line(data.proof, where) }),
  }
}

function coverage(value: unknown, where: string) {
  const data = fields(value, where, ['family', 'cases'])
  const cases = lines(data.cases, where + '.cases')
  check(cases.length, where + '.cases must name at least one case')
  return { family: oneOf(data.family, where + '.family', FAMILY_IDS), cases }
}

function exemption(value: unknown, where: string) {
  const data = fields(value, where, ['family', 'reason'])
  return {
    family: oneOf(data.family, where + '.family', FAMILY_IDS),
    reason: line(data.reason, where),
  }
}

function source(value: unknown, where: string) {
  const data = fields(value, where, ['revision'], ['path', 'reference'])
  check(
    (data.path === undefined) !== (data.reference === undefined),
    where + ' requires exactly one of path or reference',
  )
  return {
    ...(data.path !== undefined && { path: line(data.path, where) }),
    ...(data.reference !== undefined && { reference: line(data.reference, where) }),
    revision: line(data.revision, where),
  }
}

function declarations(data: Record<string, unknown>, where: string) {
  const byFamily = (item: { family: Family }) => item.family
  const covered = unique(items(data.covered, where + '.covered', coverage), where, byFamily)
  const exempt = items(data.notApplicable, where + '.notApplicable', exemption)
  unique([...covered, ...exempt], where + ' covered/notApplicable', byFamily)
  return { covered, notApplicable: exempt }
}

function operation(value: unknown, where: string) {
  const data = fields(value, where, ['id', 'risk', 'traits', 'rules'], OPERATION_FIELDS)
  check(data.kind !== undefined || data.method !== undefined, where + ' requires kind or method')
  const trait = (item: unknown, at: string) => oneOf(item, at, TRAIT_IDS)
  return {
    id: line(data.id, where + '.id'),
    ...(data.kind !== undefined && { kind: line(data.kind, where) }),
    ...(data.method !== undefined && { method: line(data.method, where) }),
    risk: oneOf(data.risk, where + '.risk', RISKS),
    traits: unique(items(data.traits, where + '.traits', trait), where, (item) => item),
    rules: unique(items(data.rules, where + '.rules', rule), where, (item) => item.code),
    dependsOn: lines(data.dependsOn, where + '.dependsOn'),
    effects: unique(items(data.effects, where + '.effects', effect), where, (item) => item.id),
    exceptions: lines(data.exceptions, where + '.exceptions'),
    uncertainties: lines(data.uncertainties, where + '.uncertainties'),
    sources: items(data.sources, where + '.sources', source),
    ...declarations(data, where),
  }
}

export type Operation = ReturnType<typeof operation>

/** Validate the operations file and throw on the first field that breaks the format. */
export function parseOperations(value: unknown) {
  const data = fields(value, 'operations file', ['schema', 'operations'])
  check(data.schema === 1, 'operations file schema must be 1')
  const operations = items(data.operations, 'operations', operation)
  check(operations.length, 'operations must not be empty')
  return unique(operations, 'operations', (item) => item.id)
}
