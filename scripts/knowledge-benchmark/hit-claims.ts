import { hiddenBlockOf, refutationsOf } from '../../src/context/knowledge/authority.js'
import type { KnowledgeRecord, KnowledgeView } from '../../src/context/knowledge/index.js'
import { valid } from '../../src/context/knowledge/merge.js'
import { arrayOf, isRecord, requireThat } from '../../src/core/shared/assertions.js'
import { inflector, mentions } from '../../src/modules/knowledge/inflection.js'
import {
  contentWords,
  declaration,
  expansions,
  glossaryEntry,
  matcher,
  normalize,
  searchable,
} from '../../src/modules/knowledge/language.js'
import { terminologyMatcher } from '../../src/modules/knowledge/terminology.js'

export const citedFields = [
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
export const evidenceFields = [...citedFields, 'text'] as const

const cautionFields = ['disputedBy', 'disputedDerivatives', 'authorityIncomplete'] as const
const viaFields = [...citedFields, 'relation']
const continuationFields = [...evidenceFields, ...cautionFields, 'relation']
const hitFields = [
  ...evidenceFields,
  ...cautionFields,
  'score',
  'matched',
  'via',
  'terms',
  'conflictCount',
  'conflicts',
  'continuation',
  'support',
]
const conflictSample = 5

type Fields = Record<string, unknown>

/** What the authorized view establishes, independently of the packet's own statements. */
interface Facts {
  /** Active records only, in the ID order of the producer. */
  records: KnowledgeRecord[]
  refutations: ReturnType<typeof refutationsOf>
  uncertain: ReturnType<typeof hiddenBlockOf>
  fold: (text: string) => string
  /** Supplied by the caller, never read from the packet. Undefined for legacy callers. */
  query: string | undefined
  /** Whether a delivered match can be a content word of the query. */
  asked: (word: string) => boolean
}

/** A glossary match is a direct result. All other proven relations lead to a related result. */
export function indirect(hit: Fields) {
  return isRecord(hit.via) && hit.via.relation !== 'equivalent'
}

function closed(item: unknown, fields: readonly string[]): asserts item is Fields {
  requireThat(
    isRecord(item) && Object.keys(item).every((key) => fields.includes(key)),
    'Unexpected citation field',
  )
}

function matchedWords(hit: Fields) {
  const { matched } = hit
  requireThat(
    arrayOf(matched, (entry): entry is string => typeof entry === 'string'),
    'Unsupported match',
  )
  return matched
}

/** Without a query, a match must at least be one normalized word that carries meaning. */
function askedBy(query: string | undefined) {
  if (query === undefined) return (word: string) => contentWords(normalize(word))[0] === word
  const words = new Set(contentWords(normalize(query)))
  return (word: string) => words.has(word)
}

/**
 * The producer also folds with its query, so the query joins the vocabulary. Without it, only the
 * delivered matches can stand in for its words.
 */
function factsOf(view: KnowledgeView, hits: Fields[], query: string | undefined): Facts {
  const records = view.items
    .filter((item) => !item.stale && item.version === view.version && valid(item, view.asOf))
    .sort((left, right) => (left.id < right.id ? -1 : 1))
  const words = query === undefined ? hits.flatMap(matchedWords) : [normalize(query)]
  return {
    records,
    refutations: refutationsOf(view),
    uncertain: hiddenBlockOf(view),
    fold: inflector([...records.map(searchable), ...words]),
    query,
    asked: askedBy(query),
  }
}

function opposed(left: KnowledgeRecord, right: KnowledgeRecord) {
  return (
    left.claim !== undefined &&
    right.claim?.key === left.claim.key &&
    right.claim.value !== left.claim.value
  )
}

/** Spellings that collapse during matching also contradict each other, as in the ranking. */
function disputesTerm(entry: KnowledgeRecord, other: KnowledgeRecord) {
  if (opposed(entry, other)) return true
  if (!entry.claim || !other.claim || !glossaryEntry(other)) return false
  return (
    normalize(entry.claim.key) === normalize(other.claim.key) &&
    normalize(entry.claim.value) !== normalize(other.claim.value)
  )
}

function usableTerm({ records, refutations, uncertain }: Facts, entry: KnowledgeRecord) {
  return (
    declaration(entry) !== undefined &&
    !refutations(entry).direct.length &&
    !uncertain(entry) &&
    !records.some((other) => disputesTerm(entry, other))
  )
}

function sides(entry: KnowledgeRecord) {
  const terms = declaration(entry)
  return terms ? [terms.first, terms.second] : []
}

/**
 * Resolve the declarations that lead from a query to a record, with the terminology rules enabled.
 * As in the producer, a literal synonym wins and may use only the declarations they accepted.
 */
function pathTo(facts: Facts, query: string, record: KnowledgeRecord) {
  const { records } = facts
  const contested = (entry: KnowledgeRecord) => !usableTerm(facts, entry)
  const { find, allowed } = terminologyMatcher(records, query, contested)
  const accepted = records.filter(({ id }) => allowed.has(id))
  const { alias } = matcher(query, expansions(accepted, normalize(query), new Set()))(record)
  return alias ? [alias.evidence] : (find(record)?.evidence ?? [])
}

/** The first of two declarations, or undefined for a single hop. The second must be the proof. */
function firstHop({ records }: Facts, { terms }: Fields, source: KnowledgeRecord) {
  if (terms === undefined) return undefined
  requireThat(Array.isArray(terms) && terms.length === 2, 'Unsupported relation')
  const first: unknown = terms[0]
  const last: unknown = terms[1]
  closed(first, citedFields)
  closed(last, citedFields)
  const entry = records.find(({ id }) => id === first.id)
  requireThat(entry && entry !== source && last.id === source.id, 'Unsupported relation')
  return entry
}

/**
 * The cited declarations must be the resolved path. Without a query, a side of the first of two
 * declarations stands in for it, which refuses any bridge that this origin alone cannot confirm.
 * A single declaration must then be usable and have a side that the text mentions.
 */
function equivalent(facts: Facts, hit: Fields, record: KnowledgeRecord, source: KnowledgeRecord) {
  const first = firstHop(facts, hit, source)
  const cited = first ? [first, source] : [source]
  const confirms = (query: string) => {
    const path = pathTo(facts, query, record)
    return path.length === cited.length && path.every(({ id }, index) => id === cited[index]?.id)
  }
  if (facts.query !== undefined) return confirms(facts.query)
  if (first) return sides(first).some(confirms)
  const body = facts.fold(searchable(record)).split(' ')
  return (
    usableTerm(facts, source) &&
    sides(source).some((side) => mentions(body, facts.fold(side).split(' ')))
  )
}

/** `derivedFrom` cites a parent of the hit and `referencedBy` cites a child of it. */
function linked(relation: unknown, record: KnowledgeRecord, source: KnowledgeRecord) {
  if (glossaryEntry(source)) return false
  switch (relation) {
    case 'derivedFrom':
      return record.derivedFrom?.includes(source.id) ?? false
    case 'referencedBy':
      return source.derivedFrom?.includes(record.id) ?? false
    case 'conflicts':
      return opposed(record, source)
    default:
      return false
  }
}

function verifyRelation(facts: Facts, hit: Fields, record: KnowledgeRecord) {
  const { via, terms, support } = hit
  requireThat(via !== undefined || terms === undefined, 'Unsupported relation')
  if (via === undefined) return
  closed(via, viaFields)
  const source = facts.records.find(({ id }) => id === via.id)
  requireThat(source && support === undefined, 'Unsupported relation')
  const proven =
    via.relation === 'equivalent'
      ? equivalent(facts, hit, record, source)
      : terms === undefined && linked(via.relation, record, source)
  requireThat(proven, 'Unsupported relation')
}

/** Only a direct match has words, so a related record cannot pass as one by dropping its proof. */
function verifyMatch({ fold, asked }: Facts, hit: Fields, record: KnowledgeRecord) {
  const { score, support, via } = hit
  const matched = matchedWords(hit)
  requireThat(new Set(matched).size === matched.length && matched.every(asked), 'Unsupported match')
  const body = new Set(fold(searchable(record)).split(' '))
  const added = support !== undefined
  const consistent = added || indirect(hit) ? !matched.length : matched.length > 0 || via
  requireThat(consistent && matched.every((word) => body.has(fold(word))), 'Unsupported match')
  requireThat(
    typeof score === 'number' && Number.isFinite(score) && (added ? score === 0 : score > 0),
    'Unsupported score',
  )
}

function verifyCautions({ refutations, uncertain }: Facts, item: Fields, record: KnowledgeRecord) {
  const { direct, indirect: citing } = refutations(record)
  requireThat(
    item.disputedBy === (direct.length || undefined) &&
      item.disputedDerivatives === (citing.length || undefined) &&
      item.authorityIncomplete === (uncertain(record) || undefined),
    'Unsupported caution',
  )
}

function verifyConflicts({ records }: Facts, hit: Fields, record: KnowledgeRecord) {
  const ids = records.filter((other) => opposed(record, other)).map(({ id }) => id)
  const sample = ids.length ? ids.sort().slice(0, conflictSample) : undefined
  requireThat(
    hit.conflictCount === (ids.length || undefined) &&
      JSON.stringify(hit.conflicts) === JSON.stringify(sample),
    'Unsupported conflict',
  )
}

/**
 * Check every statement that a hit adds to its citation. Identities must be resolved beforehand.
 * The packet omits the query, so only an independent `query` can prove whose words matched. The
 * ranking is not repeated: the size of a score and omitted matches stay unverified.
 */
export function verifyClaims(
  view: KnowledgeView,
  hits: unknown[],
  groups: KnowledgeRecord[][],
  query?: string,
) {
  const entries = hits.filter(isRecord)
  const facts = factsOf(view, entries, query)
  for (const [index, hit] of entries.entries()) {
    const [record, next] = groups[index] ?? []
    requireThat(record, 'Missing primary record')
    closed(hit, hitFields)
    verifyRelation(facts, hit, record)
    verifyMatch(facts, hit, record)
    verifyCautions(facts, hit, record)
    verifyConflicts(facts, hit, record)
    if (!next) continue
    closed(hit.continuation, continuationFields)
    requireThat(hit.continuation.relation === 'following-line', 'Unsupported relation')
    verifyCautions(facts, hit.continuation, next)
  }
}
