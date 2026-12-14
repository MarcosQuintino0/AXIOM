import { createHash } from 'node:crypto'
import { realpath, stat } from 'node:fs/promises'
import path from 'node:path'

import type {
  Confidence,
  EvidenceGap,
  FileChange,
  FileKind,
  MissionSources,
  PatchHunk,
  Relevance,
  RepositoryEvidence,
  RepositorySpec,
  SourceLine,
  SourceSignal,
  SourceVersion,
} from './evidence-types.js'
import { gitEvidence } from './git.js'
import { buildImpactRisks } from './impact-risks.js'
import { analyzeLines, importCandidates } from './impact-signals.js'
import { boundedText, redact, safeLabel, safeRelative, scopedPath } from './safety.js'
import { isTest, words } from './sources.js'

interface ImpactOptions {
  root?: string
  mission?: MissionSources
}

type NodeKind = FileKind | 'symbol' | 'endpoint' | 'table'
type EdgeKind =
  | 'tested-by'
  | 'imported-by'
  | 'declares-symbol'
  | 'declares-endpoint'
  | 'endpoint-tested-by'
  | 'endpoint-consumed-by'
  | 'endpoint-documented-by'
  | 'declares-table'
  | 'writes-table'
  | 'table-written-by'
  | 'table-read-by'

interface NodeProperties {
  label: string
  source?: string
  repository?: string | undefined
}

export interface ImpactNode extends NodeProperties {
  id: string
  kind: NodeKind
}

export interface ImpactEvidence {
  source: string
  line: number
  version: SourceVersion
  text: string
  startLine?: number
  endLine?: number
}

export interface ImpactEdge {
  id: string
  from: string
  to: string
  kind: EdgeKind
  confidence: Confidence
  evidence: ImpactEvidence[]
}

interface ImpactFile {
  id: string | undefined
  source: string
  kind: FileKind
  repository: string | undefined
  repositoryPath: string
}

type SnapshotLine = SourceLine & { version: SourceVersion; edited: boolean }

export interface Snapshot {
  file: ImpactFile
  lines: SnapshotLine[]
  version: SourceVersion
}

export interface ImpactPath {
  change: string
  target: string
  edges: string[]
  confidence: Confidence
  coverage?: 'unknown'
}

export interface Coverage {
  status: 'unknown'
  tests: string[]
}

export type EvidenceKey = (kind: string, ...parts: unknown[]) => string
export type SignalsByFile = Map<string | undefined, (SourceSignal & { evidence: ImpactEvidence })[]>
export type ImpactNetwork = ReturnType<typeof graph>
export type ImpactChange = ReturnType<typeof diagnostics> & {
  id: string
  nodeId: string | undefined
  repositoryPath: string | undefined
  commits: { base: string | undefined; head: string | undefined }
}
export type ImpactChangeWithCoverage = ImpactChange & { coverage: Coverage; symbols: string[] }

const limits = {
  sources: 80,
  bytesPerSource: 256 * 1024,
  linesPerSource: 12_000,
  lineLength: 4000,
  signalsPerSnapshot: 120,
  nodes: 320,
  edges: 640,
  pathDepth: 8,
  pathsPerChange: 50,
}
const hash = (value: string) => createHash('sha256').update(value).digest('hex')
const key: EvidenceKey = (kind, ...parts) => `${kind}-${hash(JSON.stringify(parts)).slice(0, 20)}`
const fact = (
  source: string,
  line: number,
  version: SourceVersion,
  text: string,
): ImpactEvidence => ({ source, line, version, text: safeLabel(text.trim(), 160) })
const isWithin = (root: string, source: string) => root === '.' || source.startsWith(`${root}/`)
const compare = (left: string, right: string) => (left < right ? -1 : left > right ? 1 : 0)

function selectedRepositories(
  entries: readonly RepositorySpec[] | undefined,
  gaps: EvidenceGap[],
): RepositorySpec[] {
  if (!Array.isArray(entries)) return []
  if (entries.length > 4) gaps.push({ code: 'repository-limit' })
  const seen = new Set()
  const repositories: readonly RepositorySpec[] = entries
  return repositories.slice(0, 4).filter((entry: RepositorySpec) => {
    const relative = safeRelative(entry?.path, { dot: true })
    if (!relative) {
      gaps.push({ code: 'invalid-git-scope' })
      return false
    }
    const equivalent = process.platform === 'win32' ? relative.toLowerCase() : relative
    if (seen.has(equivalent)) {
      gaps.push({ code: 'duplicate-repository-scope', source: relative })
      return false
    }
    seen.add(equivalent)
    return true
  })
}

