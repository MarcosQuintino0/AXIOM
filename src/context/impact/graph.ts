import type { Confidence, EvidenceGap, SourceSignal } from '../evidence-types.js'
import { analyzeLines, importCandidates } from '../impact-signals.js'
import type {
  EdgeKind,
  ImpactChange,
  ImpactChangeWithCoverage,
  ImpactEdge,
  ImpactEvidence,
  ImpactFile,
  ImpactNode,
  ImpactPath,
  NodeKind,
  NodeProperties,
  SignalsByFile,
  Snapshot,
} from '../impact-types.js'
import { safeRelative } from '../safety.js'
import { fact, key, limits } from './evidence.js'

export type ImpactNetwork = ReturnType<typeof graph>

/** Keep bounded graph nodes and deduplicate each edge by source and revision. */
export function graph(gaps: EvidenceGap[]) {
  const nodes = new Map<string, ImpactNode>()
  const edges = new Map<string, ImpactEdge>()
  function ensureNode(
    kind: NodeKind,
    identity: unknown[],
    properties: NodeProperties,
  ): string | undefined {
    const id = key(kind, ...identity)
    if (!nodes.has(id)) {
      if (nodes.size >= limits.nodes) {
        if (!gaps.some(({ code }) => code === 'graph-node-limit'))
          gaps.push({ code: 'graph-node-limit' })
        return undefined
      }
      nodes.set(id, { id, kind, ...properties })
    }
    return id
  }
  function link(
    from: string | undefined,
    to: string | undefined,
    kind: EdgeKind,
    confidence: Confidence,
    evidence: ImpactEvidence,
  ) {
    if (!from || !to || from === to) return
    const id = key('edge', from, to, kind)
    const edge = edges.get(id)
    if (edge) {
      if (
        edge.evidence.length < 5 &&
        !edge.evidence.some(
          (item) =>
            item.source === evidence.source &&
            item.line === evidence.line &&
            item.version === evidence.version,
        )
      )
        edge.evidence.push(evidence)
    } else if (edges.size < limits.edges) {
      edges.set(id, { id, from, to, kind, confidence, evidence: [evidence] })
    } else if (!gaps.some(({ code }) => code === 'graph-edge-limit')) {
      gaps.push({ code: 'graph-edge-limit' })
    }
  }
  return { nodes, edges, ensureNode, link }
}

function reachable(
  change: ImpactChange,
  network: ImpactNetwork,
  outgoing: Map<string, ImpactEdge[]>,
  gaps: EvidenceGap[],
) {
  if (!change.nodeId) return []
  const pending: { target: string; edges: string[]; confidence: Confidence }[] = [
    { target: change.nodeId, edges: [], confidence: 'observed' },
  ]
  const visited = new Set([change.nodeId])
  const paths: ImpactPath[] = []
  let clipped = false
  for (const current of pending) {
    for (const edge of outgoing.get(current.target) ?? []) {
      if (visited.has(edge.to)) continue
      if (paths.length >= limits.pathsPerChange || current.edges.length >= limits.pathDepth) {
        clipped = true
        continue
      }
      const downstream = network.nodes.get(edge.to)
      const result: ImpactPath = {
        change: change.id,
        target: edge.to,
        edges: [...current.edges, edge.id],
        confidence: current.confidence === 'inferred' ? 'inferred' : edge.confidence,
      }
      if (downstream?.kind === 'test') result.coverage = 'unknown'
      paths.push(result)
      pending.push(result)
      visited.add(edge.to)
    }
  }
  if (clipped) gaps.push({ code: 'impact-path-limit', source: change.source })
  return paths
}

interface SignalContext {
  files: Map<string, ImpactFile>
  network: ImpactNetwork
  gaps: EvidenceGap[]
  evidenceByFile: SignalsByFile
}

function connectImport(
  file: ImpactFile,
  value: string,
  evidence: ImpactEvidence,
  { network, files, gaps }: SignalContext,
) {
  const { id, source, repositoryPath, kind } = file
  const { link } = network
  const { line } = evidence
  const candidates = [...new Set(importCandidates(value, source, repositoryPath))].filter(
    (candidate) =>
      candidate !== source && safeRelative(candidate) === candidate && files.has(candidate),
  )
  if (candidates.length === 1 && candidates[0]) {
    const target = files.get(candidates[0])
    link(target?.id, id, kind === 'test' ? 'tested-by' : 'imported-by', 'inferred', evidence)
  } else if (candidates.length > 1) gaps.push({ code: 'ambiguous-local-import', source, line })
}

