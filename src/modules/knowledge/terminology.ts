import type { KnowledgeRecord } from '../../context/knowledge/index.js'
import { inflector, matchEnd, mentions } from './inflection.js'
import { contentWords, declaration, normalize, searchable } from './language.js'

/** Beyond this many direct synonyms, a term is too broad to justify a second hop. */
const maximumBranches = 4
const inflectedWeight = 0.9
const hopWeights = { direct: 0.75, bridged: 0.5 }
const overlapWeight = 0.2

type Fold = (text: string) => string

interface Glossary {
  /** Usable synonyms only. Contested and ambiguous terms are absent. */
  neighbors: Map<string, Map<string, KnowledgeRecord>>
  /** Every declared term, including unusable ones, which still delimit the words of a query. */
  declared: Set<string>
}

interface Occurrence {
  start: number
  end: number
  /** Words in the term itself, without articles inserted by the text. */
  size: number
}

interface Path {
  term: string
  words: string[]
  /** One or two declarations, ordered from the query to the cited text. */
  evidence: KnowledgeRecord[]
}

export interface TerminologyMatch {
  score: number
  matched: string[]
  /** Present only when declared terminology, rather than the words themselves, sets the score. */
  evidence?: KnowledgeRecord[]
}

function foldedDeclarations(records: KnowledgeRecord[], fold: Fold) {
  return records.flatMap((item) => {
    const entry = declaration(item)
    if (!entry) return []
    const first = fold(entry.first)
    const second = fold(entry.second)
    const usable = contentWords(first).length > 0 && contentWords(second).length > 0
    return usable && first !== second ? [{ evidence: item, first, second }] : []
  })
}

function buildGlossary(
  records: KnowledgeRecord[],
  fold: Fold,
  contested: (item: KnowledgeRecord) => boolean,
): Glossary {
  const entries = foldedDeclarations(records, fold)
  const meanings = new Map<string, string>()
  const uncertain = new Set<string>()
  for (const { evidence, first, second } of entries) {
    if (contested(evidence) || (meanings.get(first) ?? second) !== second) uncertain.add(first)
    meanings.set(first, second)
  }
  const neighbors: Glossary['neighbors'] = new Map()
  function link(from: string, to: string, evidence: KnowledgeRecord) {
    const terms = neighbors.get(from) ?? new Map<string, KnowledgeRecord>()
    if (!terms.has(to)) terms.set(to, evidence)
    neighbors.set(from, terms)
  }
  for (const { evidence, first, second } of entries) {
    if (uncertain.has(first) || uncertain.has(second)) continue
    link(first, second, evidence)
    link(second, first, evidence)
  }
  // Usable terms come first, so unusable declarations cannot reorder the paths.
  const sides = entries.flatMap(({ first, second }) => [first, second])
  return { neighbors, declared: new Set([...neighbors.keys(), ...sides]) }
}

function occurrences(text: string[], words: string[]): Occurrence[] {
  return text.flatMap((_, start) => {
    const end = matchEnd(text, words, start)
    return end === undefined ? [] : [{ start, end, size: words.length }]
  })
}

function covers(outer: Occurrence, inner: Occurrence) {
  if (outer.start > inner.start || outer.end < inner.end) return false
  return outer.end - outer.start > inner.end - inner.start || outer.size > inner.size
}

/**
 * Expand a term only where no longer declared term covers it. "nota fiscal" does not expand "nota",
 * even when its own declaration is unusable, but a separate "nota" in the same query still expands.
 */
function mentionedTerms({ neighbors, declared }: Glossary, text: string[]) {
  const found = [...declared]
    .map((term) => ({ term, places: occurrences(text, term.split(' ')) }))
    .filter(({ places }) => places.length > 0)
  const all = found.flatMap(({ places }) => places)
  const origins = found.filter(
    ({ term, places }) =>
      neighbors.has(term) && places.some((place) => !all.some((other) => covers(other, place))),
  )
  return { seen: new Set(found.map(({ term }) => term)), origins: origins.map(({ term }) => term) }
}

/** A bridge must join exactly two terms. More neighbors would make the continuation a guess. */
function secondHop({ neighbors }: Glossary, origin: string, bridge: string) {
  const terms = neighbors.get(bridge)
  return terms?.size === 2 ? [...terms].find(([term]) => term !== origin) : undefined
}

function findPaths(glossary: Glossary, text: string[]) {
  const { seen, origins } = mentionedTerms(glossary, text)
  const direct: Path[] = []
  const bridges: { origin: string; path: Path }[] = []
  for (const origin of origins) {
    const terms = glossary.neighbors.get(origin) ?? new Map<string, KnowledgeRecord>()
    for (const [term, evidence] of terms) {
      if (seen.has(term)) continue
      seen.add(term)
      const path = { term, words: term.split(' '), evidence: [evidence] }
      direct.push(path)
      if (terms.size <= maximumBranches) bridges.push({ origin, path })
    }
  }
  const bridged: Path[] = []
  // Collect every direct synonym first, so a cycle cannot return as a longer path.
  for (const { origin, path } of bridges) {
    const next = secondHop(glossary, origin, path.term)
    if (!next || seen.has(next[0])) continue
    seen.add(next[0])
    const [term, evidence] = next
    bridged.push({ term, words: term.split(' '), evidence: [...path.evidence, evidence] })
  }
  return [...direct, ...bridged]
}

/**
 * Prepare inflected matches and declared synonyms, up to two hops, over valid authorized records.
 * Every score stays below 1, the score of a complete literal match, unless the match is literal.
 */
export function terminologyMatcher(
  records: KnowledgeRecord[],
  text: string,
  contested: (item: KnowledgeRecord) => boolean,
) {
  const phrase = normalize(text)
  const bodies = new Map(records.map((item) => [item.id, searchable(item)]))
  const fold = inflector([phrase, ...bodies.values()])
  const paths = findPaths(buildGlossary(records, fold, contested), fold(phrase).split(' '))
  const terms = [...new Set(contentWords(phrase))]
  const find = (item: KnowledgeRecord): TerminologyMatch | undefined => {
    const body = bodies.get(item.id)
    if (!body || !terms.length) return undefined
    const folded = fold(body).split(' ')
    const literalWords = new Set(body.split(' '))
    const foldedWords = new Set(folded)
    const matched = terms.filter((term) => foldedWords.has(fold(term)))
    const literal = terms.filter((term) => literalWords.has(term)).length
    const overlap = (literal + (matched.length - literal) * inflectedWeight) / terms.length
    const path = paths.find(({ words }) => mentions(folded, words))
    if (path) {
      const base = path.evidence.length > 1 ? hopWeights.bridged : hopWeights.direct
      const score = base + overlap * overlapWeight
      if (score > overlap) return { score, matched, evidence: path.evidence }
    }
    return overlap > 0 ? { score: overlap, matched } : undefined
  }
  const allowed = new Set(
    paths
      .filter((path) => path.evidence.length === 1)
      .flatMap((path) => path.evidence.map((item) => item.id)),
  )
  return { find, allowed }
}
