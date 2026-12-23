import { requireThat as check } from '../../../../core/shared/assertions.js'
import { fields, list, text } from '../../input-fields.js'
import { type Constraints, NUMERIC_BOUNDS, type Scalar, SIZE_BOUNDS } from './types.js'

const NAMES = [...NUMERIC_BOUNDS, ...SIZE_BOUNDS, 'multipleOf', 'enum', 'pattern', 'format']

function finite(value: unknown, where: string) {
  check(typeof value === 'number' && Number.isFinite(value), where + ' must be a finite number')
  return value
}

function numeric(data: Record<string, unknown>, where: string) {
  const result: Constraints = {}
  for (const name of ['minimum', 'maximum'] as const) {
    if (data[name] !== undefined) result[name] = finite(data[name], where + '.' + name)
  }
  for (const [name, base] of [
    ['exclusiveMinimum', 'minimum'],
    ['exclusiveMaximum', 'maximum'],
  ] as const) {
    const value = data[name]
    if (value === undefined || value === false) continue
    if (value !== true) result[name] = finite(value, where + '.' + name)
    else {
      // OpenAPI 3.0 style: the flag turns the inclusive limit into an exclusive one.
      const limit = result[base]
      check(limit !== undefined, where + '.' + name + ' true requires ' + base)
      result[name] = limit
      delete result[base]
    }
  }
  return result
}

function sizes(data: Record<string, unknown>, where: string) {
  const result: Constraints = {}
  for (const name of SIZE_BOUNDS) {
    const value = data[name]
    if (value === undefined) continue
    check(
      Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 1e9,
      where + '.' + name + ' must be an integer from 0 to 1000000000',
    )
    result[name] = Number(value)
  }
  return result
}

function enumValue(value: unknown, where: string): Scalar {
  const valid =
    value === null ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value)) ||
    (typeof value === 'string' && value.length <= 500)
  check(valid, where + ' must contain only scalars with up to 500 characters')
  return value
}

function domain(data: Record<string, unknown>, where: string) {
  const result: Constraints = {}
  if (data.enum !== undefined) {
    const values = list(data.enum, where + '.enum', 100).map((item) =>
      enumValue(item, where + '.enum'),
    )
    check(values.length, where + '.enum must not be empty')
    result.enum = [...new Map(values.map((item) => [JSON.stringify(item), item])).values()]
  }
  if (data.pattern !== undefined) result.pattern = text(data.pattern, where + '.pattern', 500)
  if (data.format !== undefined) result.format = text(data.format, where + '.format', 40)
  return result
}

/** Validate the constraints of one field and normalise boolean exclusive limits. */
export function constraintsOf(value: unknown, where: string): Constraints {
  const data = fields(value, where, [], NAMES)
  const result = { ...numeric(data, where), ...sizes(data, where), ...domain(data, where) }
  if (data.multipleOf !== undefined) {
    const step = finite(data.multipleOf, where + '.multipleOf')
    check(step > 0, where + '.multipleOf must be greater than zero')
    result.multipleOf = step
  }
  return result
}
