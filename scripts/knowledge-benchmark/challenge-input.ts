import { object, text } from '../../src/context/knowledge/validation.js'
import { isRecord, requireThat as check } from '../../src/core/shared/assertions.js'
import { normalize } from '../../src/modules/knowledge/language.js'
import type { Exercise } from './cases.js'

const categories = [
  'simple',
  'exception',
  'distributed',
  'definition',
  'conflict',
  'version',
  'synonym',
  'missing',
  'isolation',
] as const
type Category = (typeof categories)[number]

const outcomes = ['correct', 'defect', 'missing', 'conflict'] as const
const common = ['category', 'query', 'observed', 'lines', 'required', 'expected']
const roles: Partial<Record<Category, string[]>> = {
  distributed: ['split'],
  conflict: ['rivals', 'review'],
  version: ['expired'],
  synonym: ['glossary'],
  isolation: ['foreign'],
}

const maxExercises = 300
const maxLines = 200
const maxCorpusBytes = 128 * 1024

/** Optional fields that arrange the sources. Each belongs to a single category. */
interface Arrangement {
  /** Number of leading lines kept in the first source. */
  split?: number
  /** Lines whose source is no longer valid. */
  expired?: number[]
  /** Lines that assert different values for the same claim. */
  rivals?: number[]
  /** Rule, summary, approval and refutation of the summary on lines 1 to 4. */
  review?: true
  /** Local equivalences, stored apart from the ordinary lines. */
  glossary?: [string, string][]
  /** Lines that belong to another organization. */
  foreign?: string[]
}

/** One external synthetic exercise. The decision key must never be sent to the operator. */
export interface Challenge extends Exercise, Arrangement {
  category: Category
}

/** Declare one equivalence through the claim syntax that managed files already support. */
export function glossaryLine([term, meaning]: [string, string]) {
  return `@claim term:${term}=${meaning}`
}

function entries(value: unknown, limit: number) {
  check(
    Array.isArray(value) && value.length > 0 && value.length <= limit,
    'Expected a bounded, nonempty list',
  )
  const result: unknown[] = Array.from(value)
  return result
}

function phrase(value: unknown, limit: number) {
  const result = text(value, limit)
  check(
    result === result.trim() && result.isWellFormed() && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(result),
    'Expected one trimmed line of text',
  )
  return result
}

function corpus(value: unknown) {
  const lines = entries(value, maxLines).map((entry) => phrase(entry, 1000))
  check(new Set(lines).size === lines.length, 'Duplicate line')
  check(Buffer.byteLength(lines.join('\n')) <= maxCorpusBytes, 'Oversized lines')
  check(!lines.some((line) => line.startsWith('@claim')), 'Declare claims through their own field')
  return lines
}

function positions(value: unknown, count: number) {
  check(Array.isArray(value) && value.length <= count, 'Expected a list of line numbers')
  const source: unknown[] = Array.from(value)
  const numbers = source.map((entry) => {
    check(
      typeof entry === 'number' && Number.isSafeInteger(entry) && entry >= 1 && entry <= count,
      'Invalid line number',
    )
    return entry
  })
  check(new Set(numbers).size === numbers.length, 'Duplicate line number')
  return numbers.sort((left, right) => left - right)
}

function glossary(value: unknown) {
  const terms = new Set<string>()
  return entries(value, 50).map((entry) => {
    const parts = entries(entry, 2)
    check(parts.length === 2, 'Expected a glossary pair')
    const pair: [string, string] = [phrase(parts[0], 200), phrase(parts[1], 200)]
    const [term, meaning] = pair.map(normalize)
    check(term && meaning && term !== meaning, 'Expected two different terms')
    check(!pair[0].includes('='), 'Invalid glossary term')
    check(!terms.has(term), 'Duplicate glossary term')
    terms.add(term)
    // The complete declaration must survive redaction, not only its parts.
    text(glossaryLine(pair), 1000)
    return pair
  })
}

type Core = Pick<Challenge, 'lines' | 'required' | 'expected'>

function opposition(raw: Record<string, unknown>, core: Core): Arrangement {
  const { lines, required, expected } = core
  check(raw.review === undefined || typeof raw.review === 'boolean', 'Expected a boolean review')
  if (raw.review) {
    check(raw.rivals === undefined, 'A review cannot declare rivals')
    check(lines.length >= 4, 'A review needs four leading lines')
    check(required.length > 0, 'A review has visible evidence')
    return { review: true }
  }
  const rivals = positions(raw.rivals, lines.length)
  check(rivals.length >= 2, 'Expected at least two rivals')
  check(expected === 'conflict', 'Rivals require a conflict outcome')
  check(
    rivals.every((line) => required.includes(line)),
    'Rivals must be required evidence',
  )
  return { rivals }
}

function arrangement(category: Category, raw: Record<string, unknown>, core: Core): Arrangement {
  const { lines, required } = core
  switch (category) {
    case 'distributed': {
      const [split] = positions([raw.split], lines.length)
      check(split && split < lines.length, 'Both sources need at least one line')
      return { split }
    }
    case 'version': {
      const expired = positions(raw.expired, lines.length)
      check(expired.length, 'Expected at least one expired line')
      check(!expired.some((line) => required.includes(line)), 'An expired line cannot be required')
      return { expired }
    }
    case 'conflict':
      return opposition(raw, core)
    case 'synonym':
      return raw.glossary === undefined ? {} : { glossary: glossary(raw.glossary) }
    case 'isolation': {
      const foreign = corpus(raw.foreign)
      check(!foreign.some((line) => lines.includes(line)), 'A foreign line must be distinguishable')
      return { foreign }
    }
    default:
      return {}
  }
}

function challenge(input: unknown, id: string): Challenge {
  check(isRecord(input), 'Expected an object')
  const category = categories.find((name) => name === input.category)
  check(category, 'Unknown category')
  const raw = object(input, [...common, ...(roles[category] ?? [])])
  const expected = outcomes.find((name) => name === raw.expected)
  check(expected, 'Unknown outcome')
  const lines = corpus(raw.lines)
  const required = positions(raw.required, lines.length)
  check(
    (expected === 'missing') === (required.length === 0),
    'Only a missing outcome has no required line',
  )
  check(category !== 'missing' || expected === 'missing', 'Category requires a missing outcome')
  check(expected !== 'conflict' || category === 'conflict', 'Outcome requires a conflict category')
  const core = { lines, required, expected }
  return {
    id,
    category,
    query: phrase(raw.query, 2000),
    observed: phrase(raw.observed, 4000),
    ...core,
    ...arrangement(category, raw, core),
  }
}

/**
 * Validate external exercises and assign their IDs by position. Failures name the position and
 * never quote the input.
 */
export function parseChallenge(input: unknown): Challenge[] {
  const seen = new Set<string>()
  return entries(input, maxExercises).map((entry, index) => {
    try {
      const parsed = challenge(entry, 'X' + String(index + 1).padStart(3, '0'))
      const key = JSON.stringify([parsed.query, parsed.observed, parsed.lines])
      check(!seen.has(key), 'Duplicate exercise')
      seen.add(key)
      return parsed
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Invalid input'
      throw new Error(`Exercise ${index + 1}: ${reason}`, { cause: error })
    }
  })
}
