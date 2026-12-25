import type { KnowledgeView } from '../../src/context/knowledge/index.js'
import { isRecord, requireThat } from '../../src/core/shared/assertions.js'
import { bounds, receive } from './receipt.js'

const maxDeliveries = 2

export interface Delivery {
  wire: string
  context: string
  /** The original query, supplied independently of the packet. Legacy callers may omit it. */
  query?: string
}

function isDelivery(value: unknown): value is Delivery {
  return (
    isRecord(value) &&
    typeof value.wire === 'string' &&
    typeof value.context === 'string' &&
    (value.query === undefined || typeof value.query === 'string')
  )
}

function total(values: number[]) {
  return values.reduce((sum, value) => sum + value, 0)
}

/**
 * Validate one or two packets against the same authorized view and one shared study budget.
 * A repeated record spends positions and characters again, but counts once as distinct evidence.
 * `lines` and `distinct` include continuations. Only numbers leave this function.
 */
export function receiveSeries(deliveries: readonly Delivery[], view: KnowledgeView) {
  requireThat(
    deliveries.length >= 1 && deliveries.length <= maxDeliveries,
    'Expected one or two deliveries',
  )
  // Array methods skip holes, so make them visible before validating the entries.
  const entries: unknown[] = Array.from(deliveries)
  requireThat(entries.every(isDelivery), 'Malformed delivery')
  const receipts = entries.map(({ wire, context, query }) => receive(wire, context, view, query))
  const positions = total(receipts.map(({ groups }) => groups.length))
  const chars = total(receipts.map((receipt) => receipt.chars))
  requireThat(
    positions <= bounds.limit && chars <= bounds.maxChars,
    'Series exceeds the study budget',
  )
  const ids = receipts.flatMap(({ groups }) => groups.flat().map(({ id }) => id))
  return {
    positions,
    lines: ids.length,
    distinct: new Set(ids).size,
    chars,
    bytes: total(entries.map(({ wire }) => Buffer.byteLength(wire))),
    calls: entries.length,
  }
}
