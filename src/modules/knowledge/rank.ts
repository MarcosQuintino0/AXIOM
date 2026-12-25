import { hiddenBlockOf, refutationsOf } from '../../context/knowledge/authority.js'
import type { KnowledgeRecord, KnowledgeView } from '../../context/knowledge/index.js'
import { expansions, glossaryEntry, matcher, normalize } from './language.js'
import { type TerminologyMatch, terminologyMatcher } from './terminology.js'

export type Mode = 'lexical' | 'hybrid'
interface Proof {
  relation: 'equivalent' | 'derivedFrom' | 'referencedBy' | 'conflicts'
  record: KnowledgeRecord
}
export interface Ranked {
  item: KnowledgeRecord
  score: number
  matched: string[]
  proof?: Proof
  /** Both declarations of a two-hop synonym, from the query to the text. The proof cites the last. */
  terms?: KnowledgeRecord[]
}

function directMatches(
  items: KnowledgeRecord[],
  text: string,
  hybrid: boolean,
  blocked: Set<string>,
) {
  const aliases = hybrid ? expansions(items, normalize(text), blocked) : []
  const match = matcher(text, aliases)
  const direct = new Map<string, Ranked>()
  for (const item of items) {
    if (glossaryEntry(item)) continue
    const { score, matched, alias } = match(item)
    if (!score) continue
    const hit: Ranked = { item, score, matched }
    if (alias) hit.proof = { relation: 'equivalent', record: alias.evidence }
    direct.set(item.id, hit)
  }
  return direct
}

function related(
  records: KnowledgeRecord[],
  direct: Map<string, Ranked>,
  conflicts: Map<string, string[]>,
  lineage: boolean,
) {
  const linked = new Map<string, Ranked>()
  const byId = new Map(records.map((record) => [record.id, record]))
  function connect(target: string, origin: string, relation: Proof['relation']) {
    const item = byId.get(target)
    const source = direct.get(origin)
    if (!item || !source || direct.has(target) || glossaryEntry(item)) return
    const score = source.score * (relation === 'conflicts' ? 0.9 : 0.3)
    if ((linked.get(target)?.score ?? 0) >= score) return
    linked.set(target, { item, score, matched: [], proof: { relation, record: source.item } })
  }
  for (const item of lineage ? records : []) {
    for (const parent of item.derivedFrom ?? []) {
      connect(item.id, parent, 'derivedFrom')
      connect(parent, item.id, 'referencedBy')
    }
  }
  // All members share one array. Expand each conflicting claim once from its best match.
  for (const ids of new Set(conflicts.values())) {
    const anchor = ids
      .map((id) => direct.get(id))
      .filter((entry) => entry !== undefined)
      .sort((left, right) => right.score - left.score)[0]
    if (!anchor) continue
    for (const peer of ids)
      if (byId.get(peer)?.claim?.value !== anchor.item.claim?.value)
        connect(peer, anchor.item.id, 'conflicts')
  }
  return linked
}

function byId(left: KnowledgeRecord, right: KnowledgeRecord) {
  if (left.id === right.id) return 0
  return left.id < right.id ? -1 : 1
}

function valid(item: KnowledgeRecord, view: KnowledgeView) {
  return (
    !item.stale &&
    item.version === view.version &&
    (!item.validFrom || item.validFrom <= view.asOf) &&
    (!item.validTo || item.validTo >= view.asOf)
  )
}

function activeConflicts(view: KnowledgeView, records: KnowledgeRecord[]) {
  const active = new Map(records.map((item) => [item.id, item.claim?.value]))
  const groups = view.conflicts
    .map((group) => ({ key: group.key, ids: group.ids.filter((id) => active.has(id)).sort() }))
    .filter((group) => new Set(group.ids.map((id) => active.get(id))).size > 1)
  // Different spellings that collapse during matching cannot define contradictory synonyms.
  const terms = Map.groupBy(records.filter(glossaryEntry), (item) =>
    normalize(item.claim?.key.slice(5) ?? ''),
  )
  for (const [name, items] of terms) {
    const keys = new Set(items.map((item) => item.claim?.key))
    const meanings = new Set(items.map((item) => normalize(item.claim?.value ?? '')))
    if (keys.size > 1 && meanings.size > 1)
      groups.push({ key: 'term:' + name, ids: items.map((item) => item.id) })
  }
  return groups
}

interface ConflictGroup {
  ids: string[]
}

function opposingSample(
  ids: string[],
  values: ReadonlyMap<string, string | undefined>,
  value: string | undefined,
) {
  const sample: string[] = []
  for (const id of ids) {
    if (values.get(id) !== value) sample.push(id)
    if (sample.length === 5) break
  }
  return sample
}

