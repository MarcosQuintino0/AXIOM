import type { Confidence, EvidenceGap, FileKind, RepositoryEvidence } from './evidence-types.js'
import { addIndexedFile, addRules, fileFact } from './intelligence/graph-relations.js'
import type { IndexedFile, RuleEvidence, SchemaEvidence } from './intelligence-evidence.js'
import type {
  IndexedChange,
  IndexedRepository,
  PatchFeature,
  PatchLocation,
  PatchSignal,
} from './intelligence-git.js'
import type { ConfirmedFinding } from './intelligence-history.js'
import { contentId, itemId } from './intelligence-store.js'
import { isTest } from './sources.js'

export { impacts, invalidated, relevance, retrieve } from './intelligence/graph-query.js'
export type { PreviousRevision } from './intelligence-snapshot.js'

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

export type NodeIndex = Map<string, string | null>
export type GraphBuilder = ReturnType<typeof builder>

const maxNodes = 4500
const maxEdges = 6500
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
    {
      provenance,
      confidence = 'observed',
    }: { provenance: KnowledgeProvenance; confidence?: Confidence },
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

function addSchemas(metadata: SchemaEvidence[], files: NodeIndex, graph: GraphBuilder) {
  const { node, edge, nodes } = graph
  const tableReferences = [...nodes.values()].filter(({ kind }) => kind === 'table-reference')
  for (const { source, table, columns, hash } of metadata) {
    const provenance = { kind: 'authorized-schema', source, hash, table }
    const id = node('schema-table', [source, table], table, { provenance })
    if (files.has(source)) edge('grants-schema', files.get(source), id, { provenance })
    for (const reference of tableReferences.filter(
      ({ label }) => label.toLowerCase().replace(/^main\./, '') === table.toLowerCase(),
    )) {
      edge('schema-name-match', reference.id, id, { provenance, confidence: 'inferred' })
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
      edge('has-column', id, item, { provenance: evidence })
    }
  }
}

function addChanges(changes: IndexedChange[], files: NodeIndex, graph: GraphBuilder) {
  const { node, edge } = graph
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
    edge('changes', change, files.get(source), { provenance })
  }
}

function connectChangedInterface(
  { path, source, repository, base, head }: IndexedChange,
  { type, value, role, line, side }: PatchSignal,
  { node, edge }: GraphBuilder,
) {
  if (role !== 'provider' && role !== 'schema') return
  const provenance = { kind: 'git-diff', source, repository, path, base, head, line, side }
  const target =
    role === 'provider'
      ? node('endpoint', [value], value, { provenance })
      : node('table-reference', [path, value], value, { provenance })
  edge(
    type === 'endpoint' ? 'changed-interface' : 'changed-schema',
    itemId('change', path, source),
    target,
    { provenance },
  )
}

function addChangedInterfaces(changes: IndexedChange[], graph: GraphBuilder) {
  for (const change of changes) {
    for (const signal of change.signals) connectChangedInterface(change, signal, graph)
  }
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
  const { node, nodes, edges } = graph
  const files: NodeIndex = new Map()
  const repos = repositories.slice().sort((left, right) => right.path.length - left.path.length)
  for (const file of indexed)
    files.set(
      file.source,
      node(file.kind, [file.source], file.source, { provenance: fileFact(file) }),
    )
  addChanges(changes, files, graph)
  const context = { files, repos, graph, gaps }
  for (const file of indexed) addIndexedFile(file, context)
  addChangedInterfaces(changes, graph)
  addSchemas(metadata, files, graph)
  const contradictions = addRules(rules, history, files, graph)
  return {
    nodes: sorted(nodes.values()),
    edges: sorted(edges.values()),
    contradictions: sorted(contradictions),
    repositories: repos.map(({ directory: _directory, ...provenance }) => provenance),
  }
}
