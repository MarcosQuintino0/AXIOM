import { hiddenBlockOf, refutationsOf } from '../../context/knowledge/authority.js'
import type { KnowledgeRecord, KnowledgeView } from '../../context/knowledge/index.js'
import { isRecord, requireThat } from '../../core/shared/assertions.js'
import { followingException } from './continuation.js'
import { forTask, type KnowledgeTask } from './priority.js'
import { type Mode, rank, type Ranked } from './rank.js'

export interface KnowledgeQuery {
  text: string
  mode?: Mode
  limit?: number
  maxChars?: number
  /** Pilot: spend spare budget on the explicit exception right after a matched line. Default false. */
  continuation?: boolean
}

const fields = ['text', 'mode', 'limit', 'maxChars', 'continuation']

function continuationFlag({ continuation = false }: KnowledgeQuery) {
  requireThat(typeof continuation === 'boolean', 'Expected a boolean continuation option')
  return continuation
}

function settings(query: KnowledgeQuery) {
  requireThat(
    isRecord(query) && Object.keys(query).every((field) => fields.includes(field)),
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
  return { text, mode, limit, maxChars, continuation: continuationFlag(query) }
}

function cite(item: KnowledgeRecord) {
  const { id, kind, source, origin, line, digest, version, validFrom, validTo, claim, review } =
    item
  return { id, kind, source, origin, line, digest, version, validFrom, validTo, claim, review }
}

/** Keep a compact caution inside the character budget even if the review itself is omitted. */
function cautions(view: KnowledgeView) {
  const challenges = refutationsOf(view)
  const uncertain = hiddenBlockOf(view)
  return (item: KnowledgeRecord) => {
    const { direct, indirect } = challenges(item)
    return {
      ...(direct.length > 0 && { disputedBy: direct.length }),
      ...(indirect.length > 0 && { disputedDerivatives: indirect.length }),
      ...(uncertain(item) && { authorityIncomplete: true }),
    }
  }
}

type Caution = ReturnType<typeof cautions>

function evidence(row: Ranked, caution: Caution, conflicts: ReturnType<typeof rank>['conflicts']) {
  const { item, proof, score, matched } = row
  const peers = conflicts.get(item.id)
  return {
    ...cite(item),
    ...caution(item),
    text: item.text,
    score,
    matched,
    ...(proof ? { via: { relation: proof.relation, ...cite(proof.record) } } : {}),
    ...peers,
  }
}

/** The relation states adjacency only. It does not establish that the line is a normative rule. */
function citeContinuation(item: KnowledgeRecord, caution: Caution) {
  return { relation: 'following-line' as const, ...cite(item), ...caution(item), text: item.text }
}

type Hit = ReturnType<typeof evidence> & { continuation?: ReturnType<typeof citeContinuation> }

export interface Omitted {
  inactive: number
  budget: number
  limit: number
  /** Continuations that did not fit. Present only when the option is enabled. */
  continuation?: number
}

/** Extend already selected hits in rank order and count the continuations that do not fit. */
function attachContinuations(
  items: KnowledgeRecord[],
  hits: Hit[],
  spare: number,
  caution: Caution,
) {
  const find = followingException(items, hits)
  let remaining = spare
  let skipped = 0
  for (const hit of hits) {
    const item = find(hit)
    if (!item) continue
    const continuation = citeContinuation(item, caution)
    // Inside the hit, one comma replaces the two braces of this standalone object.
    const cost = JSON.stringify({ continuation }).length - 1
    if (cost > remaining) {
      skipped++
      continue
    }
    hit.continuation = continuation
    remaining -= cost
  }
  return skipped
}

/** Search only a caller-authorized view. Context is the bounded payload, diagnostics stay outside it. */
export function searchKnowledge(view: KnowledgeView, query: KnowledgeQuery, task?: KnowledgeTask) {
  const { mode, text, limit, maxChars, continuation } = settings(query)
  const { organization, product, version, revision, asOf } = view
  const scope = { organization, product, version, revision, asOf }
  const { candidates, conflicts, warnings, inactive } = rank(view, text, mode)
  const caution = cautions(view)
  const hits: Hit[] = []
  const omitted: Omitted = { inactive, budget: 0, limit: 0 }
  let used = JSON.stringify({ ...scope, hits: [] }).length
  const selected = task ? forTask(candidates, task) : candidates
  for (const row of selected) {
    if (hits.length === limit) {
      omitted.limit++
      continue
    }
    const hit = evidence(row, caution, conflicts)
    const cost = JSON.stringify(hit).length + (hits.length ? 1 : 0)
    if (used + cost > maxChars) {
      omitted.budget++
      continue
    }
    hits.push(hit)
    used += cost
  }
  if (continuation)
    omitted.continuation = attachContinuations(view.items, hits, maxChars - used, caution)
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
