import { words } from '../../context/sources.js'
import { compareText } from './engine/delivery.js'

/** One word of a text. Compounds keep their joined form next to their parts. */
export interface Concept {
  whole: string
  parts: string[]
}

export interface SearchDocument<T> {
  id: string
  text: string
  value: T
}

export interface SearchHit<T> {
  value: T
  score: number
  /** Number of query concepts found, fully or partially, in the document. */
  matched: number
}

/** Matches far below the best one share only incidental vocabulary with the query. */
const minimumShare = 0.4

/** Shorter fragments start or end too many unrelated words. */
const minimumFragment = 4

/** Function words that the shared tokenizer keeps because of its broader use. */
const connectors = new Set(
  (
    'ao aos as da de do em eu foi ha ja la me na no onde os ou qual quais quem sao se sem ser seu so um ' +
    'an are as at be by can do does has have how if in is it its my not of on or to was we what when where which who'
  ).split(' '),
)

/** Conflate regular Portuguese and English plurals. Both sides of a match use the same form. */
function stem(word: string) {
  if (word.length < 4) return word
  return word
    .replace(/oes$/, 'ao')
    .replace(/ais$/, 'al')
    .replace(/([^s])s$/, '$1')
    .replace(/e$/, '')
    .replace(/y$/, 'i')
    .replace(/m$/, 'n')
}

function conceptOf(chunk: string): Concept[] {
  const parts = words(chunk.replaceAll('_', ' '))
  const [first] = parts
  if (first === undefined || (parts.length === 1 && connectors.has(first))) return []
  const whole = stem(chunk.replace(/[-_]/g, '').toLowerCase())
  return [{ whole, parts: [...new Set(parts.map(stem))] }]
}

/** Split a text into distinct informative concepts, ignoring case, accents and regular plurals. */
export function conceptsOf(text: string): Concept[] {
  const plain = text.normalize('NFD').replace(/\p{M}/gu, '')
  const chunks = plain.match(/[\p{L}\p{N}]+(?:[-_][\p{L}\p{N}]+)*/gu) ?? []
  const concepts = chunks.flatMap(conceptOf)
  return [...new Map(concepts.map((concept) => [concept.whole, concept])).values()]
}

function tokensOf(text: string) {
  return new Set(conceptsOf(text).flatMap(({ whole, parts }) => [whole, ...parts]))
}

/** Compare equal words, or a word that starts or ends a longer one written without separators. */
function touches(first: string, second: string) {
  if (first === second) return true
  const [short, long] = first.length < second.length ? [first, second] : [second, first]
  return short.length >= minimumFragment && (long.startsWith(short) || long.endsWith(short))
}

/**
 * Count the query concepts with any literal contact in a text. This is looser than the ranking
 * and never changes it, so use it only to propose clues for review.
 */
export function literalContacts(topic: readonly Concept[], text: string) {
  const tokens = [...tokensOf(text)]
  return topic.filter(({ whole, parts }) =>
    [whole, ...parts].some((part) => tokens.some((token) => touches(part, token))),
  ).length
}

/** Rare terms weigh more. The weight stays positive even for a term present in every document. */
function weigher(documents: readonly ReadonlySet<string>[]) {
  const known = new Map<string, number>()
  return (token: string) => {
    const cached = known.get(token)
    if (cached !== undefined) return cached
    const frequency = documents.filter((tokens) => tokens.has(token)).length
    const weight = Math.log(1 + (documents.length - frequency + 0.5) / (frequency + 0.5))
    known.set(token, weight)
    return weight
  }
}

function conceptScore(
  { whole, parts }: Concept,
  tokens: ReadonlySet<string>,
  weight: (token: string) => number,
) {
  if (tokens.has(whole)) return weight(whole)
  const found = parts.filter((part) => tokens.has(part))
  if (found.length !== parts.length) return 0
  return found.reduce((sum, part) => sum + weight(part), 0) / parts.length
}

/**
 * Rank documents by the query concepts they contain. Results are deterministic: ties follow the
 * document ID. Weak hits are kept apart so that the caller can count them without showing them.
 */
export function searchTopic<T>(topic: readonly Concept[], documents: readonly SearchDocument<T>[]) {
  const indexed = documents.map((document) => ({ document, tokens: tokensOf(document.text) }))
  const weight = weigher(indexed.map(({ tokens }) => tokens))
  const found = new Set<Concept>()
  const hits = indexed
    .map(({ document, tokens }) => {
      const scores = topic.map((concept) => {
        const score = conceptScore(concept, tokens, weight)
        if (score > 0) found.add(concept)
        return score
      })
      return {
        id: document.id,
        value: document.value,
        score: scores.reduce((sum, score) => sum + score, 0),
        matched: scores.filter((score) => score > 0).length,
      }
    })
    .filter(({ score }) => score > 0)
    .sort((first, second) => second.score - first.score || compareText(first.id, second.id))
  const cutoff = (hits[0]?.score ?? 0) * minimumShare
  const strong: SearchHit<T>[] = hits.filter(({ score }) => score >= cutoff)
  const weak: SearchHit<T>[] = hits.filter(({ score }) => score < cutoff)
  return { strong, weak, unknownTerms: topic.length - found.size }
}
