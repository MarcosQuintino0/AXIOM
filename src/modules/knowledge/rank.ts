import type { KnowledgeRecord, KnowledgeView } from '../../context/knowledge/index.js'
import { expansions, glossaryEntry, matcher, normalize } from './language.js'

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
}

function directMatches(
  items: KnowledgeRecord[],
  text: string,
  hybrid: boolean,
  conflicts: Map<string, string[]>,
) {
  const aliases = hybrid ? expansions(items, normalize(text), new Set(conflicts.keys())) : []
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
  for (const item of records) {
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

/** Rank only the authorized snapshot. Direct evidence can expand to neighbors, never to their neighbors. */
export function rank(view: KnowledgeView, text: string, mode: Mode) {
  const records = view.items.filter((item) => valid(item, view)).sort(byId)
  const groups = activeConflicts(view, records)
  const conflicts = new Map<string, string[]>()
  for (const group of groups) for (const id of group.ids) conflicts.set(id, group.ids)
  const direct = directMatches(records, text, mode === 'hybrid', conflicts)
  const linked = mode === 'hybrid' ? related(records, direct, conflicts) : new Map<string, Ranked>()
  const candidates = [...direct.values(), ...linked.values()]
  candidates.sort((left, right) => right.score - left.score || byId(left.item, right.item))
  const relevant = new Set(candidates.map((row) => row.item.id))
  const match = matcher(text, [])
  for (const item of records)
    if (glossaryEntry(item) && conflicts.has(item.id) && match(item).score > 0)
      relevant.add(item.id)
  const warnings = groups.filter((group) => group.ids.some((id) => relevant.has(id)))
  return {
    candidates,
    conflicts: disagreements(warnings, records),
    warnings,
    inactive: view.items.length - records.length,
  }
}
