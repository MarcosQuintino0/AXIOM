/** Stop the operation unless the required condition holds. */
export function requireThat(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}

export { isRecord } from '../../contracts/record.js'

/** Match a Node.js error code without assuming the thrown value is an error. */
export function hasErrorCode(error: unknown, code: string): boolean {
  return error instanceof Error && 'code' in error && error.code === code
}

/** Validate each item before narrowing an external array. */
export function arrayOf<T>(value: unknown, accepts: (entry: unknown) => entry is T): value is T[] {
  return Array.isArray(value) && value.every(accepts)
}
