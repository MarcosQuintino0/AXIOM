import { createHash } from 'node:crypto'

/** Scope and question of one local search. Scope fields and sources are compared literally. */
export interface SearchRequest {
  organization: string
  product: string
  component: string
  version: string
  /** Free query text; it never influences which items are eligible. */
  text: string
  /** ISO 8601 instant or date at which validity windows are evaluated. */
  asOf: string
  /** Allowed item ids. The origin field is informational. */
  sources: readonly string[]
}

/** One knowledge item. `validTo` may be empty for an open window; `key` may be empty. */
export interface CorpusItem {
  id: string
  organization: string
  product: string
  component: string
  version: string
  text: string
  origin: string
  validFrom: string
  validTo: string
  key: string
  value: string
}

/** A corpus snapshot. Items are validated at runtime; malformed entries are excluded, never repaired. */
export interface SearchCorpus {
  revision: number
  revoked: readonly string[]
  items: readonly unknown[]
}

type ExclusionReason =
  | 'malformed'
  | 'revoked'
  | 'out-of-scope'
  | 'unauthorized-source'
  | 'invalid-validity'
  | 'not-yet-valid'
  | 'expired'
  | 'duplicate'
  | 'conflicting-duplicate'
  | 'conflict'

interface Exclusion {
  id: string
  reason: ExclusionReason
}

/** Authorized view of a corpus for one request scope. Never contains an excluded item. */
export interface SearchIndex {
  /** Changes whenever scope, date, sources, revision, revocations or eligible content change. */
  fingerprint: string
  /** Eligible items sorted by id. */
  items: readonly CorpusItem[]
  /** Exclusions sorted by id and reason. */
  excluded: readonly Exclusion[]
}

export interface Ranked {
  id: string
  score: number
}

interface View {
  items: CorpusItem[]
  excluded: Exclusion[]
}

const SCHEMA = 'mission-search/1'
const ITEM_FIELDS = [
  'id',
  'organization',
  'product',
  'component',
  'version',
  'text',
  'origin',
  'validFrom',
  'validTo',
  'key',
  'value',
] as const
const SCOPE_FIELDS = ['organization', 'product', 'component', 'version'] as const

function fail(message: string): never {
  throw new Error(message)
}

function compareText(left: string, right: string): number {
  if (left === right) return 0
  return left < right ? -1 : 1
}

function sortedUnique(values: readonly string[]): string[] {
  return [...new Set(values)].sort(compareText)
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string')
}

function instant(value: string): number | null {
  if (
    !/^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2}))?$/u.test(
      value,
    )
  )
    return null
  const day = value.slice(0, 10)
  const date = new Date(day)
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day) return null
  const ms = Date.parse(value)
  return Number.isNaN(ms) ? null : ms
}

function assertRequest(request: SearchRequest): number {
  for (const field of [...SCOPE_FIELDS, 'text', 'asOf'] as const) {
    if (typeof request[field] !== 'string') fail(`Request field ${field} must be a string`)
  }
  for (const field of SCOPE_FIELDS) {
    if (request[field].trim() === '') fail(`Request field ${field} must not be empty`)
  }
  if (!isStringArray(request.sources)) fail('Request sources must be a list of strings')
  const asOf = instant(request.asOf)
  return asOf ?? fail('Request asOf must be a valid date')
}

function assertCorpus(corpus: SearchCorpus): void {
  if (!Number.isSafeInteger(corpus.revision) || corpus.revision < 0) {
    fail('Corpus revision must be a non-negative integer')
  }
  if (!isStringArray(corpus.revoked)) fail('Corpus revoked must be a list of strings')
  if (!Array.isArray(corpus.items)) fail('Corpus items must be a list')
}

