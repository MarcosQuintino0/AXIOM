/** Exact decimal numbers. A limit rounded by JavaScript could turn a refused value into a valid one. */
import { strictJson } from '../../automation/json.js'

const literal = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d{1,4}))?$/i
const maxDigits = 100

const ten = (power: number) => 10n ** BigInt(power)
const divisor = (first: bigint, second: bigint): bigint =>
  second === 0n ? first : divisor(second, first % second)

/** An immutable number equal to `units / 10 ** scale`. */
export class Decimal {
  readonly units: bigint
  readonly scale: number

  constructor(units: bigint, scale: number) {
    let whole = units
    let places = scale
    while (places > 0 && whole % 10n === 0n) {
      whole /= 10n
      places -= 1
    }
    this.units = whole
    this.scale = places
  }

  /** Read a JSON number. Undefined means that it is not one or is too long to calculate. */
  static of(value: unknown): Decimal | undefined {
    if (value instanceof Decimal) return value
    if (typeof value !== 'number' && typeof value !== 'string') return undefined
    const [, sign = '', whole = '', fraction = '', power = '0'] = literal.exec(String(value)) ?? []
    const scale = fraction.length - Number(power)
    if (!whole || whole.length + fraction.length + Math.abs(scale) > maxDigits) return undefined
    const units = BigInt(sign + whole + fraction)
    return scale < 0 ? new Decimal(units * ten(-scale), 0) : new Decimal(units, scale)
  }

  /** One unit in the last of these decimal places. */
  static step(places: number) {
    return new Decimal(1n, places)
  }

  private aligned(other: Decimal) {
    const scale = Math.max(this.scale, other.scale)
    const first = this.units * ten(scale - this.scale)
    return { scale, first, second: other.units * ten(scale - other.scale) }
  }

  plus(other: Decimal) {
    const { scale, first, second } = this.aligned(other)
    return new Decimal(first + second, scale)
  }

  negated() {
    return new Decimal(-this.units, this.scale)
  }

  /** Negative, zero or positive, as in a sort. */
  compare(other: Decimal) {
    const { first, second } = this.aligned(other)
    return Number(first > second) - Number(first < second)
  }

  /** Smallest multiple of a positive grid that is not below this number. */
  ceilTo(grid: Decimal) {
    const { scale, first, second } = this.aligned(grid)
    const up = first > 0n && first % second !== 0n ? 1n : 0n
    return new Decimal((first / second + up) * second, scale)
  }

  /** Smallest number that is a multiple of both positive numbers. */
  commonMultiple(other: Decimal) {
    const { scale, first, second } = this.aligned(other)
    return new Decimal((first / divisor(first, second)) * second, scale)
  }

  toString() {
    const digits = String(this.units < 0n ? -this.units : this.units).padStart(this.scale + 1, '0')
    const cut = digits.length - this.scale
    const fraction = this.scale ? `.${digits.slice(cut)}` : ''
    return `${this.units < 0n ? '-' : ''}${digits.slice(0, cut)}${fraction}`
  }

  toJSON() {
    return this.toString()
  }
}

/** Parse a contract. A number that JavaScript would round is kept as an exact decimal. */
export function exactJson(content: string): unknown {
  return strictJson(content.replace(/^\uFEFF/u, ''), (_key, value, context) => {
    if (typeof value !== 'number' || context?.source === undefined) return value
    const exact = Decimal.of(context.source)
    if (!exact) return Number.NaN
    return Decimal.of(value)?.compare(exact) === 0 ? value : exact
  })
}
