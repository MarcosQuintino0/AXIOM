import type { KnowledgeRecord, KnowledgeView } from '../../src/context/knowledge/index.js'
import { valid } from '../../src/context/knowledge/merge.js'
import { isRecord, requireThat } from '../../src/core/shared/assertions.js'
import { glossaryEntry } from '../../src/modules/knowledge/language.js'

/** The budget of the frozen V10 study. */
export const bounds = { limit: 5, maxChars: 6000 } as const

const scopeFields = ['organization', 'product', 'version', 'revision', 'asOf'] as const
const citedFields = [
  'id',
  'kind',
  'source',
  'origin',
  'line',
  'digest',
  'version',
  'validFrom',
  'validTo',
  'claim',
  'review',
] as const
const evidenceFields = [...citedFields, 'text'] as const

/** Records proven to be in the packet. Each group is one hit followed by its continuation. */
export interface Receipt {
  groups: KnowledgeRecord[][]
  chars: number
}

/** The parser error quotes its input, so it is replaced instead of chained. */
function parse(wire: string): unknown {
  try {
    return JSON.parse(wire)
  } catch {
    throw new Error('Malformed packet')
  }
}

function list(value: unknown) {
  requireThat(Array.isArray(value), 'Malformed packet')
  const entries: unknown[] = Array.from(value)
  return entries
}

/** The ID only locates the record. Every other field must also agree with the authorized view. */
function resolve(
  view: KnowledgeView,
  item: unknown,
  fields: readonly (typeof evidenceFields)[number][],
) {
  requireThat(isRecord(item), 'Malformed citation')
  const record = view.items.find(({ id }) => id === item.id)
  requireThat(
    record &&
      !record.stale &&
      valid(record, view.asOf) &&
      record.version === view.version &&
      fields.every((field) => JSON.stringify(item[field]) === JSON.stringify(record[field])),
    'Mismatched citation',
  )
  return record
}

function evidence(view: KnowledgeView, item: unknown) {
  const record = resolve(view, item, evidenceFields)
  requireThat(!glossaryEntry(record), 'Glossary entry delivered as evidence')
  return record
}

function continuation(view: KnowledgeView, item: unknown, anchor: KnowledgeRecord) {
  const record = evidence(view, item)
  requireThat(
    record.source === anchor.source && record.line === anchor.line + 1,
    'Detached continuation',
  )
  return record
}

function group(view: KnowledgeView, hit: unknown) {
  requireThat(isRecord(hit), 'Malformed citation')
  const anchor = evidence(view, hit)
  if (hit.via !== undefined) resolve(view, hit.via, citedFields)
  if (hit.terms !== undefined) for (const term of list(hit.terms)) resolve(view, term, citedFields)
  if (hit.continuation === undefined) return [anchor]
  return [anchor, continuation(view, hit.continuation, anchor)]
}

/** Supports and the citation list may only name records that the packet really delivers. */
function verifyLinks(
  packet: Record<string, unknown>,
  hits: unknown[],
  groups: KnowledgeRecord[][],
) {
  const delivered = groups.flat().map(({ id }) => id)
  requireThat(new Set(delivered).size === delivered.length, 'Repeated citation')
  const anchors = groups.map(([anchor]) => anchor?.id)
  const cited = list(packet.citations).map((entry) => isRecord(entry) && entry.id)
  requireThat(JSON.stringify(cited) === JSON.stringify(anchors), 'Mismatched citation list')
  for (const hit of hits) {
    if (!isRecord(hit) || hit.support === undefined) continue
    const { support } = hit
    requireThat(
      isRecord(support) && delivered.some((id) => id === support.anchor && id !== hit.id),
      'Detached support',
    )
  }
}

/** Rebuild the payload from received fields only, without the production helper. */
function rebuild(packet: Record<string, unknown>, hits: unknown[]) {
  if (!hits.length) return ''
  const { organization, product, version, revision, asOf } = packet
  return JSON.stringify({ organization, product, version, revision, asOf, hits })
}

/**
 * Validate one serialized compact packet against the exact context it replaced and the authorized
 * view it came from. Failures use fixed messages and never quote the packet.
 */
export function receive(wire: string, context: string, view: KnowledgeView): Receipt {
  const packet = parse(wire)
  requireThat(isRecord(packet), 'Malformed packet')
  const { transport } = packet
  requireThat(
    isRecord(transport) && transport.format === 'knowledge-compact' && transport.version === 1,
    'Unknown packet format',
  )
  requireThat(
    scopeFields.every((field) => packet[field] === view[field]),
    'Packet belongs to another scope',
  )
  const hits = list(packet.hits)
  requireThat(
    rebuild(packet, hits) === context && packet.usedChars === context.length,
    'Packet does not reproduce the context',
  )
  requireThat(
    context.length <= bounds.maxChars && hits.length <= bounds.limit,
    'Packet exceeds the study budget',
  )
  const groups = hits.map((hit) => group(view, hit))
  verifyLinks(packet, hits, groups)
  return { groups, chars: context.length }
}