/** Copies only the known fields, so extra properties in the data can never grant anything. */
function parseItem(raw: unknown): CorpusItem | null {
  if (typeof raw !== 'object' || raw === null) return null
  const source = new Map<string, unknown>(Object.entries(raw))
  if (!ITEM_FIELDS.every((field) => typeof source.get(field) === 'string')) return null
  const read = (field: (typeof ITEM_FIELDS)[number]) => String(source.get(field))
  const item: CorpusItem = {
    id: read('id'),
    organization: read('organization'),
    product: read('product'),
    component: read('component'),
    version: read('version'),
    text: read('text'),
    origin: read('origin'),
    validFrom: read('validFrom'),
    validTo: read('validTo'),
    key: read('key'),
    value: read('value'),
  }
  return [item.id, item.origin, item.text].every((value) => value.trim() !== '') ? item : null
}

function rawId(raw: unknown, index: number): string {
  if (typeof raw === 'object' && raw !== null) {
    const id: unknown = new Map(Object.entries(raw)).get('id')
    if (typeof id === 'string' && id.trim() !== '') return id
  }
  return `#${index}`
}

function validityReason(item: CorpusItem, asOf: number): ExclusionReason | null {
  const from = instant(item.validFrom)
  const to = item.validTo.trim() === '' ? Number.POSITIVE_INFINITY : instant(item.validTo)
  if (from === null || to === null || to <= from) return 'invalid-validity'
  if (asOf < from) return 'not-yet-valid'
  return asOf >= to ? 'expired' : null
}

function filterReason(
  item: CorpusItem,
  request: SearchRequest,
  asOf: number,
  revoked: ReadonlySet<string>,
): ExclusionReason | null {
  if (revoked.has(item.id)) return 'revoked'
  if (SCOPE_FIELDS.some((field) => item[field] !== request[field])) return 'out-of-scope'
  if (!request.sources.includes(item.id)) return 'unauthorized-source'
  return validityReason(item, asOf)
}

function groupBy(items: readonly CorpusItem[], keyOf: (item: CorpusItem) => string) {
  const groups = new Map<string, CorpusItem[]>()
  for (const item of items) {
    const key = keyOf(item)
    groups.set(key, [...(groups.get(key) ?? []), item])
  }
  return groups
}

function contentOf(item: CorpusItem): string {
  return JSON.stringify(ITEM_FIELDS.map((field) => item[field]))
}

/** Identical copies collapse into one; copies that disagree are all dropped. */
function collapseDuplicates(items: readonly CorpusItem[], view: View): CorpusItem[] {
  const kept: CorpusItem[] = []
  for (const [id, group] of groupBy(items, (item) => item.id)) {
    const [first] = group
    if (first === undefined) continue
    const identical = new Set(group.map(contentOf)).size === 1
    const reason: ExclusionReason = identical ? 'duplicate' : 'conflicting-duplicate'
    if (identical) kept.push(first)
    const dropped = identical ? group.length - 1 : group.length
    for (let i = 0; i < dropped; i += 1) view.excluded.push({ id, reason })
  }
  return kept
}

function normalizeKey(key: string): string {
  return key.trim().toLowerCase()
}

/** Keys ignore case. Trimmed values are case-sensitive. Every item whose key has more than one distinct value is dropped, wherever it would rank. */
function dropConflicts(items: readonly CorpusItem[], view: View): CorpusItem[] {
  const keyed = groupBy(
    items.filter((item) => normalizeKey(item.key) !== ''),
    (item) => normalizeKey(item.key),
  )
  const conflicting = new Set<string>()
  for (const group of keyed.values()) {
    if (new Set(group.map((item) => item.value.trim())).size > 1) {
      for (const item of group) conflicting.add(item.id)
    }
  }
  for (const id of conflicting) view.excluded.push({ id, reason: 'conflict' })
  return items.filter((item) => !conflicting.has(item.id))
}

