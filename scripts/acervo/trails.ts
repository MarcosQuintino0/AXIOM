import { hiddenBlockOf } from '../../src/context/knowledge/authority.js'
import type { KnowledgeRecord, KnowledgeView } from '../../src/context/knowledge/index.js'
import { valid } from '../../src/context/knowledge/merge.js'
import { requireThat } from '../../src/core/shared/assertions.js'
import { inflector } from '../../src/modules/knowledge/inflection.js'
import { normalize } from '../../src/modules/knowledge/language.js'
import { taskContext } from '../../src/modules/knowledge/task.js'
import { discriminative, type Fold, noveltyOf, type TermKind, termsOf } from './trails-terms.js'

type Collection = KnowledgeView & { excluded?: string[] }
interface TrailLimits {
  primaryLimit?: number
  maxChars?: number
  totalLimit?: number
}
type Hit = ReturnType<typeof taskContext>['hits'][number]
interface SharedTerm {
  key: string
  kind: TermKind
  weight: number
}
interface Link {
  item: KnowledgeRecord
  anchor: string
  shared: SharedTerm[]
  score: number
}
interface Anchor {
  item: KnowledgeRecord
  strength: number
}

const weights = { identifier: 3, phrase: 2, word: 1 }
const pilots = { continuation: true, definitions: true, reviews: true, terminology: true }
const maxAnchors = 5
const maxCandidates = 100
const maxPerSource = 2
const sharedSample = 3

/** Keep only current statements that need no caveat, because a trail cannot express one. */
function dependable(view: Collection) {
  const blocked = hiddenBlockOf(view)
  const pending = new Set([...view.gaps.map(({ source }) => source), ...(view.excluded ?? [])])
  const contested = new Set(view.conflicts.flatMap(({ ids }) => ids))
  for (const { kind, review, derivedFrom } of view.items) {
    if (kind !== 'decision' && !review) continue
    for (const { id } of review?.references ?? []) contested.add(id)
    for (const id of derivedFrom ?? []) contested.add(id)
  }
  return view.items.filter((item) => {
    const current = !item.stale && item.version === view.version && valid(item, view.asOf)
    const judged = item.kind === 'decision' || item.review || item.claim || item.derivedFrom?.length
    return (
      current && !judged && !pending.has(item.source) && !contested.has(item.id) && !blocked(item)
    )
  })
}

/** Start only from strong direct matches, so a weak hit or a neighbor never opens a trail. */
function anchorsOf(hits: Hit[], records: KnowledgeRecord[]): Anchor[] {
  const byId = new Map(records.map((item) => [item.id, item]))
  const best = Math.max(0, ...hits.map(({ score }) => score))
  return hits
    .flatMap(({ id, score, support, via }) => {
      const item = byId.get(id)
      const direct = !support && (!via || via.relation === 'equivalent')
      return item && direct && score > 0 && score >= best / 2
        ? [{ item, strength: score / best }]
        : []
    })
    .slice(0, maxAnchors)
}

function postings(records: KnowledgeRecord[], wanted: ReadonlySet<string>, fold: Fold) {
  const index = new Map<string, KnowledgeRecord[]>()
  for (const item of records) {
    for (const key of termsOf(item.text, fold).keys()) {
      if (!wanted.has(key)) continue
      const found = index.get(key)
      if (found) found.push(item)
      else index.set(key, [item])
    }
  }
  return index
}

/** One shared word is often a coincidence. A phrase, an identifier or two rare words are not. */
function convincing({ shared }: Link) {
  return shared.length > 1 || shared.some(({ kind }) => kind !== 'word')
}

function linksFrom(
  { item: anchor, strength }: Anchor,
  terms: ReadonlyMap<string, TermKind>,
  index: ReadonlyMap<string, KnowledgeRecord[]>,
  total: number,
) {
  const links = new Map<string, Link>()
  for (const [key, kind] of terms) {
    const records = index.get(key) ?? []
    if (!discriminative(kind, records.length, total)) continue
    const weight = weights[kind] * Math.log(1 + total / records.length)
    for (const item of records) {
      if (item.source === anchor.source) continue
      const link = links.get(item.id) ?? { item, anchor: anchor.id, shared: [], score: 0 }
      link.shared.push({ key, kind, weight })
      links.set(item.id, link)
    }
  }
  return [...links.values()].filter(convincing).map((link) => {
    // Only the strongest terms count, so a long line does not win by accumulation.
    const shared = link.shared.sort((a, b) => b.weight - a.weight).slice(0, sharedSample)
    return { ...link, shared, score: strength * shared.reduce((sum, term) => sum + term.weight, 0) }
  })
}

