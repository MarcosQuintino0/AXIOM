import type {
  Delivery,
  Layer,
  MapRow,
  ProductInput,
  ProductReport,
} from '../../contracts/product-map.js'
import { buildProductReport } from './engine/index.js'
import { hasApprovedAuthority } from './engine/verification.js'
import type { KnowledgeAuthorityReference } from './evidence/knowledge.js'
import { readMapJson } from './files.js'
import { type BriefTable, briefTable } from './work-brief.js'
import { expansionOf, reviewCandidates, type WorkExpansion } from './work-expand.js'
import { parseWorkRequest, requestedLinks } from './work-request.js'
import { type LinkedRow, type RelevantRow, type WorkRow, workRow } from './work-row.js'
import { type SearchDocument, type SearchHit, searchTopic } from './work-search.js'

/** Bounded answer. `unknown` means that nothing authorized matched, not that no work exists. */
export interface WorkAnswer {
  schema: 1
  status: 'found' | 'unknown'
  /** Map-level evidence, which is less strict than the sealed proof of `product-map criterion`. */
  basis: 'product-map'
  delivery: Delivery
  inventory: { partial: number; unavailable: number; changed: number }
  query: { terms: number; unknownTerms: number }
  /** Relevant criteria per layer before the limit. Weak matches are never counted here. */
  found: Record<Layer, number>
  /**
   * `limit` counts relevant criteria and `weak` counts weaker ones that are not shown; an expanded
   * request also counts its feature and compound candidates. `outsideGrant` covers the whole map
   * and never depends on the request text.
   */
  omitted: { limit: number; weak: number; outsideGrant: number }
  /** Present only for an expanded request. */
  expansion?: WorkExpansion
  /** Present only for a brief request, which leaves `rows` empty. */
  brief?: BriefTable
  rows: WorkRow[]
}

interface ResolvedCatalog {
  input: ProductInput
  changes: readonly string[]
  scope: { partial: number; unavailable: number }
  withheld: number
}

/**
 * Injected so that this query shares the map's resolution without importing its entry point. The
 * resolver must withhold criteria without an authorized reference before it reads any session.
 */
export type ResolveCatalog = (
  root: string,
  value: unknown,
  roots: Map<string, string>,
) => Promise<ResolvedCatalog>

interface WorkFiles {
  root: string
  map: string
  request: string
  roots: Map<string, string>
}

function reportRows({ frontend, backend }: ProductReport) {
  return [frontend, backend].flatMap(({ modules }) =>
    modules.flatMap(({ areas }) => areas.flatMap(({ rows }) => rows)),
  )
}

/** Criteria without a knowledge reference never enter the corpus, not even for term weights. */
function linkedRows(
  rows: readonly MapRow[],
  links: ReadonlyMap<string, KnowledgeAuthorityReference>,
): LinkedRow[] {
  return rows.flatMap((row) => {
    const knowledge = links.get(row.id)
    if (!knowledge) return []
    return [{ row, knowledge, rule: JSON.stringify([knowledge.item, knowledge.digest]) }]
  })
}

/** The statement is searchable only while an approved decision confirms that exact text. */
function searchDocument(entry: LinkedRow): SearchDocument<LinkedRow> {
  const { row } = entry
  const text = [row.module, row.area, row.operation]
  if (hasApprovedAuthority(row)) text.push(row.expected)
  return { id: row.id, text: text.filter(Boolean).join('\n'), value: entry }
}

/**
 * Follow only shared citations of the same item and digest. An approved citation must confirm that
 * the digest is current, so criteria that agree on an outdated digest are not related.
 */
function associatedRows(
  linked: readonly LinkedRow[],
  direct: readonly SearchHit<LinkedRow>[],
): RelevantRow[] {
  const matched = new Set(direct.map(({ value }) => value.row.id))
  const strongest = new Map(
    direct
      .toReversed()
      .filter(({ value }) => hasApprovedAuthority(value.row))
      .map(({ value }) => [value.rule, value.row.id] as const),
  )
  return linked.flatMap((entry) => {
    const via = strongest.get(entry.rule)
    if (via === undefined || matched.has(entry.row.id) || !hasApprovedAuthority(entry.row))
      return []
    return [{ entry, relation: { match: 'associated' as const, via } }]
  })
}

