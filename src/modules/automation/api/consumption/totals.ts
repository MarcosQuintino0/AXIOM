import { requireThat as check } from '../../../../core/shared/assertions.js'
import type { Receipt, TokenField } from './input.js'
import { formatAmount } from './money.js'

/** `total` is present only when nothing is missing; `knownSum` is a lower bound. */
export type Sum = { total: number | null; knownSum: number | null; missing: number }

type Measure = { value: number | undefined; floor: number | undefined }

function safe(value: number) {
  check(Number.isSafeInteger(value), 'Sum exceeds the safe integer range')
  return value
}

/** Combine measurements while keeping missing ones apart from zero. */
export function sumOf(measures: Measure[], gap: boolean): Sum {
  const floors = measures.flatMap(({ floor }) => floor ?? [])
  const knownSum = floors.length ? floors.reduce((total, item) => safe(total + item), 0) : null
  const missing = measures.filter(({ value }) => value === undefined).length
  return { total: !gap && missing === 0 ? knownSum : null, knownSum, missing }
}

const exact = (value: number | undefined) => ({ value, floor: value })

function tokenMeasure({ tokens }: Receipt, field: TokenField): Measure {
  if (field !== 'total' || tokens.total !== undefined) return exact(tokens[field])
  const parts = Object.values(tokens)
  const floor = parts.length ? parts.reduce((total, item) => safe(total + item), 0) : undefined
  return { value: undefined, floor }
}

function tokenSums(receipts: Receipt[], gap: boolean) {
  const sum = (field: TokenField) =>
    sumOf(
      receipts.map((receipt) => tokenMeasure(receipt, field)),
      gap,
    )
  return {
    uncachedInput: sum('uncachedInput'),
    cacheRead: sum('cacheRead'),
    cacheWrite: sum('cacheWrite'),
    output: sum('output'),
    total: sum('total'),
  }
}

function currencyTotal(receipts: Receipt[], currency: string, complete: boolean) {
  const costs = receipts.flatMap(({ cost }) => (cost?.currency === currency ? [cost] : []))
  const add = (items: typeof costs) => items.reduce((total, item) => total + item.units, 0n)
  const origin = (name: 'measured' | 'reported' | 'estimated') => {
    const items = costs.filter((item) => item.origin === name)
    return items.length ? formatAmount(add(items)) : null
  }
  const knownSum = formatAmount(add(costs))
  return {
    currency,
    measured: origin('measured'),
    reported: origin('reported'),
    estimated: origin('estimated'),
    knownSum,
    total: complete ? knownSum : null,
  }
}

function costSums(receipts: Receipt[], gap: boolean) {
  const missing = receipts.filter(({ cost }) => !cost).length
  const currencies = [...new Set(receipts.flatMap(({ cost }) => cost?.currency ?? []))].sort()
  return {
    missing,
    currencies: currencies.map((item) => currencyTotal(receipts, item, !gap && missing === 0)),
  }
}

/** Add up one set of receipts. `gap` marks expected receipts that never arrived. */
export function totalsOf(receipts: Receipt[], gap = false) {
  return {
    receipts: receipts.length,
    tokens: tokenSums(receipts, gap),
    durationMs: sumOf(
      receipts.map(({ durationMs }) => exact(durationMs)),
      gap,
    ),
    cost: costSums(receipts, gap),
  }
}

function intervals(receipts: Receipt[]) {
  return receipts
    .flatMap(({ startedAt, durationMs }) => {
      if (startedAt === undefined || durationMs === undefined) return []
      const start = Date.parse(startedAt)
      return [{ start, end: start + durationMs }]
    })
    .sort((left, right) => left.start - right.start || left.end - right.end)
}

/** Wall time, separate from the sum of agent time: parallel work is not counted twice. */
export function elapsedOf(receipts: Receipt[], gap: boolean) {
  const known = intervals(receipts)
  let active = 0
  let reached = 0
  let last = 0
  for (const { start, end } of known) {
    active += Math.max(0, end - Math.max(start, reached))
    reached = Math.max(reached, end)
    last = Math.max(last, end)
  }
  const missing = receipts.length - known.length
  const figure = (value: number): Sum => {
    const knownSum = known.length ? value : null
    return { total: !gap && missing === 0 ? knownSum : null, knownSum, missing }
  }
  return { spanMs: figure(last - (known[0]?.start ?? 0)), activeMs: figure(active) }
}
