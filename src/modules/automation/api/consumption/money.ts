import { requireThat as check } from '../../../../core/shared/assertions.js'

const pattern = /^(0|[1-9]\d{0,14})(?:\.(\d{1,9}))?$/
const scale = 1_000_000_000n

/** Parse a decimal amount into integer billionths, so sums never carry floating-point noise. */
export function parseAmount(value: unknown) {
  check(typeof value === 'string', 'Expected a decimal amount as text')
  const match = pattern.exec(value)
  check(match, 'Expected a decimal amount with at most 9 places')
  const [, whole = '0', fraction = ''] = match
  return BigInt(whole) * scale + BigInt(fraction.padEnd(9, '0'))
}

/** Render billionths as the shortest exact decimal text. */
export function formatAmount(units: bigint) {
  const fraction = String(units % scale)
    .padStart(9, '0')
    .replace(/0+$/, '')
  return String(units / scale) + (fraction && '.' + fraction)
}

/** Divide a nonnegative amount by a positive count, rounding half up at the ninth place. */
export function divideAmount(units: bigint, count: number) {
  const divisor = BigInt(count)
  return (units * 2n + divisor) / (divisor * 2n)
}