function explicitSources(mission: MissionSources, gaps: EvidenceGap[]) {
  const sources = new Map<string, FileKind>()
  for (const [field, kind] of [
    ['documents', 'document'],
    ['sources', 'file'],
  ] as const) {
    const values = mission[field]
    if (!Array.isArray(values)) continue
    if (values.length > limits.sources) gaps.push({ code: 'source-limit' })
    for (const requested of values.slice(0, limits.sources)) {
      const source = safeRelative(requested)
      if (!source) {
        gaps.push({ code: 'source-path-omitted' })
      } else if (!sources.has(source)) {
        sources.set(source, isTest(source) ? 'test' : kind)
      }
    }
  }
  if (sources.size > limits.sources) gaps.push({ code: 'source-limit' })
  return new Map([...sources].slice(0, limits.sources))
}

function patchLines(hunks: PatchHunk[], version: 'base' | 'head') {
  const lines: SnapshotLine[] = []
  const seen = new Set()
  const include = version === 'base' ? '-' : '+'
  for (const hunk of hunks) {
    let line = version === 'base' ? hunk.oldStart : hunk.newStart
    for (const row of hunk.text.split('\n')) {
      if (row[0] !== include && row[0] !== ' ') continue
      if (line > 0 && !seen.has(line)) {
        lines.push({ line, text: row.slice(1), version, edited: row[0] === include })
        seen.add(line)
      }
      line++
    }
  }
  return lines.sort((left, right) => left.line - right.line)
}

function diagnostics(
  {
    source,
    baseLines,
    headLines,
    status,
    repository,
    layer,
  }: FileChange & { baseLines: SnapshotLine[]; headLines: SnapshotLine[] },
  relevance: Relevance,
) {
  const edited = [...headLines, ...baseLines].filter(({ edited }) => edited)
  const evidence = edited
    .filter(({ text }) => text.trim())
    .sort((left, right) => relevance(right.text) - relevance(left.text))
    .slice(0, 6)
    .map(({ line, version, text }) => fact(source, line, version, text))
  return {
    status,
    repository,
    source,
    layer,
    lineCounts: {
      addedObserved: headLines.filter(({ edited }) => edited).length,
      removedObserved: baseLines.filter(({ edited }) => edited).length,
    },
    evidence,
  }
}