function connectEndpoint(
  { id, kind }: ImpactFile,
  { value, role }: Extract<SourceSignal, { type: 'endpoint' }>,
  evidence: ImpactEvidence,
  { ensureNode, link }: ImpactNetwork,
) {
  const endpoint = ensureNode('endpoint', [value], { label: value })
  if (role === 'provider') link(id, endpoint, 'declares-endpoint', 'observed', evidence)
  if (role === 'consumer')
    link(
      endpoint,
      id,
      kind === 'test' ? 'endpoint-tested-by' : 'endpoint-consumed-by',
      'inferred',
      evidence,
    )
  if (role === 'document') link(endpoint, id, 'endpoint-documented-by', 'inferred', evidence)
}

function connectSignal(
  file: ImpactFile,
  signal: SourceSignal,
  evidence: ImpactEvidence,
  context: SignalContext,
) {
  const { source, id } = file
  const { type, role, value } = signal
  const { ensureNode, link } = context.network
  if (type === 'import') return connectImport(file, value, evidence, context)
  if (type === 'symbol') {
    const symbol = ensureNode('symbol', [source, value], {
      label: value,
      source,
      repository: file.repository,
    })
    link(id, symbol, 'declares-symbol', 'observed', evidence)
  }
  if (type === 'endpoint') return connectEndpoint(file, signal, evidence, context.network)
  if (type === 'table') {
    const table = ensureNode('table', [value], { label: value })
    if (role === 'schema') link(id, table, 'declares-table', 'observed', evidence)
    if (role === 'write') link(id, table, 'writes-table', 'inferred', evidence)
    if (role !== 'schema')
      link(table, id, role === 'write' ? 'table-written-by' : 'table-read-by', 'inferred', evidence)
  }
}

function associateSnapshot({ file, lines, version }: Snapshot, context: SignalContext) {
  const { source, kind, id } = file
  const { evidenceByFile, gaps } = context
  let signals = 0
  analyzeLines(lines, source, kind, (signal) => {
    if (signals++ >= limits.signalsPerSnapshot) return
    const { type, line, text, edited, startLine, endLine } = signal
    const evidence = {
      ...fact(source, line, version, text),
      ...(startLine && endLine !== undefined ? { startLine, endLine } : {}),
    }
    if (edited && type !== 'import') {
      const collected = evidenceByFile.get(id) ?? []
      collected.push({ ...signal, evidence })
      evidenceByFile.set(id, collected)
    }

    connectSignal(file, signal, evidence, context)
  })
  if (signals > limits.signalsPerSnapshot)
    gaps.push({ code: 'source-signal-limit', source, version })
}

/** Record edited signals for risk assessment while using all allowed lines for connections. */
export function associateSignals(
  snapshots: Snapshot[],
  files: Map<string, ImpactFile>,
  network: ImpactNetwork,
  gaps: EvidenceGap[],
) {
  const evidenceByFile: SignalsByFile = new Map()
  const context = { files, network, gaps, evidenceByFile }
  for (const snapshot of snapshots) associateSnapshot(snapshot, context)
  return evidenceByFile
}

/** Link each change to reachable nodes without claiming that an observed test passed. */
export function changePaths(
  network: ImpactNetwork,
  observedChanges: ImpactChange[],
  gaps: EvidenceGap[],
) {
  const outgoing = new Map<string, ImpactEdge[]>()
  for (const edge of network.edges.values()) {
    const children = outgoing.get(edge.from) ?? []
    children.push(edge)
    outgoing.set(edge.from, children)
  }
  const impactPaths: ImpactPath[] = []
  const changes = observedChanges.map((change): ImpactChangeWithCoverage => {
    const paths = reachable(change, network, outgoing, gaps)
    impactPaths.push(...paths)
    const tests = paths
      .filter(({ target }) => network.nodes.get(target)?.kind === 'test')
      .map(({ target }) => target)
    const symbols = [
      ...new Set(
        (change.nodeId ? (outgoing.get(change.nodeId) ?? []) : [])
          .filter(({ kind }) => kind === 'declares-symbol')
          .filter(({ evidence }) => evidence.some(({ version }) => version !== 'workspace'))
          .map(({ to }) => to),
      ),
    ]
    return { ...change, coverage: { status: 'unknown', tests }, symbols }
  })

  return { changes, impactPaths }
}
