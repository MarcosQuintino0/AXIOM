import type { EvidenceGap } from '../evidence-types.js'
import { tokens } from '../intelligence-evidence.js'
import type {
  Invalidation,
  KnowledgeEdge,
  KnowledgeGraph,
  KnowledgeNode,
} from '../intelligence-graph.js'
import type { PreviousRevision } from '../intelligence-snapshot.js'
import { contentId } from '../intelligence-store.js'

const fileKinds = new Set(['file', 'test', 'document'])
function wordScore(label: string, terms: ReadonlySet<string>) {
  return tokens(label).filter((term) => terms.has(term)).length
}

/** Rank evidence against the query using exact matches and shared terms. */
export function relevance(node: KnowledgeNode, terms: ReadonlySet<string>, query = '') {
  const label = node.label.toLowerCase()
  const exact = query && label.includes(query.toLowerCase()) ? 16 : 0
  const content = [
    node.summary ?? '',
    node.scope ?? '',
    node.value ?? '',
    node.provenance.source ?? '',
  ].join(' ')
  return (
    exact +
    4 * wordScore(label, terms) +
    2 * wordScore(content, terms) +
    (node.kind === 'change' ? node.terms.filter((term) => terms.has(term)).length : 0)
  )
}

function neighborhood(graph: KnowledgeGraph, direct: string[], limit: number) {
  const ids = new Set(direct)
  for (const direction of ['from', 'to'] as const) {
    const connected = graph.edges.filter((link) => direct.includes(link[direction]))
    for (const edge of connected) {
      if (ids.size >= limit) break
      ids.add(direction === 'from' ? edge.to : edge.from)
    }
  }

  return ids
}

/** Rank matching nodes and retrieve a bounded neighborhood. */
export function retrieve(graph: KnowledgeGraph, query: string, limit: number) {
  const terms = new Set(tokens(query))
  const nodeMap = new Map(graph.nodes.map((node) => [node.id, node]))
  const relevanceRank = (node: KnowledgeNode) => relevance(node, terms, query)
  const priority: Partial<Record<KnowledgeNode['kind'], number>> = {
    contradiction: 8,
    rule: 7,
    change: 6,
    finding: 5,
    document: 4,
    'schema-table': 3,
  }
  const matches = graph.nodes
    .map((node) => [node, relevanceRank(node)] as const)
    .filter(([, match]) => !query || match > 0)
    .sort(
      ([left, a], [right, b]) => b - a || (priority[right.kind] ?? 0) - (priority[left.kind] ?? 0),
    )
  const direct = matches
    .slice(0, query && limit > 2 ? Math.ceil(limit * 0.75) : limit)
    .map(([node]) => node.id)
  const expand = query && direct.length < limit
  const ids = expand ? neighborhood(graph, direct, limit) : new Set(direct)
  if (expand) {
    for (const [node] of matches) {
      if (ids.size >= limit) break
      ids.add(node.id)
    }
  }
  return {
    nodes: [...ids].flatMap((id) => {
      const node = nodeMap.get(id)
      return node ? [node] : []
    }),
    edges: graph.edges.filter(({ from, to }) => ids.has(from) && ids.has(to)).slice(0, limit * 4),
    contradictions: graph.contradictions
      .filter((item) => ids.has(item.id) || item.alternatives.some(({ id }) => ids.has(id)))
      .slice(0, limit),
    totals: {
      nodes: graph.nodes.length,
      edges: graph.edges.length,
      contradictions: graph.contradictions.length,
    },
    matched: matches.length,
  }
}

function invalidationReason(
  old: PreviousRevision['graph']['nodes'][number],
  node: KnowledgeNode | undefined,
) {
  return node
    ? 'superseded'
    : old.provenance.expires && Date.parse(old.provenance.expires) <= Date.now()
      ? 'expired'
      : ['confirmed-finding', 'confirmed-rule'].includes(old.provenance.kind)
        ? 'confirmation-unavailable'
        : 'no-longer-observed'
}

/** Identify evidence superseded or lost since the prior revision. */
export function invalidated(
  previous: PreviousRevision | null,
  current: KnowledgeGraph,
  revision: string,
  gaps: EvidenceGap[],
) {
  if (!previous || previous.revision === revision) return []
  const changes: Invalidation[] = []
  const currentNodes = new Map(current.nodes.map((node) => [node.id, node]))
  const currentEdges = new Map(current.edges.map((edge) => [edge.id, edge]))
  for (const old of previous.graph.nodes) {
    const node = currentNodes.get(old.id)
    if (node && contentId(node) === contentId(old)) continue
    const reason = invalidationReason(old, node)
    changes.push({
      id: old.id,
      kind: old.kind,
      reason,
      previousRevision: previous.revision,
      source: old.provenance.source,
    })
  }
  for (const old of previous.graph.edges) {
    const edge = currentEdges.get(old.id)
    if (edge && contentId(edge) === contentId(old)) continue
    changes.push({
      id: old.id,
      kind: old.kind,
      reason: edge ? 'superseded' : 'no-longer-observed',
      previousRevision: previous.revision,
    })
  }
  if (changes.length > 100) gaps.push({ code: 'invalidation-limit' })
  return changes.slice(0, 100)
}

function nextEdges(outgoing: KnowledgeEdge[] = [], incoming: KnowledgeEdge[] = []) {
  return [
    ...outgoing
      .filter(({ kind }) =>
        ['serves', 'defines-table', 'changes', 'changed-interface', 'changed-schema'].includes(
          kind,
        ),
      )
      .map((edge) => ({ edge, next: edge.to })),
    ...incoming
      .filter(({ kind }) =>
        ['imports', 'test-references', 'calls', 'reads-from', 'writes-to', 'documents'].includes(
          kind,
        ),
      )
      .map((edge) => ({ edge, next: edge.from })),
  ]
}

interface FileRoute {
  source: string
  kind: KnowledgeNode['kind']
  edges: KnowledgeEdge[]
}

function appendFileRoute(
  routes: FileRoute[],
  destination: KnowledgeNode | undefined,
  edge: KnowledgeEdge,
  edges: KnowledgeEdge[],
) {
  if (destination && edge.kind !== 'changes' && fileKinds.has(destination.kind)) {
    routes.push({ source: destination.label, kind: destination.kind, edges })
  }
}

/** Trace bounded downstream paths through the retrieved knowledge graph. */
export function impacts(graph: KnowledgeGraph, start: string) {
  const index = new Map(graph.nodes.map((node) => [node.id, node]))
  const outgoing = Map.groupBy(graph.edges, ({ from }) => from)
  const incoming = Map.groupBy(graph.edges, ({ to }) => to)
  const routes: FileRoute[] = []
  const pending: { id: string; edges: KnowledgeEdge[] }[] = [{ id: start, edges: [] }]
  const seen = new Set([start])
  // Iteration includes appended entries, preserving breadth-first discovery order.
  for (const current of pending) {
    if (current.edges.length >= 4) continue
    const downstream = nextEdges(outgoing.get(current.id), incoming.get(current.id))
    for (const { edge, next } of downstream) {
      if (seen.has(next)) continue
      seen.add(next)
      const edges = [...current.edges, edge]
      pending.push({ id: next, edges })
      appendFileRoute(routes, index.get(next), edge, edges)
      if (pending.length >= 40) return routes
    }
  }
  return routes
}
