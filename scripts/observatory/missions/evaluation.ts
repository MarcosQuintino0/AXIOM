import { createHash } from 'node:crypto'

import {
  buildIndex,
  type CorpusItem,
  lexical,
  type Ranked,
  type SearchCorpus,
  type SearchIndex,
  type SearchRequest,
} from './search.js'

/** Ranks eligible items for a query. It sees only the query and copies of the items. */
export type RankAdapter = (query: string, items: readonly CorpusItem[]) => readonly Ranked[]

/** One evaluated question. `target` is read by the evaluator only and never reaches the adapter. */
export interface EvalCase {
  query: string
  /** Item that should answer the query, or `null` when abstaining is the right outcome. */
  target: string | null
}

type Reason = 'delivered' | 'unavailable' | 'stale-index' | 'low-confidence' | 'oversized'

type Reference = Pick<CorpusItem, 'id' | 'text'>

/** `references` are whole items in rank order, empty on abstention. `covered` tells whether the
 * target ranked within ten, whatever was delivered. The receipt describes `references` as
 * serialized for delivery.
 */
interface CaseResult {
  query: string
  target: string | null
  references: Reference[]
  covered: boolean
  receipt: { hash: string; bytes: number; reason: Reason }
}

/** Ratios are rounded to six decimals and are `null` without a denominator. `hitAt1` and
 * `hitAt3` divide by targeted cases, as does coverageAt10. Precision counts matching
 * excerpts over all excerpts sent, including those sent on negative cases.
 */
interface Metrics {
  cases: number
  delivered: number
  abstained: number
  abstentionRate: number | null
  hitAt1: number | null
  hitAt3: number | null
  coverageAt10: number | null
  globalPrecision: number | null
}

/** `fingerprint` comes from the rebuilt index; `stale` says the supplied one no longer matched. */
interface EvalReport {
  fingerprint: string
  stale: boolean
  results: CaseResult[]
  metrics: Metrics
}

export interface EvalInput {
  request: SearchRequest
  corpus: SearchCorpus
  /** A built or restored index, revalidated against `request` and `corpus` on every run. */
  index: SearchIndex
  cases: readonly EvalCase[]
  /** Synchronous; defaults to `lexical`. A throw or a non-list result means unavailable. */
  adapter?: RankAdapter
  /** Smallest score that counts as confident; defaults to 1. */
  minScore?: number
}

type RankedItem = Readonly<{ item: CorpusItem; score: number }>

interface Outcome {
  reason: Reason
  ranking: RankedItem[]
  references: Reference[]
}

interface Context {
  adapter: RankAdapter
  byId: ReadonlyMap<string, CorpusItem>
  minScore: number
}

const MAX_REFERENCES = 3
const MAX_BYTES = 2400
const COVERAGE_DEPTH = 10

