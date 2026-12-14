import { importCandidates } from './impact-signals.js'
import { arrayOf, distinct, projectPath, tokens } from './intelligence-evidence.js'
import { inside } from './intelligence-git.js'
import { contentId, itemId } from './intelligence-store.js'
import { isTest } from './sources.js'

import { isRecord } from './safety.js'
import type { Confidence, EvidenceGap, FileKind, RepositoryEvidence } from './evidence-types.js'
import type { IndexedFile, RuleEvidence, SchemaEvidence } from './intelligence-evidence.js'
import type {
  IndexedChange,
  IndexedRepository,
  PatchFeature,
  PatchLocation,
  PatchSignal,
} from './intelligence-git.js'
import type { ConfirmedFinding } from './intelligence-history.js'

export interface KnowledgeProvenance {
  kind: string
  source?: string | undefined
  hash?: string | undefined
  line?: number | undefined
  endLine?: number | undefined
  field?: string | undefined
  sourceHash?: string | undefined
  expires?: string | undefined
  reportHash?: string | undefined
  finding?: string | undefined
  reviewedAt?: string | undefined
  version?: string | null
  table?: string
  column?: string
  repository?: string
  path?: string
  base?: string
  head?: string
  side?: PatchLocation['side']
}

interface NodeProperties {
  provenance: KnowledgeProvenance
  summary?: string
  scope?: string
  version?: string | null
  value?: string
  constraint?: string | undefined
  affinity?: string
  required?: boolean
  primaryKey?: boolean
}
interface ChangeProperties extends NodeProperties {
  status: string
  layer: IndexedChange['layer']
  terms: string[]
  features: PatchFeature[]
  lines: PatchLocation[]
  signals: PatchSignal[]
}

type EvidenceNodeKind =
  | FileKind
  | 'symbol'
  | 'endpoint'
  | 'table-reference'
  | 'document-excerpt'
  | 'dependency'
  | 'dependency-requirement'
  | 'schema-table'
  | 'schema-column'
  | 'finding'
  | 'rule'
  | 'contradiction'
export type ChangeNode = ChangeProperties & {
  id: string
  kind: 'change'
  label: string
  version: string | null
}
export type KnowledgeNode =
  | ChangeNode
  | (NodeProperties & { id: string; kind: EvidenceNodeKind; label: string; version: string | null })

export interface KnowledgeEdge {
  id: string
  kind: string
  from: string
  to: string
  confidence: Confidence
  provenance: KnowledgeProvenance[]
}

interface Claim {
  id: string
  value: string
  provenance: KnowledgeProvenance
}

export interface Contradiction {
  id: string
  subject: string
  scope: string
  status: 'open'
  alternatives: Claim[]
}

export interface KnowledgeGraph {
  nodes: KnowledgeNode[]
  edges: KnowledgeEdge[]
  contradictions: Contradiction[]
  repositories: RepositoryEvidence[]
}

interface PersistedNode {
  id: string
  kind: string
  provenance: Pick<KnowledgeProvenance, 'kind' | 'source' | 'expires'>
}

interface PersistedEdge {
  id: string
  kind: string
}

export interface PersistedGraph {
  nodes: PersistedNode[]
  edges: PersistedEdge[]
}

export interface PreviousRevision {
  revision: string
  graph: PersistedGraph
}

export interface Invalidation {
  id: string
  kind: string
  reason: string
  previousRevision: string
  source?: string | undefined
}

interface Assembly {
  indexed: IndexedFile[]
  repositories: IndexedRepository[]
  changes: IndexedChange[]
  rules: RuleEvidence[]
  history: ConfirmedFinding[]
  metadata: SchemaEvidence[]
  version: string | null
  gaps: EvidenceGap[]
}

type NodeIndex = Map<string, string | null>
type GraphBuilder = ReturnType<typeof builder>

const maxNodes = 4500
const maxEdges = 6500
const fileKinds = new Set(['file', 'test', 'document'])
const sorted = <T extends { id: string }>(records: Iterable<T>) =>
  [...records].sort((left, right) => left.id.localeCompare(right.id))

