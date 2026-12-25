import { hiddenBlockOf, refutationsOf, supportedReview } from '../../context/knowledge/authority.js'
import type { KnowledgeRecord, KnowledgeView } from '../../context/knowledge/index.js'
import { type DefinitionAnchor, type DefinitionGap, explicitDefinitions } from './definitions.js'

type Version = Pick<KnowledgeRecord, 'id' | 'digest'>

/** The fields of a returned hit that decide which records may support it. */
export interface SupportAnchor extends DefinitionAnchor {
  digest: string
  continuation?: Version
}

/** A record that explains or disputes a delivered one. It never matched the query by itself. */
export interface Support {
  item: KnowledgeRecord
  relation: 'definition' | 'review'
  /** ID of the delivered record that uses the term or is the target of the review. */
  anchor: string
}

export interface SupportOptions {
  definitions: boolean
  reviews: boolean
}

function deliveredRecords(hits: SupportAnchor[]): Version[] {
  return hits.flatMap((hit) => (hit.continuation ? [hit, hit.continuation] : [hit]))
}

/** Every ancestor of the review must be present in its own citation list. */
function citesLineage(records: ReadonlyMap<string, KnowledgeRecord>, item: KnowledgeRecord) {
  const cited = new Set(item.review?.references.map(({ id }) => id))
  const lineage = new Set(item.derivedFrom)
  // Iterating the growing set visits each ancestor once.
  for (const id of lineage) {
    if (!cited.has(id)) return false
    for (const parent of records.get(id)?.derivedFrom ?? []) lineage.add(parent)
  }
  return true
}

/** Refutations inherited from an ancestor or that merely cite a delivered record are left out. */
function targetedRefutations(view: KnowledgeView, delivered: Version[]) {
  const records = new Map(view.items.map((item) => [item.id, item]))
  const refutations = refutationsOf(view)
  return delivered.flatMap((target) =>
    refutations(target)
      .direct.toSorted()
      .flatMap((id) => {
        const item = records.get(id)
        if (!item || !supportedReview(records, item, target)) return []
        return citesLineage(records, item) ? [{ item, anchor: target.id }] : []
      }),
  )
}

/** A definition is offered without its reviews, so any block on its authority must exclude it. */
function definitionsFor(view: KnowledgeView, hits: SupportAnchor[], delivered: Set<string>) {
  const refutations = refutationsOf(view)
  const uncertain = hiddenBlockOf(view)
  return explicitDefinitions(view.items, hits, {
    delivered,
    contested: (item) => refutations(item).direct.length > 0 || uncertain(item),
  })
}

/**
 * List the missing records that support the delivered hits, reviews first. Only the given hits
 * are anchors, so a support never brings another one. The caller applies the limit and budget.
 * Gaps identify the terms whose definition was found but is ambiguous or contested.
 */
export function supportFor(
  view: KnowledgeView,
  hits: SupportAnchor[],
  { definitions, reviews }: SupportOptions,
): { rows: Support[]; gaps: DefinitionGap[] } {
  const records = deliveredRecords(hits)
  const included = new Set(records.map(({ id }) => id))
  const disputes = reviews ? targetedRefutations(view, records) : []
  const terms = definitions ? definitionsFor(view, hits, included) : { found: [], gaps: [] }
  const found: Support[] = [
    ...disputes.map((row) => ({ ...row, relation: 'review' as const })),
    ...terms.found.map((row) => ({ ...row, relation: 'definition' as const })),
  ]
  const rows = found.filter(({ item }) => {
    const missing = !included.has(item.id)
    included.add(item.id)
    return missing
  })
  return { rows, gaps: terms.gaps }
}
