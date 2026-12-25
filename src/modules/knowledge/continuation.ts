import type { KnowledgeRecord } from '../../context/knowledge/index.js'
import { lineId } from '../../context/knowledge/merge.js'
import type { Ranked } from './rank.js'

/** The fields of a returned hit that decide whether its next line may accompany it. */
export interface ContinuationAnchor {
  id: string
  source: string
  origin: string
  kind: KnowledgeRecord['kind']
  line: number
  version: string
  validFrom: string | undefined
  validTo: string | undefined
  via?: { relation: NonNullable<Ranked['proof']>['relation'] } | undefined
}

// Lookahead keeps hyphenated words such as "salvo-conduto" and a marker without content out.
const marker = /^(?:exceto|salvo|a\s+menos\s+que)(?=[\s,:].*[\p{L}\p{N}])/isu

// File-managed lines share source-wide validity, so equality with a current anchor proves currency.
const shared = ['source', 'origin', 'kind', 'version', 'validFrom', 'validTo'] as const

function eligible(anchor: ContinuationAnchor) {
  return (
    (anchor.kind === 'rule' || anchor.kind === 'document') &&
    (!anchor.via || anchor.via.relation === 'equivalent') &&
    anchor.id === lineId(anchor.source, anchor.line)
  )
}

function continues(anchor: ContinuationAnchor, next: KnowledgeRecord) {
  return (
    next.line === anchor.line + 1 &&
    shared.every((field) => next[field] === anchor[field]) &&
    !next.stale &&
    !next.claim &&
    !next.derivedFrom?.length &&
    marker.test(next.text)
  )
}

/**
 * Find the explicit exception on the line right after a matched, file-managed rule or document.
 * Only records of the authorized view are considered. Lines already returned as hits are skipped,
 * and a continuation is never used as the anchor of another one.
 */
export function followingException(items: KnowledgeRecord[], hits: ContinuationAnchor[]) {
  const byId = new Map(items.map((item) => [item.id, item]))
  const included = new Set(hits.map((hit) => hit.id))
  return (anchor: ContinuationAnchor) => {
    if (!eligible(anchor)) return undefined
    const next = byId.get(lineId(anchor.source, anchor.line + 1))
    return next && !included.has(next.id) && continues(anchor, next) ? next : undefined
  }
}