function builder(gaps: EvidenceGap[], version: string | null) {
  const nodes = new Map<string, KnowledgeNode>()
  const edges = new Map<string, KnowledgeEdge>()
  function node(
    ...[kind, identity, label, properties]:
      | [kind: 'change', identity: unknown[], label: string, properties: ChangeProperties]
      | [kind: EvidenceNodeKind, identity: unknown[], label: string, properties: NodeProperties]
  ) {
    const id = itemId(kind, ...identity)
    if (nodes.has(id)) return id
    if (nodes.size >= maxNodes) {
      if (!gaps.some((gap) => gap.code === 'knowledge-node-limit'))
        gaps.push({ code: 'knowledge-node-limit' })
      return null
    }
    if (kind === 'change') nodes.set(id, { id, kind, label, version, ...properties })
    else nodes.set(id, { id, kind, label, version, ...properties })
    return id
  }
  function edge(
    kind: string,
    from: string | null | undefined,
    to: string | null | undefined,
    provenance: KnowledgeProvenance,
    confidence: Confidence = 'observed',
  ) {
    if (!from || !to || from === to) return
    const id = itemId('edge', kind, from, to)
    const existing = edges.get(id)
    if (existing) {
      if (
        existing.provenance.length < 8 &&
        !existing.provenance.some((record) => contentId(record) === contentId(provenance))
      )
        existing.provenance.push(provenance)
      return
    }
    if (edges.size >= maxEdges) {
      if (!gaps.some((gap) => gap.code === 'knowledge-edge-limit'))
        gaps.push({ code: 'knowledge-edge-limit' })
      return
    }
    edges.set(id, { id, kind, from, to, confidence, provenance: [provenance] })
  }
  return { nodes, edges, node, edge }
}

function fileFact(file: IndexedFile, line?: number, endLine?: number): KnowledgeProvenance {
  return { kind: 'workspace-file', source: file.source, hash: file.hash, line, endLine }
}

function addIndexedFile(
  file: IndexedFile,
  files: NodeIndex,
  repos: IndexedRepository[],
  graph: GraphBuilder,
  gaps: EvidenceGap[],
) {
  const { node, edge } = graph
  const id = files.get(file.source)
  const repo = repos.find(({ path }) => inside(path, file.source))
  for (const signal of file.signals) {
    const { type, value, role, line, startLine, endLine } = signal
    const evidence = fileFact(file, startLine ?? line, endLine)
    if (type === 'import') {
      const matches = distinct(importCandidates(value, file.source, repo?.path ?? '.')).filter(
        (candidate) =>
          candidate !== file.source && projectPath(candidate) === candidate && files.has(candidate),
      )
      if (matches.length === 1 && matches[0])
        edge(
          file.kind === 'test' ? 'test-references' : 'imports',
          id,
          files.get(matches[0]),
          evidence,
          'inferred',
        )
      if (matches.length > 1)
        gaps.push({ code: 'ambiguous-local-import', source: file.source, line })
    } else if (type === 'symbol') {
      const symbol = node('symbol', [file.source, value], value, { provenance: evidence })
      edge('declares', id, symbol, evidence)
    } else if (type === 'endpoint') {
      const endpoint = node('endpoint', [value], value, { provenance: evidence })
      const kind = { consumer: 'calls', provider: 'serves', document: 'documents' }[role]
      if (kind) edge(kind, id, endpoint, evidence, role === 'consumer' ? 'inferred' : 'observed')
    } else if (type === 'table') {
      const table = node('table-reference', [repo?.path, value], value, { provenance: evidence })
      const kind = { read: 'reads-from', write: 'writes-to', schema: 'defines-table' }[role]
      if (kind) edge(kind, id, table, evidence, role === 'schema' ? 'observed' : 'inferred')
    }
  }
  for (const { summary, line, endLine } of file.excerpts) {
    const evidence = fileFact(file, line, endLine)
    const excerpt = node('document-excerpt', [file.source, line], file.source, {
      summary,
      provenance: evidence,
    })
    edge('contains', id, excerpt, evidence)
  }
  for (const { name, constraint, field } of file.dependencies) {
    const evidence = { ...fileFact(file), field: field + '.' + name }
    const dependency = node('dependency', [name], name, { provenance: evidence })
    const requirement = node('dependency-requirement', [file.source, field, name], name, {
      constraint,
      provenance: evidence,
    })
    edge('requires', id, requirement, evidence)
    edge('references-package', requirement, dependency, evidence)
  }
}

