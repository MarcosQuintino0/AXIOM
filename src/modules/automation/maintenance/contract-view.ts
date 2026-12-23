import { isRecord } from '../../../contracts/record.js'
import { equivalent, expand, type Side } from './contract-equal.js'

/** A schema whose compared keywords have the expected shapes. */
export type Schema = Record<string, unknown>

const maxProperties = 200
const maxMergeDepth = 8
const unsupported = ['$ref', '$target', 'oneOf', 'anyOf', 'not']
const mergeableKeys = new Set([
  'type',
  'properties',
  'required',
  'description',
  'summary',
  'title',
  'example',
  'examples',
])

const isText = (value: unknown) => typeof value === 'string'
const isTextList = (value: unknown) => Array.isArray(value) && value.every(isText)
const isFiniteNumber = (value: unknown) => typeof value === 'number' && Number.isFinite(value)
const isFlagOrNumber = (value: unknown) => typeof value === 'boolean' || isFiniteNumber(value)

const keywordShapes: Record<string, (value: unknown) => boolean> = {
  type: (value) => isText(value) || isTextList(value),
  nullable: (value) => typeof value === 'boolean',
  format: isText,
  pattern: isText,
  enum: (value) => Array.isArray(value),
  required: isTextList,
  properties: (value) => isRecord(value) && Object.keys(value).length <= maxProperties,
  minimum: isFiniteNumber,
  maximum: isFiniteNumber,
  exclusiveMinimum: isFlagOrNumber,
  exclusiveMaximum: isFlagOrNumber,
  minLength: isFiniteNumber,
  maxLength: isFiniteNumber,
  minItems: isFiniteNumber,
  maxItems: isFiniteNumber,
  multipleOf: (value) => typeof value === 'number' && Number.isFinite(value) && value > 0,
}

function wellFormed(schema: Schema): boolean {
  return Object.entries(keywordShapes).every(
    ([key, accepts]) => !Object.hasOwn(schema, key) || accepts(schema[key]),
  )
}

function plainObject(schema: Schema): boolean {
  if (schema.type !== undefined && schema.type !== 'object') return false
  return Object.keys(schema).every((key) => mergeableKeys.has(key))
}

type Merged = { properties: Map<string, unknown>; required: Set<string> }

function absorb(side: Side, part: Schema, merged: Merged): boolean {
  if (Array.isArray(part.required))
    for (const name of part.required) if (typeof name === 'string') merged.required.add(name)
  if (!isRecord(part.properties)) return true
  return Object.entries(part.properties).every(([name, definition]) => {
    const known = merged.properties.get(name)
    if (merged.properties.has(name))
      return equivalent({ left: side, right: side }, { first: known, second: definition })
    merged.properties.set(name, definition)
    return true
  })
}

function mergeAll(side: Side, schema: Schema, depth: number): Schema | undefined {
  const { allOf, ...own } = schema
  if (!Array.isArray(allOf) || depth > maxMergeDepth || allOf.length > 20) return
  const merged: Merged = { properties: new Map(), required: new Set() }
  const parts = [own, ...allOf.map((part: unknown) => viewSchema(side, part, depth + 1))]
  for (const part of parts) {
    if (!part || !plainObject(part) || !wellFormed(part) || !absorb(side, part, merged)) return
  }
  if (merged.properties.size > maxProperties) return
  return {
    type: 'object',
    properties: Object.fromEntries(merged.properties),
    required: [...merged.required],
  }
}

/**
 * Resolve one schema for exact comparison, merging `allOf` of plain objects. An absent schema accepts
 * anything. Returns nothing when the schema cannot be compared exactly.
 */
export function viewSchema(side: Side, source: unknown, depth = 0): Schema | undefined {
  const schema = source === undefined ? {} : expand(side, source)
  if (!isRecord(schema) || unsupported.some((key) => Object.hasOwn(schema, key))) return
  if (Object.hasOwn(schema, 'allOf')) return mergeAll(side, schema, depth)
  return wellFormed(schema) ? schema : undefined
}
