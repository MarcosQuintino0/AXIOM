import { isRecord } from '../../../src/contracts/record.js'

type ClosureField = 'summary' | 'limit'
type ClosureCheck =
  | { status: 'valid' }
  | { status: 'invalid-shape' }
  | { status: 'too-long'; fields: ClosureField[]; maximum: number }

/**
 * Inspect the two-field lab bridge payload before dispatch. The limit is a
 * property of the bridge, not the product CLI. Never return the submitted text.
 * Length is measured in UTF-16 code units, as in the local bridge.
 */
export function checkClosure(value: unknown, maximum: number): ClosureCheck {
  if (!Number.isSafeInteger(maximum) || maximum < 1) throw new RangeError('Invalid field limit')
  if (!isRecord(value) || Object.keys(value).length !== 2) return { status: 'invalid-shape' }
  const fields: ClosureField[] = []
  for (const field of ['summary', 'limit'] as const) {
    const item = value[field]
    if (!Object.hasOwn(value, field) || typeof item !== 'string' || !item.trim())
      return { status: 'invalid-shape' }
    if (item.length > maximum) fields.push(field)
  }
  return fields.length ? { status: 'too-long', fields, maximum } : { status: 'valid' }
}
