import { createHash } from 'node:crypto'

import { isRecord, requireThat as check } from '../../../core/shared/assertions.js'

/** A JSON value kept with its type, so that "10", 10, null and absence stay different. */
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json }

/** Exact fraction with a positive denominator. */
export interface Rational {
  n: bigint
  d: bigint
}

const DECIMAL = /^(-?)(\d{1,30})(?:\.(\d{1,30}))?(?:[eE]([+-]?\d{1,3}))?$/u

function checkedNumber(value: number) {
  check(Number.isFinite(value), 'Expected a finite number')
  check(!Number.isInteger(value) || Number.isSafeInteger(value), 'Unsafe integer; use decimal text')
  return value
}

/** Accept a bounded JSON value. */
export function jsonValue(value: unknown, where: string, depth = 0): Json {
  check(depth <= 8, where + ' is nested too deeply')
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return value
  if (typeof value === 'number') return checkedNumber(value)
  if (Array.isArray(value)) return value.map((item) => jsonValue(item, where, depth + 1))
  check(isRecord(value), where + ' must be a JSON value')
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, jsonValue(item, where, depth + 1)]),
  )
}

/** Serialize with sorted object members, for equality and digests. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (!isRecord(value)) return JSON.stringify(value) ?? 'null'
  const members = Object.keys(value)
    .filter((key) => value[key] !== undefined)
    .sort()
    .map((key) => JSON.stringify(key) + ':' + canonical(value[key]))
  return '{' + members.join(',') + '}'
}

/** Lowercase SHA-256 of text or raw bytes. */
export function sha256(data: string | Uint8Array) {
  return createHash('sha256').update(data).digest('hex')
}

/** Read a number or a decimal string as an exact fraction, or nothing when it is not decimal. */
export function rational(value: unknown): Rational | undefined {
  if (typeof value === 'number') checkedNumber(value)
  if (typeof value !== 'number' && typeof value !== 'string') return undefined
  const match = DECIMAL.exec(String(value))
  if (!match) return undefined
  const [, sign = '', whole = '', fraction = '', exponent = '0'] = match
  const shift = Number(exponent) - fraction.length
  const digits = BigInt(sign + whole + fraction)
  return shift >= 0
    ? { n: digits * 10n ** BigInt(shift), d: 1n }
    : { n: digits, d: 10n ** BigInt(-shift) }
}

/** Reject rounding during JSON parsing before the original number literal is lost. */
export function exactNumbers(_key: string, value: unknown, context?: { source?: string }) {
  if (typeof value !== 'number') return value
  const parsed = rational(value)
  const literal = rational(context?.source)
  check(
    parsed && literal && compare(parsed, literal) === 0,
    'Inexact JSON number; use decimal text',
  )
  return value
}

/** Sign of `left - right`. */
export function compare(left: Rational, right: Rational) {
  const difference = left.n * right.d - right.n * left.d
  if (difference === 0n) return 0
  return difference > 0n ? 1 : -1
}
