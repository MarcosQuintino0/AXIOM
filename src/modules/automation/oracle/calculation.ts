import { isRecord, requireThat as check } from '../../../core/shared/assertions.js'
import { fields, list, oneOf, text } from '../input-fields.js'
import { type Json, type Rational, rational } from './values.js'

const OPERATIONS = ['add', 'subtract', 'multiply', 'divide', 'round'] as const
const MODES = ['half-up', 'half-even', 'down', 'up'] as const

interface Work {
  premises: Map<string, Rational>
  nodes: number
}

interface Result {
  value: Rational
  /** Decimal places fixed by a final rounding. */
  scale?: number
}

function magnitude(value: bigint) {
  return value < 0n ? -value : value
}

/** `down` goes toward zero and `up` away from zero; both `half` modes go to the nearest. */
function rounded({ n, d }: Rational, scale: number, mode: (typeof MODES)[number]): Rational {
  const unit = 10n ** BigInt(scale)
  const scaled = magnitude(n) * unit
  let quotient = scaled / d
  const rest = scaled % d
  const half = rest * 2n - d
  const tie = half === 0n && (mode === 'half-up' || quotient % 2n === 1n)
  const nearest = (mode === 'half-up' || mode === 'half-even') && (half > 0n || tie)
  if (rest !== 0n && (mode === 'up' || nearest)) quotient += 1n
  return { n: n < 0n ? -quotient : quotient, d: unit }
}

function combine(op: string, left: Rational, right: Rational): Rational {
  if (op === 'multiply') return { n: left.n * right.n, d: left.d * right.d }
  if (op === 'divide') {
    check(right.n !== 0n, 'Calculation divides by zero')
    const sign = right.n < 0n ? -1n : 1n
    return { n: left.n * right.d * sign, d: left.d * right.n * sign }
  }
  const signed = op === 'add' ? right.n : -right.n
  return { n: left.n * right.d + signed * left.d, d: left.d * right.d }
}

function evaluate(node: unknown, work: Work, depth: number): Result {
  work.nodes += 1
  check(depth <= 8 && work.nodes <= 64, 'Calculation formula is too large or too deep')
  check(isRecord(node), 'Calculation node must be an object')
  if (Object.hasOwn(node, 'premise')) {
    const name = text(fields(node, 'premise node', ['premise']).premise, 'premise', 80)
    const value = work.premises.get(name)
    check(value, 'Calculation uses an undeclared premise: ' + name)
    return { value }
  }
  const op = oneOf(node.op, 'calculation op', OPERATIONS)
  if (op === 'round') return round(node, work, depth)
  const args = list(fields(node, op, ['op', 'args']).args, op + ' args', 2)
  check(args.length === 2, op + ' requires two args')
  const left = evaluate(args[0], work, depth + 1).value
  const right = evaluate(args[1], work, depth + 1).value
  return { value: combine(op, left, right) }
}

function round(node: unknown, work: Work, depth: number): Result {
  const raw = fields(node, 'round', ['op', 'arg', 'scale', 'mode'])
  const { scale } = raw
  check(
    typeof scale === 'number' && Number.isInteger(scale) && scale >= 0 && scale <= 12,
    'round scale must be an integer from 0 to 12',
  )
  const mode = oneOf(raw.mode, 'round mode', MODES)
  const inner = evaluate(raw.arg, work, depth + 1).value
  return { value: rounded(inner, scale, mode), scale }
}

/** Write a fraction as a decimal, refusing endless expansions. */
function decimalText({ value, scale }: Result) {
  const places = scale ?? 30
  const unit = 10n ** BigInt(places)
  check((magnitude(value.n) * unit) % value.d === 0n, 'Calculation result is not representable')
  const digits = String((magnitude(value.n) * unit) / value.d).padStart(places + 1, '0')
  const whole = digits.slice(0, digits.length - places)
  const fraction = digits.slice(digits.length - places)
  const shown = scale === undefined ? fraction.replace(/0+$/u, '') : fraction
  const sign = value.n < 0n && /[1-9]/u.test(digits) ? '-' : ''
  return sign + whole + (shown ? '.' + shown : '')
}

function premisesOf(value: unknown) {
  check(isRecord(value) && Object.keys(value).length <= 32, 'premises must hold up to 32 values')
  return new Map(
    Object.entries(value).map(([name, item]) => {
      const parsed = typeof item === 'string' ? rational(item) : undefined
      check(parsed, 'premise ' + name + ' must be a decimal string')
      return [name, parsed]
    }),
  )
}

/** Recompute an approved calculation with exact arithmetic, in the declared result type. */
export function calculate(value: unknown): Json {
  const raw = fields(value, 'calculation', ['premises', 'formula', 'result'])
  const type = oneOf(raw.result, 'calculation result', ['string', 'number'])
  const work = { premises: premisesOf(raw.premises), nodes: 0 }
  const written = decimalText(evaluate(raw.formula, work, 1))
  if (type === 'string') return written
  const number = Number(written)
  const exact = rational(written)
  const back = rational(number)
  check(
    exact && back && exact.n * back.d === back.n * exact.d,
    'Calculation result is not representable as a JSON number',
  )
  return number
}
