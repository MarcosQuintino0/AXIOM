import type { KnowledgeRecord, KnowledgeView } from '../../context/knowledge/index.js'
import { isRecord, requireThat } from '../../core/shared/assertions.js'
import { type Mode, rank, type Ranked } from './rank.js'

export interface KnowledgeQuery {
  text: string
  mode?: Mode
  limit?: number
  maxChars?: number
}

function settings(query: KnowledgeQuery) {
  requireThat(
    isRecord(query) &&
      Object.keys(query).every((field) => ['text', 'mode', 'limit', 'maxChars'].includes(field)),
    'Invalid knowledge query',
  )
  const { text, mode = 'hybrid', limit = 5, maxChars = 6000 } = query
  requireThat(
    typeof text === 'string' && text.trim() && text.length <= 2000,
    'Expected a query of 1 to 2000 characters',
  )
  requireThat(mode === 'hybrid' || mode === 'lexical', 'Unknown knowledge search mode')
  requireThat(
    Number.isSafeInteger(limit) && limit >= 1 && limit <= 100,
    'Expected a limit between 1 and 100',
  )
  requireThat(
    Number.isSafeInteger(maxChars) && maxChars >= 1 && maxChars <= 100000,
    'Expected a character budget between 1 and 100000',
  )
  return { text, mode, limit, maxChars }
}

function cite(item: KnowledgeRecord) {
  const { id, kind, source, origin, line, digest, version, validFrom, validTo, claim, review } =
    item
  return { id, kind, source, origin, line, digest, version, validFrom, validTo, claim, review }
}

function evidence(row: Ranked, conflicts: Map<string, string[]>) {
  const { item, proof, score, matched } = row
  const peers = conflicts.get(item.id)
  return {
    ...cite(item),
    text: item.text,
    score,
    matched,
    ...(proof ? { via: { relation: proof.relation, ...cite(proof.record) } } : {}),
    ...(peers
      ? {
          conflictCount: peers.length - 1,
          conflicts: peers
            .slice(0, 6)
            .filter((id) => id !== item.id)
            .slice(0, 5),
        }
      : {}),
  }
}

/** Search only a caller-authorized view. Context is the bounded payload, diagnostics stay outside it. */
export function searchKnowledge(view: KnowledgeView, query: KnowledgeQuery) {
  const { mode, text, limit, maxChars } = settings(query)
  const { organization, product, version, revision, asOf } = view
  const scope = { organization, product, version, revision, asOf }
  const { candidates, conflicts, warnings, inactive } = rank(view, text, mode)
  const hits: ReturnType<typeof evidence>[] = []
  const omitted = { inactive, budget: 0, limit: 0 }
  let used = JSON.stringify({ ...scope, hits: [] }).length
  for (const row of candidates) {
    if (hits.length === limit) {
      omitted.limit++
      continue
    }
    const hit = evidence(row, conflicts)
    const cost = JSON.stringify(hit).length + (hits.length ? 1 : 0)
    if (used + cost > maxChars) {
      omitted.budget++
      continue
    }
    hits.push(hit)
    used += cost
  }
  const context = hits.length ? JSON.stringify({ ...scope, hits }) : ''
  return {
    ...scope,
    mode,
    hits,
    context,
    usedChars: context.length,
    maxChars,
    omitted,
    conflicts: warnings,
    gaps: view.gaps,
  }
}
