import { safeRelative } from '../../context/safety.js'
import { isRecord, requireThat as check } from '../../core/shared/assertions.js'

const UNSAFE_TEXT = /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Bidi_Control}]/u

/** Accept an object with exactly the declared fields, naming the first one that breaks the format. */
export function fields(
  value: unknown,
  where: string,
  required: readonly string[],
  optional: readonly string[] = [],
) {
  check(isRecord(value), where + ' must be an object')
  const allowed = new Set([...required, ...optional])
  const unknown = Object.keys(value).find((key) => !allowed.has(key))
  check(unknown === undefined, where + ' has an unknown field: ' + unknown)
  const missing = required.find((key) => !Object.hasOwn(value, key))
  check(missing === undefined, where + ' requires the field ' + missing)
  return value
}

/** Accept a bounded single line without control or bidirectional characters, trimmed. */
export function text(value: unknown, where: string, max: number) {
  check(
    typeof value === 'string' && value.trim() && value.length <= max && !UNSAFE_TEXT.test(value),
    where + ' must be a single line of 1 to ' + max + ' characters without control characters',
  )
  return value.trim()
}

/** Accept a path inside the project that does not look private. */
export function relativePath(value: unknown, where: string) {
  const declared = text(value, where, 500)
  const path = safeRelative(declared)
  check(
    path,
    where +
      ' must be a relative path inside the project without private names (e.g. .env, token, password, secret)',
  )
  return path
}

/** Accept a bounded list without inspecting its items. */
export function list(value: unknown, where: string, max: number): unknown[] {
  check(Array.isArray(value) && value.length <= max, where + ' must be a list of up to ' + max)
  return value
}

/** Accept one of the declared literals and keep its narrow type. */
export function oneOf<const T extends string>(
  value: unknown,
  where: string,
  options: readonly T[],
) {
  const found = options.find((option) => option === value)
  check(found !== undefined, where + ' must be one of ' + options.join(', '))
  return found
}