function disagreements(groups: ConflictGroup[], records: KnowledgeRecord[]) {
  const values = new Map(records.map((item) => [item.id, item.claim?.value]))
  const result = new Map<string, { conflictCount: number; conflicts: string[] }>()
  for (const { ids } of groups) {
    const positions = Map.groupBy(ids, (id) => values.get(id))
    for (const [value, agreeing] of positions) {
      // Share a bounded sample per position, even when thousands of sources agree.
      const sample = opposingSample(ids, values, value)
      const summary = { conflictCount: ids.length - agreeing.length, conflicts: sample }
      for (const id of agreeing) result.set(id, summary)
    }
  }
  return result
}

type FindTerminology = (item: KnowledgeRecord) => TerminologyMatch | undefined

function withheldEntries(view: KnowledgeView, entries: KnowledgeRecord[]) {
  if (!entries.length) return []
  const refuted = refutationsOf(view)
  const uncertain = hiddenBlockOf(view)
  return entries.filter((item) => refuted(item).direct.length || uncertain(item))
}

/**
 * Use the same eligibility check for literal and inflected glossary lookups. Refuted declarations
 * are blocked even without `text`, which is supplied only when the terminology rules are enabled.
 * With those rules, the literal lookup may use only the declarations that they accepted.
 */
function vocabulary(
  view: KnowledgeView,
  records: KnowledgeRecord[],
  conflicts: Map<string, string[]>,
  text: string | undefined,
) {
  const blocked = new Set(conflicts.keys())
  const entries = records.filter(glossaryEntry)
  const withheld = withheldEntries(view, entries)
  for (const item of withheld) blocked.add(item.id)
  if (text === undefined) return { blocked, withheld }
  const { find, allowed } = terminologyMatcher(records, text, (item) => blocked.has(item.id))
  for (const item of entries) if (!allowed.has(item.id)) blocked.add(item.id)
  return { blocked, find, withheld }
}

function terminologyRow(item: KnowledgeRecord, match: TerminologyMatch): Ranked {
  const { score, matched, evidence = [] } = match
  const row: Ranked = { item, score, matched }
  const record = evidence.at(-1)
  if (record) row.proof = { relation: 'equivalent', record }
  if (evidence.length > 1) row.terms = evidence
  return row
}

/**
 * Add rows only where terminology is stronger than the existing evidence. Added rows expose their
 * conflicting claims but do not expand lineage, which would extend a synonym into a longer chain.
 */
function addTerminology(
  rows: Map<string, Ranked>,
  records: KnowledgeRecord[],
  find: FindTerminology,
  conflicts: Map<string, string[]>,
) {
  const added = new Map<string, Ranked>()
  for (const item of records) {
    if (glossaryEntry(item)) continue
    const match = find(item)
    if (match && match.score > (rows.get(item.id)?.score ?? 0))
      added.set(item.id, terminologyRow(item, match))
  }
  for (const [id, row] of related(records, added, conflicts, false))
    if (!rows.has(id)) rows.set(id, row)
  for (const [id, row] of added) rows.set(id, row)
}

/** Conflicting definitions touched by the query must be reported even though they are never hits. */
function disputedTerms(
  records: KnowledgeRecord[],
  text: string,
  conflicts: Map<string, string[]>,
  find: FindTerminology | undefined,
) {
  const match = matcher(text, [])
  return records
    .filter((item) => glossaryEntry(item) && conflicts.has(item.id))
    .filter((item) => match(item).score > 0 || find?.(item) !== undefined)
    .map((item) => item.id)
}

/**
 * Rank only the authorized snapshot. Direct evidence can expand to neighbors, never to their neighbors.
 * In hybrid mode, `terminology` also accepts plurals and unambiguous glossary paths of two hops.
 */
export function rank(view: KnowledgeView, text: string, mode: Mode, terminology = false) {
  const records = view.items.filter((item) => valid(item, view)).sort(byId)
  const groups = activeConflicts(view, records)
  const conflicts = new Map<string, string[]>()
  for (const group of groups) for (const id of group.ids) conflicts.set(id, group.ids)
  const enabled = terminology && mode === 'hybrid'
  const { blocked, find, withheld } = vocabulary(
    view,
    records,
    conflicts,
    enabled ? text : undefined,
  )
  const direct = directMatches(records, text, mode === 'hybrid', blocked)
  const linked =
    mode === 'hybrid' ? related(records, direct, conflicts, true) : new Map<string, Ranked>()
  const rows = new Map([...direct, ...linked])
  if (find) addTerminology(rows, records, find, conflicts)
  const candidates = [...rows.values()]
  candidates.sort((left, right) => right.score - left.score || byId(left.item, right.item))
  const relevant = new Set(candidates.map((row) => row.item.id))
  for (const id of disputedTerms(records, text, conflicts, find)) relevant.add(id)
  const warnings = groups.filter((group) => group.ids.some((id) => relevant.has(id)))
  return {
    candidates,
    conflicts: disagreements(warnings, records),
    warnings,
    withheldTerms: mode === 'hybrid' ? expansions(withheld, normalize(text), new Set()).length : 0,
    inactive: view.items.length - records.length,
  }
}