/** Follow one hop from the delivered evidence, never from another trail. */
function findLinks(records: KnowledgeRecord[], anchors: Anchor[], question: string) {
  const fold = inflector(records.map(({ text }) => normalize(text)))
  const novel = noveltyOf(question, fold)
  const starts = anchors.map((anchor) => ({
    anchor,
    terms: new Map([...termsOf(anchor.item.text, fold)].filter(([key, kind]) => novel(key, kind))),
  }))
  const wanted = new Set(starts.flatMap(({ terms }) => [...terms.keys()]))
  const index = postings(records, wanted, fold)
  const best = new Map<string, Link>()
  for (const { anchor, terms } of starts)
    for (const link of linksFrom(anchor, terms, index, records.length))
      if (link.score > (best.get(link.item.id)?.score ?? 0)) best.set(link.item.id, link)
  return [...best.values()]
}

/** Drop repeated or much weaker links, then offer new sources and one line per source first. */
function select(links: Link[], hits: Hit[]) {
  const delivered = hits.flatMap((hit) => (hit.continuation ? [hit, hit.continuation] : [hit]))
  const ids = new Set(delivered.map(({ id }) => id))
  const texts = new Set(delivered.map(({ text }) => normalize(text)))
  const sources = new Set(delivered.map(({ source }) => source))
  const fresh = links.filter(({ item }) => !ids.has(item.id) && !texts.has(normalize(item.text)))
  const top = fresh.reduce((score, link) => Math.max(score, link.score), 0)
  const known = ({ item }: Link) => Number(sources.has(item.source))
  const ordered = fresh
    .filter(({ score }) => score >= top / 2)
    .sort(
      (left, right) =>
        known(left) - known(right) ||
        right.score - left.score ||
        (left.item.id < right.item.id ? -1 : 1),
    )
  const rounds: Link[][] = Array.from({ length: maxPerSource }, () => [])
  const used = new Map<string, number>()
  for (const link of ordered) {
    const text = normalize(link.item.text)
    const round = used.get(link.item.source) ?? 0
    if (round >= maxPerSource || texts.has(text)) continue
    texts.add(text)
    used.set(link.item.source, round + 1)
    rounds[round]?.push(link)
  }
  return rounds.flat().slice(0, maxCandidates)
}

function present({ item, anchor, shared }: Link) {
  const { id, source, line, digest, kind, text, validFrom, validTo } = item
  const terms = shared.map(({ key }) => key)
  const role = 'clue' as const
  return { id, source, line, digest, kind, text, validFrom, validTo, role, anchor, shared: terms }
}

/**
 * Return the ordinary context untouched, followed by optional clues from other sources. A clue
 * shares rare terms with a delivered hit, which `anchor` names. It is a place to look, never a
 * reference, and it does not confirm the hit. Both parts share one character budget. An empty
 * list does not prove that no related document exists.
 */
export function trails(
  view: Collection,
  text: string,
  { primaryLimit = 5, maxChars = 6000, totalLimit = 10 }: TrailLimits = {},
) {
  const primary = taskContext(view, 'investigate', {
    text,
    limit: primaryLimit,
    maxChars,
    ...pilots,
  })
  requireThat(
    Number.isSafeInteger(totalLimit) && totalLimit >= primaryLimit && totalLimit <= 100,
    'Expected a total limit between the primary limit and 100',
  )
  const { hits, usedChars } = primary
  let extras: ReturnType<typeof present>[] = []
  const result = () => ({
    primary,
    extras,
    usedChars: usedChars + (extras.length ? JSON.stringify(extras).length : 0),
  })
  if (hits.length >= totalLimit) return result()
  const records = dependable(view)
  const anchors = anchorsOf(hits, records)
  if (!anchors.length) return result()
  for (const link of select(findLinks(records, anchors, text), hits)) {
    if (hits.length + extras.length >= totalLimit) break
    const next = [...extras, present(link)]
    if (usedChars + JSON.stringify(next).length <= maxChars) extras = next
  }
  return result()
}