function fail(message: string): never {
  throw new Error(message)
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function ratio(numerator: number, denominator: number): number | null {
  if (denominator === 0) return null
  return Math.round((numerator / denominator) * 1e6) / 1e6
}

function fieldsOf(entry: unknown): Map<string, unknown> {
  const isObject = typeof entry === 'object' && entry !== null
  return new Map<string, unknown>(isObject ? Object.entries(entry) : [])
}

function isCase(entry: unknown): boolean {
  const fields = fieldsOf(entry)
  const target = fields.get('target')
  return typeof fields.get('query') === 'string' && (target === null || typeof target === 'string')
}

function assertCases(cases: unknown): void {
  if (!Array.isArray(cases) || !cases.every(isCase)) fail('Each case needs a query and a target')
}

function toRanked(entry: unknown): Ranked | null {
  const fields = fieldsOf(entry)
  const id = fields.get('id')
  const score = fields.get('score')
  const valid = typeof id === 'string' && typeof score === 'number' && score > 0
  return valid && Number.isFinite(score) ? { id, score } : null
}

/** Runs the adapter on copies; `null` means it is unavailable. */
function runAdapter(context: Context, query: string): readonly unknown[] | null {
  try {
    const copies = [...context.byId.values()].map((item) => ({ ...item }))
    const output: unknown = context.adapter(query, copies)
    return Array.isArray(output) ? output : null
  } catch {
    return null
  }
}

/** Keeps eligible ids once with their best score, by descending score and then by id. */
function rankItems(raw: readonly unknown[], byId: ReadonlyMap<string, CorpusItem>): RankedItem[] {
  const best = new Map<string, RankedItem>()
  for (const entry of raw) {
    const ranked = toRanked(entry)
    const item = ranked === null ? undefined : byId.get(ranked.id)
    if (ranked === null || item === undefined) continue
    const seen = best.get(ranked.id)
    if (seen === undefined || ranked.score > seen.score) {
      best.set(ranked.id, { item, score: ranked.score })
    }
  }
  return [...best.values()].sort((a, b) => b.score - a.score || (a.item.id < b.item.id ? -1 : 1))
}

/** Takes whole items in rank order within both limits and stops at the first one that misfits. */
function pack(ranking: readonly RankedItem[]): Reference[] {
  const references: Reference[] = []

  for (const { item } of ranking) {
    if (references.length === MAX_REFERENCES) break
    if (references.some((ref) => ref.text === item.text)) continue
    references.push({ id: item.id, text: item.text })
    if (Buffer.byteLength(serialize(references)) > MAX_BYTES) {
      references.pop()
      break
    }
  }
  return references
}

function abstain(reason: Reason, ranking: RankedItem[] = []): Outcome {
  return { reason, ranking, references: [] }
}

function answer(context: Context, query: string): Outcome {
  const raw = runAdapter(context, query)
  if (raw === null) return abstain('unavailable')
  const ranking = rankItems(raw, context.byId)
  const confident = ranking.filter(({ score }) => score >= context.minScore)
  if (confident.length === 0) return abstain('low-confidence', ranking)
  const references = pack(confident)
  if (references.length === 0) return abstain('oversized', ranking)
  return { reason: 'delivered', ranking, references }
}

function serialize(refs: readonly Reference[]): string {
  return JSON.stringify(refs.map(({ id, text }) => [id, text]))
}

function resultOf(entry: EvalCase, outcome: Outcome): CaseResult {
  const body = serialize(outcome.references)
  const top = outcome.ranking.slice(0, COVERAGE_DEPTH)
  return {
    query: entry.query,
    target: entry.target,
    references: outcome.references,
    covered: entry.target !== null && top.some(({ item }) => item.id === entry.target),
    receipt: {
      hash: sha256(body),
      bytes: Buffer.byteLength(body, 'utf8'),
      reason: outcome.reason,
    },
  }
}

function hasTarget(result: CaseResult): boolean {
  return result.references.some((reference) => reference.id === result.target)
}

function firstIsTarget(result: CaseResult): boolean {
  return result.references[0]?.id === result.target
}

function count(results: readonly CaseResult[], test: (result: CaseResult) => boolean): number {
  return results.filter(test).length
}

function metricsOf(results: readonly CaseResult[]): Metrics {
  const delivered = results.filter((result) => result.receipt.reason === 'delivered')
  const targeted = results.filter((result) => result.target !== null)
  return {
    cases: results.length,
    delivered: delivered.length,
    abstained: results.length - delivered.length,
    abstentionRate: ratio(results.length - delivered.length, results.length),
    hitAt1: ratio(count(targeted, firstIsTarget), targeted.length),
    hitAt3: ratio(count(targeted, hasTarget), targeted.length),
    coverageAt10: ratio(
      count(targeted, (result) => result.covered),
      targeted.length,
    ),
    globalPrecision: ratio(
      count(targeted, hasTarget),
      delivered.reduce((sum, r) => sum + r.references.length, 0),
    ),
  }
}

/** Evaluate `cases` against the authorized view of `corpus` for `request`.
 * The supplied index is rebuilt and compared first; when obsolete, every case abstains and the
 * adapter is never called. Otherwise the adapter ranks each query from the query and copies of
 * the eligible items alone. Ranking is stable, repeated and unknown ids are dropped, and an
 * answer holds at most three whole references, each scoring `minScore` or more, within 2400
 * serialized UTF-8 bytes including ids. It abstains when the adapter is unavailable,
 * no item is confident or the best one
 * exceeds the limit. Throws when the request, the corpus or the cases are malformed.
 */
export function evaluate(input: EvalInput): EvalReport {
  assertCases(input.cases)
  if (input.minScore !== undefined && (!Number.isFinite(input.minScore) || input.minScore < 0))
    fail('Invalid threshold')
  const fresh = buildIndex(input.request, input.corpus)
  const stale = fresh.fingerprint !== input.index.fingerprint
  const context: Context = {
    adapter: input.adapter ?? lexical,
    byId: new Map(fresh.items.map((item) => [item.id, item])),
    minScore: input.minScore ?? 1,
  }
  const results = input.cases.map((entry) => {
    return resultOf(entry, stale ? abstain('stale-index') : answer(context, entry.query))
  })
  return { fingerprint: fresh.fingerprint, stale, results, metrics: metricsOf(results) }
}

const STUDY_SCOPE = {
  organization: 'study-org',
  product: 'study-product',
  component: 'study-component',
  version: '1.0',
}

function studyItem(id: string, text: string): CorpusItem {
  const open = { origin: 'study', validFrom: '2026-01-01', validTo: '', key: '', value: '' }
  return { id, ...STUDY_SCOPE, text, ...open }
}

/** Open study: one corpus, one request and two cases, all derived from `family`.
 * The fourth authorized source holds the answer to the hit case. A fifth, unauthorized item
 * is kept aside as the replacement for that source. The abstention asks about something no
 * item states, sharing only the family marker every item carries. Throws on an empty family.
 */
export function buildStudy(family: string): Pick<EvalInput, 'request' | 'corpus' | 'cases'> {
  if (typeof family !== 'string' || family.trim() === '') fail('Family must be a non-empty string')
  const tag = `x${sha256(family).slice(0, 8)}`
  const id = (suffix: string) => `${tag}-${suffix}`
  const items = [
    studyItem(id('a'), `${tag} invoice numbering restarts every January for each branch`),
    studyItem(id('b'), `${tag} support tickets escalate after two missed replies`),
    studyItem(id('c'), `${tag} shipping labels lapse when the carrier changes`),
    studyItem(id('hit'), `${tag} loyalty points expire after eighteen months without purchase`),
    studyItem(id('spare'), `${tag} loyalty points never expire for premium members`),
  ]
  return {
    request: {
      ...STUDY_SCOPE,
      text: 'open study',
      asOf: '2026-06-01',
      sources: ['a', 'b', 'c', 'hit'].map(id),
    },
    corpus: { revision: 1, revoked: [], items },
    cases: [
      { query: `${tag} loyalty points expire eighteen months`, target: id('hit') },
      { query: `${tag} chargeback arbitration`, target: null },
    ],
  }
}

/** Run the open study for `family`; meant for `node --import tsx --input-type=module -e`. */
export function studySearch(family: string): EvalReport & { family: string } {
  const { request, corpus, cases } = buildStudy(family)
  const index = buildIndex(request, corpus)
  return { family, ...evaluate({ request, corpus, index, cases }) }
}