function addSchemas(metadata: SchemaEvidence[], files: NodeIndex, graph: GraphBuilder) {
  const { node, edge, nodes } = graph
  const tableReferences = [...nodes.values()].filter(({ kind }) => kind === 'table-reference')
  for (const { source, table, columns, hash } of metadata) {
    const provenance = { kind: 'authorized-schema', source, hash, table }
    const id = node('schema-table', [source, table], table, { provenance })
    if (files.has(source)) edge('grants-schema', files.get(source), id, provenance)
    for (const reference of tableReferences.filter(
      ({ label }) => label.toLowerCase().replace(/^main\./, '') === table.toLowerCase(),
    )) {
      edge('schema-name-match', reference.id, id, provenance, 'inferred')
    }
    for (const column of columns) {
      const { name, affinity, required, primaryKey } = column
      const evidence = { ...provenance, column: name }
      const item = node('schema-column', [source, table, name], table + '.' + name, {
        affinity,
        required,
        primaryKey,
        provenance: evidence,
      })
      edge('has-column', id, item, evidence)
    }
  }
}

function canonical(value: string) {
  return value.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
}

function addRules(
  rules: RuleEvidence[],
  history: ConfirmedFinding[],
  files: NodeIndex,
  graph: GraphBuilder,
) {
  const { node, edge } = graph
  const assertions = new Map<
    string,
    { subject: string; scope: string; claims: (Claim & { invariant: string })[] }
  >()
  const findings = new Map<string, string | null>()
  for (const item of history) {
    const { title, origin, summary, version, ...provenance } = item
    const id = node('finding', [item.reportHash, item.finding], title, {
      summary,
      version,
      provenance: { kind: origin, ...provenance },
    })
    findings.set(item.reportHash + item.finding, id)
  }
  for (const rule of rules) {
    const {
      subject,
      statement,
      value,
      scope,
      source,
      sourceHash,
      origin,
      revision,
      line,
      field,
      expires,
      reportHash,
      finding,
      reviewedAt,
    } = rule
    const provenance = {
      kind: origin,
      source,
      sourceHash,
      hash: revision,
      line,
      field,
      expires,
      reportHash,
      finding,
      reviewedAt,
    }
    const id = node(
      'rule',
      [origin, subject, scope, source, value, reportHash, finding, field, line, statement],
      subject,
      { summary: statement, value, scope, provenance },
    )
    if (files.has(source)) edge('declares-rule', files.get(source), id, provenance)
    if (reportHash) edge('derived-from', id, findings.get(reportHash + finding), provenance)
    if (!value || !id) continue
    const normalizedSubject = canonical(subject)
    const normalizedScope = canonical(scope)
    const identity = JSON.stringify([normalizedSubject, normalizedScope])
    const assertion = assertions.get(identity) ?? {
      subject: normalizedSubject,
      scope: normalizedScope,
      claims: [],
    }
    assertion.claims.push({ id, invariant: canonical(value), value, provenance })
    assertions.set(identity, assertion)
  }
  const contradictions: Contradiction[] = []
  for (const [identity, { subject, scope, claims }] of assertions) {
    const first = claims[0]
    if (!first || distinct(claims.map(({ invariant }) => invariant)).length < 2) continue
    const id = itemId('contradiction', identity)
    const alternatives = claims.map(({ id, value, provenance }) => ({ id, value, provenance }))
    contradictions.push({ id, subject, scope, status: 'open', alternatives })
    const conflict = node('contradiction', [identity], subject, {
      scope,
      provenance: first.provenance,
    })
    for (const claim of claims) edge('disagrees-on', conflict, claim.id, claim.provenance)
  }
  return contradictions
}

