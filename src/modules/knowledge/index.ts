import { hiddenBlockOf, refutationsOf } from '../../context/knowledge/authority.js'
import type { KnowledgeRecord, KnowledgeView } from '../../context/knowledge/index.js'
import { isRecord, requireThat } from '../../core/shared/assertions.js'
import { followingException } from './continuation.js'
import type { DefinitionGap } from './definitions.js'
import type { Omitted, SupportOmissions } from './diagnostics.js'
import { forTask, type KnowledgeTask } from './priority.js'
import { type Mode, rank, type Ranked } from './rank.js'
import { type Support, supportFor, type SupportOptions } from './support.js'

export interface KnowledgeQuery {
  text: string
  mode?: Mode
  limit?: number
  maxChars?: number
  /** Pilot: spend spare budget on the explicit exception right after a matched line. Default false. */
  continuation?: boolean
  /** Pilot: in hybrid mode, add definitions of terms used by matched lines. Default false. */
  definitions?: boolean
  /** Pilot: in hybrid mode, add missing refutations that target a delivered record. Default false. */
  reviews?: boolean
  /** Pilot: let ranking use its additional terminology rules. Default false. */
  terminology?: boolean
}

type Flag = 'continuation' | 'definitions' | 'reviews' | 'terminology'

const fields = [
  'text',
  'mode',
  'limit',
  'maxChars',
  'continuation',
  'definitions',
  'reviews',
  'terminology',
]

function enabled(query: KnowledgeQuery, name: Flag) {
  const { [name]: value = false } = query
  requireThat(typeof value === 'boolean', `Expected a boolean ${name} option`)
  return value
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
  return {
    text,
    mode,
    limit,
    maxChars,
    continuation: enabled(query, 'continuation'),
    definitions: enabled(query, 'definitions'),
    reviews: enabled(query, 'reviews'),
    terminology: enabled(query, 'terminology'),
  }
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
    ...(row.terms ? { terms: row.terms.map(cite) } : {}),
    ...peers,
  }
}

/** The relation states adjacency only. It does not establish that the line is a normative rule. */
function citeContinuation(item: KnowledgeRecord, caution: Caution) {
  return { relation: 'following-line' as const, ...cite(item), ...caution(item), text: item.text }
}

type Hit = ReturnType<typeof evidence> & {
  continuation?: ReturnType<typeof citeContinuation>
  /** Present only when the record was added for a delivered hit instead of matching the query. */
  support?: Pick<Support, 'relation' | 'anchor'>
}

interface Bounds {
  limit: number
  maxChars: number
  /** Characters taken by the serialized context before the new hits. */
  used: number
}

/** Append the rows that fit, in order, and return the IDs of the others by reason. */
function fill<Row extends { item: KnowledgeRecord }>(
  hits: Hit[],
  rows: Row[],
  present: (row: Row) => Hit,
  { limit, maxChars, used }: Bounds,
) {
  const skipped = { budget: new Set<string>(), limit: new Set<string>() }
  let size = used
  for (const row of rows) {
    if (hits.length === limit) {
      skipped.limit.add(row.item.id)
      continue
    }
    const hit = present(row)
    const cost = JSON.stringify(hit).length + (hits.length ? 1 : 0)
    if (size + cost > maxChars) {
      skipped.budget.add(row.item.id)
      continue
    }
    hits.push(hit)
    size += cost
  }
  return skipped
}

type Skipped = ReturnType<typeof fill>

/**
 * Add supporting records after the ranked hits. A ranked row that was skipped for its size may
 * return here in a smaller form, so its earlier omission is withdrawn instead of counted twice.
 */
function attachSupport(
  view: KnowledgeView,
  hits: Hit[],
  present: (row: Ranked) => Hit,
  bounds: Bounds & SupportOptions & { skipped: Skipped },
): SupportOmissions {
  const { skipped } = bounds
  const { rows, gaps } = supportFor(view, hits, bounds)
  const show = ({ item, relation, anchor }: Support): Hit => ({
    ...present({ item, score: 0, matched: [] }),
    support: { relation, anchor },
  })
  const missed = fill(hits, rows, show, bounds)
  const charged = (id: string) => skipped.budget.has(id) || skipped.limit.has(id)
  const uncounted = (ids: Iterable<string>) => [...ids].filter((id) => !charged(id)).length
  const terms = (reason: DefinitionGap['reason']) =>
    gaps.filter((gap) => gap.reason === reason && uncounted(gap.ids) > 0).length
  const ambiguous = terms('ambiguous')
  const withheld = terms('withheld')
  const support = {
    budget: uncounted(missed.budget),
    limit: uncounted(missed.limit),
    ...(ambiguous > 0 && { ambiguous }),
    ...(withheld > 0 && { withheld }),
  }
  for (const hit of hits) skipped.budget.delete(hit.id)
  return support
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
  const { mode, text, limit, maxChars, terminology, ...options } = settings(query)
  const { organization, product, version, revision, asOf } = view
  const scope = { organization, product, version, revision, asOf }
  const { candidates, conflicts, warnings, inactive, withheldTerms } = rank(
    view,
    text,
    mode,
    terminology,
  )
  const caution = cautions(view)
  const present = (row: Ranked): Hit => evidence(row, caution, conflicts)
  const hits: Hit[] = []
  const bounds = () => ({ limit, maxChars, used: JSON.stringify({ ...scope, hits }).length })
  const selected = task ? forTask(candidates, task) : candidates
  const skipped = fill(hits, selected, present, bounds())
  const extras: Pick<Omitted, 'continuation' | 'support'> = {}
  if (options.continuation)
    extras.continuation = attachContinuations(view.items, hits, maxChars - bounds().used, caution)
  if (mode === 'hybrid' && (options.definitions || options.reviews))
    extras.support = attachSupport(view, hits, present, { skipped, ...bounds(), ...options })
  const omitted: Omitted = {
    inactive,
    ...(withheldTerms && { withheldTerms }),
    budget: skipped.budget.size,
    limit: skipped.limit.size,
    ...extras,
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