function authorizedView(request: SearchRequest, corpus: SearchCorpus, asOf: number): View {
  const view: View = { items: [], excluded: [] }
  const revoked = new Set(corpus.revoked)
  const passing: CorpusItem[] = []
  corpus.items.forEach((raw, index) => {
    const item = parseItem(raw)
    const reason = item === null ? 'malformed' : filterReason(item, request, asOf, revoked)
    if (item !== null && reason === null) passing.push(item)
    else view.excluded.push({ id: item?.id ?? rawId(raw, index), reason: reason ?? 'malformed' })
  })
  view.items = dropConflicts(collapseDuplicates(passing, view), view)
  view.items.sort((a, b) => compareText(a.id, b.id))
  view.excluded.sort((a, b) => compareText(a.id, b.id) || compareText(a.reason, b.reason))
  return view
}

function fingerprintOf(request: SearchRequest, corpus: SearchCorpus, view: View, asOf: number) {
  const payload = {
    schema: SCHEMA,
    scope: SCOPE_FIELDS.map((field) => request[field]),
    asOf: new Date(asOf).toISOString(),
    sources: sortedUnique(request.sources),
    revision: corpus.revision,
    revoked: sortedUnique(corpus.revoked),
    items: view.items.map(contentOf),
  }
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex')
}

/** Build the authorized view of `corpus` for `request`.
 * Every filter (scope, source, validity, revocation, duplicates, key conflicts) runs before
 * any scoring, so ranking can only ever see eligible items. Item text is treated as data and
 * never changes eligibility. Throws when the request or the corpus envelope is invalid.
 */
export function buildIndex(request: SearchRequest, corpus: SearchCorpus): SearchIndex {
  const asOf = assertRequest(request)
  assertCorpus(corpus)
  const view = authorizedView(request, corpus, asOf)
  return {
    fingerprint: fingerprintOf(request, corpus, view, asOf),
    items: view.items,
    excluded: view.excluded,
  }
}

interface Clause {
  terms: string[]
  weight: number
  phrase: boolean
}

interface Doc {
  id: string
  terms: string[]
  counts: Map<string, number>
}

