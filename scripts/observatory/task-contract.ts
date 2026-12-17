import { Ajv, type SchemaObject } from 'ajv'

import { isRecord } from '../../src/contracts/record.js'

function alternatives(schema: SchemaObject) {
  const variants: unknown = schema.oneOf
  const byName = new Map<string, SchemaObject>()
  if (!Array.isArray(variants)) return byName
  for (const item of variants) {
    if (
      !isRecord(item) ||
      typeof item.title !== 'string' ||
      !item.title.trim() ||
      byName.has(item.title)
    )
      throw new Error('Expected distinct named alternatives in a paired skill contract')
    byName.set(item.title, item)
  }
  return byName
}

/** Select only the response shape for the validated request, independent of alternative order. */
export function taskContract(input: SchemaObject, output: SchemaObject) {
  const validator = new Ajv({ strict: true, ownProperties: true })
  const validate = validator.compile(input)
  const requests = alternatives(input)
  const responses = alternatives(output)
  if (requests.size !== responses.size || [...requests.keys()].some((name) => !responses.has(name)))
    throw new Error('Skill input and output alternatives must have matching titles')
  return (value: unknown, id: string) => {
    if (!validate(value))
      throw new Error('Invalid case input: ' + id + ' ' + validator.errorsText(validate.errors))
    if (requests.size === 0) return output
    for (const [name, variant] of requests) {
      const response = responses.get(name)
      if (response && validator.validate(variant, value)) return response
    }
    throw new Error('Missing response contract for ' + id)
  }
}
