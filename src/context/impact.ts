import { realpath, stat } from 'node:fs/promises'
import path from 'node:path'

import type {
  EvidenceGap,
  FileChange,
  FileKind,
  MissionSources,
  PatchHunk,
  Relevance,
  RepositoryEvidence,
  RepositorySpec,
} from './evidence-types.js'
import { gitEvidence } from './git.js'
import { fact, hash, key, limits } from './impact/evidence.js'
import { associateSignals, changePaths, graph, type ImpactNetwork } from './impact/graph.js'
import { buildImpactRisks } from './impact-risks.js'
import type { ImpactChange, ImpactFile, Snapshot, SnapshotLine } from './impact-types.js'
import { boundedText, redact, safeLabel, safeRelative, scopedPath } from './safety.js'
import { isTest, words } from './sources.js'

export type { ImpactNetwork } from './impact/graph.js'
export type {
  EvidenceKey,
  ImpactChangeWithCoverage,
  ImpactEvidence,
  ImpactPath,
  SignalsByFile,
  Snapshot,
} from './impact-types.js'

function firstCriteria(input: unknown): unknown[] {
  if (!Array.isArray(input)) return []
  const criteria: unknown[] = input
  return criteria.slice(0, 12)
}

interface ImpactOptions {
  root?: string
  mission?: MissionSources
}

const isWithin = (root: string, source: string) => root === '.' || source.startsWith(`${root}/`)
const compare = (left: string, right: string) => (left < right ? -1 : left > right ? 1 : 0)

function selectedRepositories(
  entries: readonly RepositorySpec[] | undefined,
  gaps: EvidenceGap[],
): RepositorySpec[] {
  if (!Array.isArray(entries)) return []
  if (entries.length > 4) gaps.push({ code: 'repository-limit' })
  const seen = new Set<string>()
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

function declareSource(
  sources: Map<string, FileKind>,
  requested: unknown,
  kind: FileKind,
  gaps: EvidenceGap[],
) {
  const source = safeRelative(requested)
  if (!source) gaps.push({ code: 'source-path-omitted' })
  else if (!sources.has(source)) sources.set(source, isTest(source) ? 'test' : kind)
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
      declareSource(sources, requested, kind, gaps)
    }
  }
  if (sources.size > limits.sources) gaps.push({ code: 'source-limit' })
  return new Map([...sources].slice(0, limits.sources))
}

function patchRows(hunk: PatchHunk, version: 'base' | 'head') {
  const include = version === 'base' ? '-' : '+'
  let line = version === 'base' ? hunk.oldStart : hunk.newStart
  const rows: SnapshotLine[] = []
  for (const row of hunk.text.split('\n')) {
    if (row[0] !== include && row[0] !== ' ') continue
    rows.push({ line: line++, text: row.slice(1), version, edited: row[0] === include })
  }
  return rows
}

function patchLines(hunks: PatchHunk[], version: 'base' | 'head') {
  const lines = new Map<number, SnapshotLine>()
  for (const hunk of hunks) {
    for (const row of patchRows(hunk, version)) {
      if (row.line > 0 && !lines.has(row.line)) lines.set(row.line, row)
    }
  }
  return [...lines.values()].sort((left, right) => left.line - right.line)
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

function impactRelevance(mission: MissionSources, query: unknown): Relevance {
  const terms = new Set(
    words(
      [
        query,
        mission.prompt,
        mission.ticket?.title,
        mission.ticket?.description,
        ...firstCriteria(mission.ticket?.acceptanceCriteria),
      ]
        .map((value) => safeLabel(value, 1000))
        .join(' '),
    ).slice(0, 150),
  )
  return (input: string) => new Set(words(input).filter((word) => terms.has(word))).size
}

function sourceIndex(
  scope: Map<string, FileKind>,
  provenance: RepositoryEvidence[],
  network: ImpactNetwork,
  gaps: EvidenceGap[],
) {
  const files = new Map<string, ImpactFile>()
  const snapshots: Snapshot[] = []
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

  return { ensureFile, repositoryPaths, files, snapshots, gaps }
}

type SourceIndex = ReturnType<typeof sourceIndex>

function observeChanges(
  diffs: FileChange[],
  { repositoryPaths, ensureFile, snapshots, gaps }: SourceIndex,
  relevance: Relevance,
) {
  return diffs.map((diff): ImpactChange => {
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
}

async function workspaceSnapshots(
  workspace: string,
  scope: Map<string, FileKind>,
  { repositoryPaths, ensureFile, snapshots, gaps }: SourceIndex,
) {
  const sourceProvenance = []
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

  return sourceProvenance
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

  const relevance = impactRelevance(mission, query)
  const { changes: diffs, provenance } = await gitEvidence(workspace, repositories, relevance, gaps)
  if (!provenance.length) gaps.push({ code: 'git-evidence-missing' })
  else if (!diffs.length) gaps.push({ code: 'git-no-visible-changes' })
  if (!scope.size) gaps.push({ code: 'explicit-sources-missing' })

  const network = graph(gaps)

  const index = sourceIndex(scope, provenance, network, gaps)
  const observedChanges = observeChanges(diffs, index, relevance)
  const sourceProvenance = await workspaceSnapshots(workspace, scope, index)
  const { files, snapshots } = index
  const signals = associateSignals(snapshots, files, network, gaps)
  const { changes, impactPaths } = changePaths(network, observedChanges, gaps)
  const tests = [...files.values()].filter(({ kind }) => kind === 'test').map(({ id }) => id)
  if (!tests.length) gaps.push({ code: 'existing-tests-unseen' })
  const risks = buildImpactRisks(
    { changes, network, impactPaths, signals, snapshots },
    relevance,
    key,
  )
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
