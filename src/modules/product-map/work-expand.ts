import { compareText } from './engine/delivery.js'
import type { LinkedRow, RelevantRow, WeakMatch } from './work-row.js'
import {
  type Concept,
  literalContacts,
  type SearchDocument,
  type SearchHit,
} from './work-search.js'

/** Review candidates before the limit, split by the reason that makes each one a clue. */
export interface WorkExpansion {
  /** Candidates that contain at least one request term. */
  terms: number
  /** Candidates that share only the module and area of a direct match. */
  feature: number
  shown: number
}

interface WeakRow extends RelevantRow {
  relation: WeakMatch
}

interface SearchState {
  topic: readonly Concept[]
  documents: readonly SearchDocument<LinkedRow>[]
  strong: readonly SearchHit<LinkedRow>[]
  weak: readonly SearchHit<LinkedRow>[]
  /** Direct and associated rows, including those beyond the limit. */
  relevant: readonly RelevantRow[]
}

function featureOf({ row }: LinkedRow) {
  return JSON.stringify([row.module, row.area])
}

/** A literal contact in the feature of a direct match comes first; the feature alone comes last. */
function tier({ matchedTerms, via }: WeakMatch) {
  if (matchedTerms === 0) return 2
  return via === undefined ? 1 : 0
}

/**
 * Collect clues for review around the direct matches. Without a direct match there is no anchor
 * and nothing is offered. Rows with neither a term nor a feature in common are never candidates.
 */
export function reviewCandidates({ topic, documents, strong, weak, relevant }: SearchState) {
  if (strong.length === 0) return []
  const taken = new Set(relevant.map(({ entry }) => entry.row.id))
  const anchors = new Map(
    strong.toReversed().map(({ value }) => [featureOf(value), value.row.id] as const),
  )
  const scores = new Map(weak.map(({ value, score }) => [value.row.id, score]))
  const scoreOf = ({ entry }: WeakRow) => scores.get(entry.row.id) ?? 0
  const candidates = documents.flatMap(({ text, value }): WeakRow[] => {
    if (taken.has(value.row.id)) return []
    const via = anchors.get(featureOf(value))
    const matchedTerms = literalContacts(topic, text)
    if (via === undefined && matchedTerms === 0) return []
    const relation: WeakMatch = {
      match: 'weak',
      matchedTerms,
      ...(via !== undefined && { via }),
    }
    return [{ entry: value, relation }]
  })
  return candidates.sort(
    (first, second) =>
      tier(first.relation) - tier(second.relation) ||
      second.relation.matchedTerms - first.relation.matchedTerms ||
      scoreOf(second) - scoreOf(first) ||
      compareText(first.entry.row.id, second.entry.row.id),
  )
}

/** Count optional clues separately from direct and associated results. */
export function expansionOf(candidates: readonly WeakRow[], shown: number): WorkExpansion {
  const terms = candidates.filter(({ relation }) => relation.matchedTerms > 0).length
  return { terms, feature: candidates.length - terms, shown }
}