/** Assemble the evidence graph for one mission revision. */
export function assembleGraph({
  indexed,
  repositories,
  changes,
  rules,
  history,
  metadata,
  version,
  gaps,
}: Assembly): KnowledgeGraph {
  const graph = builder(gaps, version)
  const { node, edge, nodes, edges } = graph
  const files: NodeIndex = new Map()
  const repos = repositories.slice().sort((left, right) => right.path.length - left.path.length)
  for (const file of indexed)
    files.set(
      file.source,
      node(file.kind, [file.source], file.source, { provenance: fileFact(file) }),
    )
  for (const item of changes) {
    const { source, path, repository, base, head, status, layer, features, terms, lines, signals } =
      item
    const provenance = { kind: 'git-diff', source, repository, path, base, head }
    if (!files.has(source))
      files.set(source, node(isTest(source) ? 'test' : 'file', [source], source, { provenance }))
    const change = node('change', [path, source], source, {
      status,
      layer,
      terms,
      features,
      lines,
      signals,
      provenance,
    })
    edge('changes', change, files.get(source), provenance)
  }
  for (const file of indexed) addIndexedFile(file, files, repos, graph, gaps)
  for (const { path, source, repository, base, head, signals } of changes) {
    for (const { type, value, role, line, side } of signals) {
      if (role !== 'provider' && role !== 'schema') continue
      const provenance = { kind: 'git-diff', source, repository, path, base, head, line, side }
      const target =
        role === 'provider'
          ? node('endpoint', [value], value, { provenance })
          : node('table-reference', [path, value], value, { provenance })
      edge(
        type === 'endpoint' ? 'changed-interface' : 'changed-schema',
        itemId('change', path, source),
        target,
        provenance,
      )
    }
  }
  addSchemas(metadata, files, graph)
  const contradictions = addRules(rules, history, files, graph)
  return {
    nodes: sorted(nodes.values()),
    edges: sorted(edges.values()),
    contradictions: sorted(contradictions),
    repositories: repos.map(({ directory: _directory, ...provenance }) => provenance),
  }
}

function wordScore(label: string, terms: ReadonlySet<string>) {
  return tokens(label).filter((term) => terms.has(term)).length
}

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
  const ids = new Set(direct)
  if (query && direct.length < limit) {
    for (const direction of ['from', 'to'] as const) {
      const connected = graph.edges.filter((link) => direct.includes(link[direction]))
      for (const edge of connected) {
        if (ids.size >= limit) break
        ids.add(direction === 'from' ? edge.to : edge.from)
      }
    }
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

function isPersistedNode(value: unknown): value is PersistedNode {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.kind === 'string' &&
    isRecord(value.provenance) &&
    typeof value.provenance.kind === 'string' &&
    (value.provenance.source === undefined || typeof value.provenance.source === 'string') &&
    (value.provenance.expires === undefined || typeof value.provenance.expires === 'string')
  )
}

function isPersistedEdge(value: unknown): value is PersistedEdge {
  return isRecord(value) && typeof value.id === 'string' && typeof value.kind === 'string'
}

/** Decode the fields needed for comparison with the preceding revision. */
export function readKnowledgeGraph(value: unknown): PersistedGraph | null {
  if (
    !isRecord(value) ||
    !arrayOf(value.nodes, isPersistedNode) ||
    !arrayOf(value.edges, isPersistedEdge)
  )
    return null
  return { nodes: value.nodes, edges: value.edges }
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
    const reason = node
      ? 'superseded'
      : old.provenance.expires && Date.parse(old.provenance.expires) <= Date.now()
        ? 'expired'
        : ['confirmed-finding', 'confirmed-rule'].includes(old.provenance.kind)
          ? 'confirmation-unavailable'
          : 'no-longer-observed'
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

/** Trace bounded downstream paths through the retrieved knowledge graph. */
export function impacts(graph: KnowledgeGraph, start: string) {
  const index = new Map(graph.nodes.map((node) => [node.id, node]))
  const outgoing = Map.groupBy(graph.edges, ({ from }) => from)
  const incoming = Map.groupBy(graph.edges, ({ to }) => to)
  const routes = []
  const pending: { id: string; edges: KnowledgeEdge[] }[] = [{ id: start, edges: [] }]
  const seen = new Set([start])
  for (let offset = 0; offset < pending.length && pending.length < 40; offset++) {
    const current = pending[offset]
    if (!current || current.edges.length >= 4) continue
    const downstream = [
      ...(outgoing.get(current.id) ?? [])
        .filter(({ kind }) =>
          ['serves', 'defines-table', 'changes', 'changed-interface', 'changed-schema'].includes(
            kind,
          ),
        )
        .map((edge) => ({ edge, next: edge.to })),
      ...(incoming.get(current.id) ?? [])
        .filter(({ kind }) =>
          ['imports', 'test-references', 'calls', 'reads-from', 'writes-to', 'documents'].includes(
            kind,
          ),
        )
        .map((edge) => ({ edge, next: edge.from })),
    ]
    for (const { edge, next } of downstream) {
      if (seen.has(next)) continue
      seen.add(next)
      const edges = [...current.edges, edge]
      pending.push({ id: next, edges })
      const destination = index.get(next)
      if (destination && edge.kind !== 'changes' && fileKinds.has(destination.kind))
        routes.push({ source: destination.label, kind: destination.kind, edges })
      if (pending.length >= 40) break
    }
  }
  return routes
}
