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

/** Contracts describe a concrete task and must reject empty or misspelled payloads. */
export function contractFile(path: string): SchemaObject {
  const schema = loadData(path)
  if (
    !isRecord(schema) ||
    '$async' in schema ||
    schema.type !== 'object' ||
    !isRecord(schema.properties) ||
    !Object.keys(schema.properties).length ||
    schema.additionalProperties !== false ||
    !Array.isArray(schema.required) ||
    !schema.required.length
  ) {
    throw new Error('Expected a closed object with required fields in ' + path)
  }
  return schema
}