/** Keep one criterion of a layer without direct matches next to its source; the rest go last. */
function arrange(direct: readonly SearchHit<LinkedRow>[], associated: readonly RelevantRow[]) {
  const layerKey = ({ rule, row }: LinkedRow) => JSON.stringify([rule, row.layer])
  const represented = new Set(
    direct
      .filter(({ value }) => hasApprovedAuthority(value.row))
      .map(({ value }) => layerKey(value)),
  )
  const beside = new Map<string, RelevantRow>()
  const remaining: RelevantRow[] = []
  for (const item of associated) {
    const key = layerKey(item.entry)
    if (represented.has(key)) {
      remaining.push(item)
      continue
    }
    represented.add(key)
    if (item.relation.match === 'associated') beside.set(item.relation.via, item)
  }
  const leading = direct.flatMap(({ value, matched }): RelevantRow[] => {
    const own: RelevantRow = {
      entry: value,
      relation: { match: 'direct', matchedTerms: matched },
    }
    const other = beside.get(value.row.id)
    return other ? [own, other] : [own]
  })
  return [...leading, ...remaining]
}

function evidenceOrigins(input: ProductInput) {
  return new Map(
    input.bindings.map(({ id, sessionStep, kind }) => {
      const method = kind === 'manual' ? 'manual-' : ''
      const origin = sessionStep === undefined ? 'external' : 'session'
      return [id, `${method}${origin}`] as const
    }),
  )
}

function layerCounts(rows: readonly RelevantRow[]): Record<Layer, number> {
  const frontend = rows.filter(({ entry }) => entry.row.layer === 'frontend').length
  return { frontend, backend: rows.length - frontend }
}

/**
 * Find existing work about a topic without knowing criterion IDs. The map and its knowledge are
 * resolved once, nothing is written and only criteria with an authorized reference are considered.
 * Weak matches only fill rows left over by the relevant ones, and only when requested.
 */
export async function queryWork(
  { root, map, request: requestFile, roots }: WorkFiles,
  resolve: ResolveCatalog,
): Promise<WorkAnswer> {
  const request = parseWorkRequest(await readMapJson(root, requestFile))
  const raw = await readMapJson(root, map)
  const links = requestedLinks(raw, request)
  const { input, changes, scope, withheld } = await resolve(root, raw, roots)
  const report = buildProductReport(input)
  const linked = linkedRows(reportRows(report), links)
  const { topic, limit } = request
  const documents = linked.map(searchDocument)
  const { strong, weak, unknownTerms } = searchTopic(topic, documents)
  const associated = associatedRows(linked, strong)
  const relevant = arrange(strong, associated)
  const shown = relevant.slice(0, limit)
  const recovered = new Set(associated.map(({ entry }) => entry.row.id))
  const candidates = request.expand
    ? reviewCandidates({ topic, documents, strong, weak, relevant })
    : []
  const clues = candidates.slice(0, limit - shown.length)
  const bindings = evidenceOrigins(input)
  const rows = [...shown, ...clues].map((item) => workRow(item, bindings))
  return {
    schema: 1,
    status: relevant.length > 0 ? 'found' : 'unknown',
    basis: 'product-map',
    delivery: report.delivery,
    inventory: {
      partial: scope.partial,
      unavailable: scope.unavailable,
      changed: changes.length,
    },
    query: { terms: topic.length, unknownTerms },
    found: layerCounts(relevant),
    omitted: {
      limit: relevant.length - shown.length,
      weak: request.expand
        ? candidates.length - clues.length
        : weak.filter(({ value }) => !recovered.has(value.row.id)).length,
      // Criteria withheld by the resolver are absent from the input, so none is counted twice.
      outsideGrant: withheld + input.criteria.length - linked.length,
    },
    ...(request.expand && { expansion: expansionOf(candidates, clues.length) }),
    ...(request.brief && { brief: briefTable(rows) }),
    rows: request.brief ? [] : rows,
  }
}
