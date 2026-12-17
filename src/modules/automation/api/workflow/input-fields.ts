import { requireThat as check } from '../../../../core/shared/assertions.js'
import { entries, label } from '../../../product-map/validation.js'

/** Accept only safe integers within the workflow contract. */
export function boundedInteger(value: unknown, minimum: number, maximum: number) {
  check(
    typeof value === 'number' &&
      Number.isSafeInteger(value) &&
      value >= minimum &&
      value <= maximum,
    'Expected integer between ' + minimum + ' and ' + maximum,
  )
  return value
}

/** Require UTC timestamps in canonical millisecond precision for stable replay. */
export function instant(value: unknown) {
  const text = label(value, 24)
  const time = Date.parse(text)
  check(Number.isFinite(time) && new Date(time).toISOString() === text, 'Expected a UTC timestamp')
  return text
}

/** Parse distinct exact references or labels while keeping their input order. */
export function labels(value: unknown, limit = 200) {
  const values = entries(value, (item) => label(item), limit)
  check(new Set(values).size === values.length, 'Expected unique labels')
  return values
}
