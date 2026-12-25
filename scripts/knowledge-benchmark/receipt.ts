import type { KnowledgeRecord, KnowledgeView } from '../../src/context/knowledge/index.js'
import { valid } from '../../src/context/knowledge/merge.js'
import { isRecord, requireThat } from '../../src/core/shared/assertions.js'
import { followingException } from '../../src/modules/knowledge/continuation.js'
import { glossaryEntry } from '../../src/modules/knowledge/language.js'
import { type SupportAnchor, supportFor } from '../../src/modules/knowledge/support.js'
import { citedFields, evidenceFields, indirect, verifyClaims } from './hit-claims.js'

/** The budget of the frozen V10 study. */
export const bounds = { limit: 5, maxChars: 6000 } as const

const scopeFields = ['organization', 'product', 'version', 'revision', 'asOf'] as const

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

/** Restate a delivered record in the shape from which the producer attaches other records. */
function anchorOf(record: KnowledgeRecord, hit: Record<string, unknown>): SupportAnchor {
  const { validFrom, validTo } = record
  return {
    ...record,
    validFrom,
    validTo,
    ...(indirect(hit) && { via: { relation: 'referencedBy' } }),
  }
}

function continuation(view: KnowledgeView, item: unknown, anchor: SupportAnchor) {
  const record = evidence(view, item)
  const next = followingException(view.items, [anchor])(anchor)
  requireThat(record.id === next?.id, 'Detached continuation')
  return record
}

function group(view: KnowledgeView, hit: unknown) {
  requireThat(isRecord(hit), 'Malformed citation')
  const anchor = evidence(view, hit)
  if (hit.via !== undefined) resolve(view, hit.via, citedFields)
  if (hit.terms !== undefined) for (const term of list(hit.terms)) resolve(view, term, citedFields)
  if (hit.continuation === undefined) return [anchor]
  return [anchor, continuation(view, hit.continuation, anchorOf(anchor, hit))]
}

function expectedRole(hit: Record<string, unknown>) {
  if (hit.kind === 'decision') return 'review'
  if (hit.support || indirect(hit)) return 'related'
  return hit.kind === 'document' || hit.kind === 'rule' ? 'reference' : 'observation'
}

/** Only original selections can supply the source for a supplementary record. */
function eligible(groups: KnowledgeRecord[][], hits: unknown[]) {
  const anchors: SupportAnchor[] = []
  for (const [index, hit] of hits.entries()) {
    if (!isRecord(hit) || hit.support !== undefined) continue
    const [record, continuation] = groups[index] ?? []
    requireThat(record, 'Missing primary record')
    anchors.push({ ...anchorOf(record, hit), ...(continuation && { continuation }) })
  }
  return anchors
}

/** Validate the relation against the eligible producer records, not just a delivered ID. */
function verifySupports(view: KnowledgeView, hits: unknown[], groups: KnowledgeRecord[][]) {
  const { rows } = supportFor(view, eligible(groups, hits), { definitions: true, reviews: true })
  for (const hit of hits) {
    if (!isRecord(hit) || hit.support === undefined) continue
    const { support } = hit
    requireThat(
      isRecord(support) &&
        Object.keys(support).length === 2 &&
        hit.continuation === undefined &&
        rows.some(
          (row) =>
            row.item.id === hit.id &&
            row.anchor === support.anchor &&
            row.relation === support.relation,
        ),
      'Detached support',
    )
  }
}

function verifyLinks(
  packet: Record<string, unknown>,
  hits: unknown[],
  groups: KnowledgeRecord[][],
) {
  const delivered = groups.flat().map(({ id }) => id)
  requireThat(new Set(delivered).size === delivered.length, 'Repeated citation')
  const citations = list(packet.citations)
  requireThat(citations.length === hits.length, 'Mismatched citation list')
  for (const [index, entry] of citations.entries()) {
    const hit = hits[index]
    requireThat(
      isRecord(hit) &&
        isRecord(entry) &&
        Object.keys(entry).length === 2 &&
        entry.id === hit.id &&
        entry.role === expectedRole(hit),
      'Mismatched citation list',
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
 * view it came from. Supply the original `query` of a search with terminology rules to also verify
 * its matches and glossary paths. Failures use fixed messages and never quote the packet or query.
 */
export function receive(
  wire: string,
  context: string,
  view: KnowledgeView,
  query?: string,
): Receipt {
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
  verifySupports(view, hits, groups)
  verifyClaims(view, hits, groups, query)
  verifyLinks(packet, hits, groups)
  return { groups, chars: context.length }
}
