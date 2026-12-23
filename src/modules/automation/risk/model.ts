import { isRecord, requireThat as check } from '../../../core/shared/assertions.js'
import { fields, list, text } from '../input-fields.js'

export type Scalar = string | number | boolean | null

export interface Parameter {
  name: string
  values: Scalar[]
}

/** A value of one parameter, both as positions in the model. */
export type Choice = readonly [parameter: number, value: number]

export interface Model {
  parameters: Parameter[]
  /** A complete case is forbidden when it matches every choice of any entry. */
  forbidden: Choice[][]
  critical: { row: number[]; reason: string }[]
  maxCases?: number
}

const key = (value: unknown) => JSON.stringify(value)

function scalar(value: unknown, where: string): Scalar {
  const valid =
    value === null ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value)) ||
    (typeof value === 'string' && value.length <= 200)
  check(valid, where + ' must be a scalar: text up to 200 characters, finite number, boolean, null')
  return value
}

function parameter(value: unknown, index: number): Parameter {
  const where = 'parameters[' + index + ']'
  const data = fields(value, where, ['name', 'values'])
  const values = list(data.values, where + '.values', 20).map((item) => scalar(item, where))
  check(values.length, where + '.values must not be empty')
  check(new Set(values.map(key)).size === values.length, where + '.values repeats a value')
  return { name: text(data.name, where + '.name', 100), values }
}

function choice(parameters: Parameter[], name: string, value: unknown, where: string): Choice {
  const index = parameters.findIndex((item) => item.name === name)
  check(index >= 0, where + ' names an unknown parameter: ' + name)
  const position = parameters[index]?.values.findIndex((item) => key(item) === key(value)) ?? -1
  check(position >= 0, where + ' names an unknown value of ' + name + ': ' + key(value))
  return [index, position]
}

function forbidden(parameters: Parameter[], value: unknown, index: number): Choice[] {
  const where = 'constraints[' + index + ']'
  const data = fields(value, where, ['if', 'not', 'reason'])
  text(data.reason, where + '.reason', 300)
  const sides = [data.if, data.not].map((side) => {
    check(isRecord(side) && Object.keys(side).length, where + ' requires non-empty if and not')
    return Object.entries(side)
  })
  const choices = sides.flat().map(([name, item]) => choice(parameters, name, item, where))
  check(
    new Set(choices.map(([position]) => position)).size === choices.length,
    where + ' uses the same parameter in if and not',
  )
  return choices
}

/** Whether a complete or partial row already matches a forbidden combination. */
export function violates(row: readonly number[], rules: Choice[][]) {
  return rules.some((rule) => rule.every(([index, value]) => row[index] === value))
}

function criticalCase(model: Omit<Model, 'critical'>, value: unknown, index: number) {
  const where = 'critical[' + index + ']'
  const data = fields(value, where, ['values', 'reason'])
  const names = model.parameters.map((item) => item.name)
  const values = fields(data.values, where + '.values', names)
  const row = names.map((name) => choice(model.parameters, name, values[name], where)[1])
  check(!violates(row, model.forbidden), where + ' violates a constraint')
  return { row, reason: text(data.reason, where + '.reason', 300) }
}

function caseLimit(value: unknown) {
  if (value === undefined) return {}
  check(
    Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 10000,
    'maxCases must be an integer from 1 to 10000',
  )
  return { maxCases: Number(value) }
}

/** Validate the pairwise model, refusing a critical combination that a constraint forbids. */
export function parseModel(value: unknown): Model {
  const data = fields(
    value,
    'model',
    ['schema', 'parameters'],
    ['constraints', 'critical', 'maxCases'],
  )
  check(data.schema === 1, 'model schema must be 1')
  const parameters = list(data.parameters, 'parameters', 12).map(parameter)
  check(parameters.length >= 2, 'parameters must declare at least 2 entries')
  check(
    new Set(parameters.map((item) => item.name)).size === parameters.length,
    'parameters repeat a name',
  )
  const rules = list(data.constraints ?? [], 'constraints', 100).map((item, index) =>
    forbidden(parameters, item, index),
  )
  const base = { parameters, forbidden: rules, ...caseLimit(data.maxCases) }
  const critical = list(data.critical ?? [], 'critical', 100).map((item, index) =>
    criticalCase(base, item, index),
  )
  check(
    base.maxCases === undefined || critical.length <= base.maxCases,
    'maxCases is smaller than the number of critical combinations',
  )
  return { ...base, critical }
}
