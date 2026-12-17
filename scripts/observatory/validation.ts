import { readFileSync } from 'node:fs'

import { Ajv, type SchemaObject } from 'ajv'

import { isRecord } from '../../src/contracts/record.js'

const validator = new Ajv({ strict: true, ownProperties: true })

export const textValue = { type: 'string', pattern: '\\S', maxLength: 1000 } as const
export const count = { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER } as const

/** Require a fully specified object and reject misspelled fields. */
export function closed(properties: Record<string, unknown>, optional: string[] = []) {
  return {
    type: 'object',
    additionalProperties: false,
    properties,
    required: Object.keys(properties).filter((key) => !optional.includes(key)),
  }
}

/** Decode a reviewed local file and retain its path in errors. */
export function loadData(path: string): unknown {
  try {
    const value: unknown = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
    return value
  } catch (cause) {
    throw new Error('Cannot read JSON in ' + path, { cause })
  }
}

/** Validate data without coercion, default insertion or removal of unknown keys. */
export function checked<T>(value: unknown, schema: SchemaObject, label: string): T {
  const validate = validator.compile<T>(schema)
  if (!validate(value)) throw new Error(label + ' ' + validator.errorsText(validate.errors))
  return value
}

function closedContract(schema: unknown): schema is Record<string, unknown> & {
  properties: Record<string, unknown>
  required: unknown[]
} {
  return (
    isRecord(schema) &&
    !('$async' in schema) &&
    schema.type === 'object' &&
    isRecord(schema.properties) &&
    Object.keys(schema.properties).length > 0 &&
    schema.additionalProperties === false &&
    Array.isArray(schema.required) &&
    schema.required.length > 0
  )
}

const unionKeys = new Set(['$schema', 'title', 'description', 'oneOf'])
const alternativeKeys = new Set([
  'title',
  'description',
  'type',
  'properties',
  'required',
  'additionalProperties',
  'if',
  'then',
  'else',
])

function closedAlternative(schema: unknown) {
  if (!closedContract(schema) || !Object.keys(schema).every((key) => alternativeKeys.has(key)))
    return false
  // Conditional constraints can narrow the shape, never replace its closed outer record.
  const conditions = ['if', 'then', 'else'].filter((key) => Object.hasOwn(schema, key))
  if (
    conditions.length &&
    (conditions.length !== 3 || !conditions.every((key) => isRecord(schema[key])))
  )
    return false
  const { properties, required } = schema
  return (
    new Set(required).size === required.length &&
    required.every((key) => typeof key === 'string' && Object.hasOwn(properties, key))
  )
}

function closedUnion(schema: Record<string, unknown>) {
  return (
    Object.keys(schema).every((key) => unionKeys.has(key)) &&
    Array.isArray(schema.oneOf) &&
    schema.oneOf.length >= 2 &&
    schema.oneOf.every(closedAlternative)
  )
}

/** A skill contract accepts a closed object or a union of explicit closed object shapes. */
export function contractFile(path: string): SchemaObject {
  const schema = loadData(path)
  if (!isRecord(schema) || !('oneOf' in schema ? closedUnion(schema) : closedContract(schema)))
    throw new Error(
      'Expected a closed object or closed alternatives with required fields in ' + path,
    )
  return schema
}