const K1 = 1.2
const B = 0.75
const PHRASE_BONUS = 1
const ID_BONUS = 1000
const MAX_WEIGHT = 10
const PRECISION = 1e9
const CLAUSE = /"([^"]*)"(?:\^(\d+(?:\.\d+)?))?|([^\s"]+?)(?:\^(\d+(?:\.\d+)?))?(?=\s|"|$)/g
const ID_TRIM = /^[\s"'`([{<,;:.!?]+|[\s"'`)\]}>,;:.!?]+$/g

const STOPWORDS = new Set(
  (
    'a ao aos as ate com como da das de dela dele do dos e ela ele em entre era essa esse esta ' +
    'este eu foi ha isso isto ja lhe mais mas me mesmo na nas nem no nos o os ou para pela ' +
    'pelas pelo pelos por qual quando que quem se sem ser seu seus sua suas tambem te tem ' +
    'um uma umas uns voce'
  ).split(' '),
)

const PLURALS: readonly (readonly [string, string])[] = [
  ['oes', 'ao'],
  ['aes', 'ao'],
  ['ais', 'al'],
  ['eis', 'el'],
  ['ois', 'ol'],
  ['res', 'r'],
  ['zes', 'z'],
  ['ses', 's'],
  ['ns', 'm'],
  ['s', ''],
]

function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
}

function stem(token: string): string {
  if (token.length <= 3 || /\d/.test(token)) return token
  const rule = PLURALS.find(([suffix]) => token.endsWith(suffix))
  return rule === undefined ? token : token.slice(0, -rule[0].length) + rule[1]
}

/** Folded, stemmed tokens without stopwords. */
function tokenize(text: string): string[] {
  return fold(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token !== '' && !STOPWORDS.has(token))
    .map(stem)
}

function weightOf(raw: string | undefined): number {
  if (raw === undefined) return 1
  return Math.min(MAX_WEIGHT, Math.max(0, Number(raw)))
}

/** `"exact phrase"^2 term^3 plain` → weighted clauses; repeated terms keep the highest weight. */
function parseQuery(query: string): Clause[] {
  const clauses = new Map<string, Clause>()
  for (const match of query.matchAll(CLAUSE)) {
    const phrase = match[1] !== undefined
    const terms = tokenize(match[1] ?? match[3] ?? '')
    const weight = weightOf(match[2] ?? match[4])
    if (terms.length === 0 || weight === 0) continue
    const clause: Clause = { terms, weight, phrase: phrase && terms.length > 1 }
    const key = `${clause.phrase ? 'p' : 't'}:${terms.join(' ')}`
    const previous = clauses.get(key)
    if (previous === undefined || previous.weight < weight) clauses.set(key, clause)
  }
  return [...clauses.values()]
}

function literalIds(query: string): Set<string> {
  return new Set(query.split(/\s+/).map((part) => part.replace(ID_TRIM, '').split('^')[0] ?? ''))
}

function docOf(item: CorpusItem): Doc {
  const terms = tokenize(`${item.text} ${item.key} ${item.value}`)
  const counts = new Map<string, number>()
  for (const term of terms) counts.set(term, (counts.get(term) ?? 0) + 1)
  return { id: item.id, terms, counts }
}

function containsPhrase(terms: readonly string[], phrase: readonly string[]): boolean {
  const last = terms.length - phrase.length
  for (let start = 0; start <= last; start += 1) {
    if (phrase.every((term, offset) => terms[start + offset] === term)) return true
  }
  return false
}

function idfTable(docs: readonly Doc[]): Map<string, number> {
  const df = new Map<string, number>()
  for (const doc of docs) {
    for (const term of doc.counts.keys()) df.set(term, (df.get(term) ?? 0) + 1)
  }
  const count = docs.length
  return new Map([...df].map(([term, f]) => [term, Math.log(1 + (count - f + 0.5) / (f + 0.5))]))
}

function bm25(doc: Doc, terms: readonly string[], idf: Map<string, number>, avg: number): number {
  const norm = K1 * (1 - B + (B * doc.terms.length) / (avg || 1))
  let total = 0
  for (const term of terms) {
    const tf = doc.counts.get(term) ?? 0
    if (tf > 0) total += (idf.get(term) ?? 0) * ((tf * (K1 + 1)) / (tf + norm))
  }
  return total
}

function scoreDoc(doc: Doc, clauses: readonly Clause[], idf: Map<string, number>, avg: number) {
  let total = 0
  for (const clause of clauses) {
    const base = bm25(doc, clause.terms, idf, avg)
    const bonus = clause.phrase && containsPhrase(doc.terms, clause.terms) ? PHRASE_BONUS : 0
    total += clause.weight * (base + (base > 0 ? bonus * clause.terms.length : 0))
  }
  return total
}

/** Rank eligible items for `query` with BM25 over text, key and value.
 * Diacritics and case are folded, Portuguese stopwords dropped and plurals reduced.
 * A query token equal to an item id ranks that item first. `"phrase"` adds a contiguity
 * bonus and `^n` (0..10) weights a term or phrase. Only positive scores are returned,
 * ordered by score and then by id. Throws when two items share an id.
 */
export function lexical(query: string, items: readonly CorpusItem[]): Ranked[] {
  if (new Set(items.map((item) => item.id)).size !== items.length) fail('Duplicate item id')
  const docs = items.map(docOf)
  const idf = idfTable(docs)
  const avg = docs.reduce((sum, doc) => sum + doc.terms.length, 0) / (docs.length || 1)
  const clauses = parseQuery(query)
  const ids = literalIds(query)
  return docs
    .map((doc) => {
      const literal = ids.has(doc.id) && !STOPWORDS.has(doc.id.toLowerCase()) ? ID_BONUS : 0
      const score = literal + scoreDoc(doc, clauses, idf, avg)
      return { id: doc.id, score: Math.round(score * PRECISION) / PRECISION }
    })
    .filter((ranked) => ranked.score > 0)
    .sort((a, b) => b.score - a.score || compareText(a.id, b.id))
}