function graph(gaps: EvidenceGap[]) {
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

function associateSignals(
  snapshots: Snapshot[],
  files: Map<string, ImpactFile>,
  network: ImpactNetwork,
  gaps: EvidenceGap[],
) {
  const { ensureNode, link } = network
  const evidenceByFile: SignalsByFile = new Map()
  for (const { file, lines, version } of snapshots) {
    const { source, kind, repositoryPath, id } = file
    let signals = 0
    analyzeLines(lines, source, kind, (signal) => {
      if (signals++ >= limits.signalsPerSnapshot) return
      const { type, value, role, line, text, edited, startLine, endLine } = signal
      const evidence = {
        ...fact(source, line, version, text),
        ...(startLine && endLine !== undefined ? { startLine, endLine } : {}),
      }
      if (edited && type !== 'import') {
        const collected = evidenceByFile.get(id) ?? []
        collected.push({ ...signal, evidence })
        evidenceByFile.set(id, collected)
      }
      if (type === 'import') {
        const candidates = [...new Set(importCandidates(value, source, repositoryPath))].filter(
          (candidate) =>
            candidate !== source && safeRelative(candidate) === candidate && files.has(candidate),
        )
        if (candidates.length === 1 && candidates[0]) {
          const target = files.get(candidates[0])
          link(target?.id, id, kind === 'test' ? 'tested-by' : 'imported-by', 'inferred', evidence)
        } else if (candidates.length > 1)
          gaps.push({ code: 'ambiguous-local-import', source, line })
      }
      if (type === 'symbol') {
        const symbol = ensureNode('symbol', [source, value], {
          label: value,
          source,
          repository: file.repository,
        })
        link(id, symbol, 'declares-symbol', 'observed', evidence)
      }
      if (type === 'endpoint') {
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
      if (type === 'table') {
        const table = ensureNode('table', [value], { label: value })
        if (role === 'schema') link(id, table, 'declares-table', 'observed', evidence)
        if (role === 'write') link(id, table, 'writes-table', 'inferred', evidence)
        if (role !== 'schema')
          link(
            table,
            id,
            role === 'write' ? 'table-written-by' : 'table-read-by',
            'inferred',
            evidence,
          )
      }
    })
    if (signals > limits.signalsPerSnapshot)
      gaps.push({ code: 'source-signal-limit', source, version })
  }
  return evidenceByFile
}

/** Map observed changes and inferred downstream impact within an explicit mission scope. */
export async function impact({ root, mission }: ImpactOptions = {}, query?: unknown) {
  if (!mission || (mission.mode !== 'ticket' && mission.mode !== 'explore'))
    throw new TypeError('mission.mode must be ticket or explore')
  if (typeof root !== 'string' || !path.isAbsolute(root))
    throw new TypeError('root must be an absolute directory')
  const workspace = await realpath(root)
  if (!(await stat(workspace)).isDirectory())
    throw new TypeError('root must be an absolute directory')
  const gaps: EvidenceGap[] = []
  const repositories = selectedRepositories(mission.repositories, gaps)
  const scope = explicitSources(mission, gaps)
  const terms = new Set(
    words(
      [
        query,
        mission.prompt,
        mission.ticket?.title,
        mission.ticket?.description,
        ...(Array.isArray(mission.ticket?.acceptanceCriteria)
          ? mission.ticket.acceptanceCriteria
              .slice(0, 12)
              .map((criterion: unknown) => safeLabel(criterion, 1000))
          : []),
      ]
        .map((value) => safeLabel(value, 1000))
        .join(' '),
    ).slice(0, 150),
  )
  const relevance = (input: string) => new Set(words(input).filter((word) => terms.has(word))).size
  const { changes: diffs, provenance } = await gitEvidence(workspace, repositories, relevance, gaps)
  if (!provenance.length) gaps.push({ code: 'git-evidence-missing' })
  else if (!diffs.length) gaps.push({ code: 'git-no-visible-changes' })
  if (!scope.size) gaps.push({ code: 'explicit-sources-missing' })

  const network = graph(gaps)
  const files = new Map<string, ImpactFile>()
  const snapshots: Snapshot[] = []
  const sourceProvenance = []
  const repositoryPaths = provenance
    .slice()
    .sort((left, right) => right.path.length - left.path.length)
  function ensureFile(source: string, repo: RepositoryEvidence | undefined): ImpactFile {
    const existing = files.get(source)
    if (existing) return existing
    const kind = scope.get(source) ?? (isTest(source) ? 'test' : 'file')
    const repository = repo?.repository
    const id = network.ensureNode(kind, [source], { label: source, source, repository })
    const file = { id, source, kind, repository, repositoryPath: repo?.path ?? '.' }
    files.set(source, file)
    return file
  }
  const observedChanges = diffs.map((diff): ImpactChange => {
    const repo = repositoryPaths.find(
      ({ path, repository }) => repository === diff.repository && isWithin(path, diff.source),
    )
    const file = ensureFile(diff.source, repo)
    const baseLines = patchLines(diff.hunks, 'base')
    const headLines = patchLines(diff.hunks, 'head')
    if (diff.hunks.some(({ text }) => text.split('\n').length >= 18))
      gaps.push({ code: 'git-hunk-line-limit', source: diff.source })
    snapshots.push(
      { file, lines: headLines, version: 'head' },
      { file, lines: baseLines, version: 'base' },
    )
    return {
      id: key('change', diff.source, repo?.base, repo?.head, diff.status),
      nodeId: file.id,
      ...diagnostics({ ...diff, baseLines, headLines }, relevance),
      repositoryPath: repo?.path,
      commits: { base: repo?.base, head: repo?.head },
    }
  })
  for (const source of scope.keys()) {
    try {
      const raw = await boundedText(await scopedPath(workspace, source), limits.bytesPerSource)
      const content = redact(raw).replace(/\r\n?/g, '\n')
      const lines = content.split('\n')
      if (lines.at(-1) === '') lines.pop()
      const file = ensureFile(
        source,
        repositoryPaths.find(({ path }) => isWithin(path, source)),
      )
      sourceProvenance.push({
        source,
        kind: file.kind,
        version: 'workspace',
        sha256: hash(content),
      })
      if (
        lines.length > limits.linesPerSource ||
        lines.some((line) => line.length > limits.lineLength)
      )
        gaps.push({ code: 'impact-source-clipped', source })
      snapshots.push({
        file,
        lines: lines.slice(0, limits.linesPerSource).map((text, index) => ({
          line: index + 1,
          text: text.slice(0, limits.lineLength),
          version: 'workspace',
          edited: false,
        })),
        version: 'workspace',
      })
    } catch {
      gaps.push({ code: 'source-unavailable', source })
    }
  }
  const signals = associateSignals(snapshots, files, network, gaps)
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
  const tests = [...files.values()].filter(({ kind }) => kind === 'test').map(({ id }) => id)
  if (!tests.length) gaps.push({ code: 'existing-tests-unseen' })
  const risks = buildImpactRisks(changes, network, impactPaths, signals, snapshots, relevance, key)
  const uniqueGaps = [...new Map(gaps.map((gap) => [JSON.stringify(gap), gap])).values()].sort(
    (left, right) =>
      compare(left.code, right.code) || compare(left.source ?? '', right.source ?? ''),
  )
  return {
    schema: 1,
    mode: mission.mode,
    changes,
    nodes: [...network.nodes.values()],
    edges: [...network.edges.values()],
    impactPaths,
    risks,
    gaps: uniqueGaps,
    coverage: { status: 'unknown', tests },
    provenance: { repositories: provenance, files: sourceProvenance },
  }
}
