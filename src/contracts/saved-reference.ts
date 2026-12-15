import { isRecord } from './record.js'

interface SavedReference {
  ref: unknown
  path?: unknown
  column?: unknown
  aggregate?: unknown
}

/** Recognizes the exact field set that describes a saved observation. */
export function savedReference(operand: unknown): operand is SavedReference {
  return (
    isRecord(operand) &&
    Object.hasOwn(operand, 'ref') &&
    Object.keys(operand).every((key) => ['ref', 'path', 'column', 'aggregate'].includes(key))
  )
}
