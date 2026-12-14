import type {
  EvidenceGap,
  FileChange,
  IndexStats,
  PatchHunk,
  RepositoryEvidence,
  RepositorySpec,
  SignalDefinition,
  SourceLine,
} from './evidence-types.js'
import {
  fileHistory,
  gitEvidence,
  isAncestor,
  resolveRef,
  validRef,
  verifyGitDirectory,
} from './git.js'
import { analyzeLines } from './impact-signals.js'
import {
  arrayOf,
  codeTokens,
  distinct,
  isEvidenceGap,
  isSignalDefinition,
  projectPath,
  text,
  tokens,
} from './intelligence-evidence.js'
import type { IntelligenceStore } from './intelligence-store.js'
import { cachedIndex, contentId } from './intelligence-store.js'
import { isRecord } from './safety.js'

export interface IndexedRepository extends RepositoryEvidence {
  directory: string
}

type PatchSide = 'base' | 'head'
export interface PatchLocation {
  side: PatchSide
  line: number
}
export type PatchSignal = PatchLocation & SignalDefinition & { value: string }
export interface PatchFeature {
  feature: keyof typeof changeSignals
  lines: PatchLocation[]
}

interface PatchSummary {
  lines: PatchLocation[]
  terms: string[]
  signals: PatchSignal[]
  features: PatchFeature[]
}

interface IndexedPatch extends PatchSummary {
  source: string
  status: string
  layer: FileChange['layer']
}

export interface IndexedChange extends IndexedPatch, RepositoryEvidence {}

interface GitRange {
  changes: IndexedPatch[]
  gaps: EvidenceGap[]
  available: boolean
}

export interface CommitBounds {
  knownGood?: string | undefined
  knownBad?: string | undefined
}

export interface CommitEvidence {
  commit: string
  repository: string
  path: string
  subject: string
  time: number
  sources: string[]
  range: { good: string; bad: string }
}

const fullHash = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/
const changeSignals = {
  access:
    /^(?:auth|authentication|authorization|authorize|permission|policy|role|session|guard|rbac|acl|permissao|acesso)$/,
  contract:
    /^(?:schema|migration|migrations|validation|validate|validator|serializ\w*|contract|transaction|contrato|validacao)$/,
  recovery: /^(?:timeout|retry|retries|fallback|exception|rollback|catch|falha)$/,
  dependency:
    /^(?:dependency|dependencies|lockfile|package|requirements|pom|gradle|cargo|gemfile)$/,
}

/** Test repository membership using project-relative paths. */
export const inside = (root: string, file: string) => root === '.' || file.startsWith(root + '/')
/** Remove the repository prefix from a project-relative file. */
export const fileInRepo = (root: string, file: string) =>
  root === '.' ? file : file.slice(root.length + 1)

function patchSnapshots(hunks: PatchHunk[]) {
  const edits: (PatchLocation & { terms: string[] })[] = []
  const snapshots: Record<PatchSide, SourceLine[]> = { base: [], head: [] }
  for (const hunk of hunks) {
    let old = hunk.oldStart
    let added = hunk.newStart
    for (const row of hunk.text.split('\n')) {
      const marker = row[0]
      if (marker !== '+' && marker !== '-' && marker !== ' ') continue
      const raw = row.slice(1)
      const update = (side: PatchSide, line: number, edited: boolean) => {
        if (!line) return
        snapshots[side].push({ text: raw, line, edited, version: side })
        if (edited) edits.push({ side, line, terms: codeTokens(raw) })
      }
      if (marker !== '+') update('base', old++, marker === '-')
      if (marker !== '-') update('head', added++, marker === '+')
    }
  }
  return { snapshots, edits }
}

function changesForPatch(source: string, hunks: PatchHunk[]): PatchSummary {
  const { snapshots, edits } = patchSnapshots(hunks)
  const signals: PatchSignal[] = []
  for (const side of ['base', 'head'] as const) {
    const lines = snapshots[side]
    analyzeLines(lines, source, 'file', ({ type, value, role, line, edited }) => {
      const identity = { type, value, role }
      if (
        edited &&
        type !== 'import' &&
        text(value, 180) === value &&
        signals.length < 24 &&
        isSignalDefinition(identity)
      )
        signals.push({ ...identity, line, side })
    })
  }
  const pathTerms = tokens(source)
  const features = (['access', 'contract', 'recovery', 'dependency'] as const).flatMap(
    (feature) => {
      const pattern = changeSignals[feature]
      const matching = edits.filter((edit) => edit.terms.some((term) => pattern.test(term)))
      return matching.length || pathTerms.some((term) => pattern.test(term))
        ? [{ feature, lines: matching.slice(0, 3).map(({ side, line }) => ({ side, line })) }]
        : []
    },
  )
  return {
    lines: edits.slice(0, 10).map(({ side, line }) => ({ side, line })),
    terms: distinct([
      ...pathTerms,
      ...signals.flatMap(({ value }) => tokens(value)),
      ...edits.flatMap(({ terms }) => terms),
    ]).slice(0, 120),
    signals,
    features,
  }
}

async function collectRange(root: string, repo: IndexedRepository): Promise<GitRange> {
  const gaps: EvidenceGap[] = []
  const result = await gitEvidence(
    root,
    [{ path: repo.path, name: repo.repository, base: repo.base, head: repo.head }],
    () => 0,
    gaps,
  )
  const changes = result.changes.flatMap(({ source, status, layer, hunks }) => {
    if (!projectPath(source) || projectPath(source) !== source) {
      gaps.push({ code: 'git-paths-omitted' })
      return []
    }
    return [{ source, status, layer, ...changesForPatch(source, hunks) }]
  })
  return { changes, gaps, available: result.provenance.length === 1 }
}

function isPatchLocation(value: unknown): value is PatchLocation {
  return (
    isRecord(value) &&
    (value.side === 'base' || value.side === 'head') &&
    typeof value.line === 'number'
  )
}

function isPatchSignal(value: unknown): value is PatchSignal {
  return (
    isRecord(value) &&
    isSignalDefinition(value) &&
    isPatchLocation(value) &&
    typeof value.value === 'string'
  )
}

function isPatchFeature(value: unknown): value is PatchFeature {
  return (
    isRecord(value) &&
    typeof value.feature === 'string' &&
    Object.hasOwn(changeSignals, value.feature) &&
    arrayOf(value.lines, isPatchLocation)
  )
}

function isIndexedPatch(value: unknown): value is IndexedPatch {
  return (
    isRecord(value) &&
    typeof value.source === 'string' &&
    typeof value.status === 'string' &&
    (value.layer === 'frontend' || value.layer === 'backend' || value.layer === 'unknown') &&
    arrayOf(value.lines, isPatchLocation) &&
    Array.isArray(value.terms) &&
    value.terms.every((term: unknown) => typeof term === 'string') &&
    arrayOf(value.signals, isPatchSignal) &&
    arrayOf(value.features, isPatchFeature)
  )
}

function decodeRange(value: unknown): GitRange | null {
  if (
    !isRecord(value) ||
    typeof value.available !== 'boolean' ||
    !arrayOf(value.changes, isIndexedPatch) ||
    !arrayOf(value.gaps, isEvidenceGap)
  )
    return null
  return { available: value.available, changes: value.changes, gaps: value.gaps }
}

function repositoryRequest(spec: RepositorySpec, seen: Set<string>) {
  const relative = projectPath(spec?.path, { dot: true })
  const key = process.platform === 'win32' ? relative?.toLowerCase() : relative
  if (!key || !relative || seen.has(key) || !validRef(spec?.base) || !validRef(spec?.head)) {
    return undefined
  }
  seen.add(key)
  const label = text(spec.name, 80) || relative

  return { relative, label, base: spec.base, head: spec.head }
}

type RepositoryRequest = NonNullable<ReturnType<typeof repositoryRequest>>
interface IndexContext {
  root: string
  store: IntelligenceStore | null
  stats: IndexStats
  gaps: EvidenceGap[]
}

async function loadRepository(
  { root, store, stats, gaps }: IndexContext,
  request: RepositoryRequest,
) {
  const { relative, label } = request
  const directory = await verifyGitDirectory(root, relative)
  const [base, head] = await Promise.all([
    resolveRef(directory, request.base),
    resolveRef(directory, request.head),
  ])
  const repo = { directory, path: relative, repository: label, base, head }
  const data = await cachedIndex(
    store,
    stats,
    gaps,
    contentId(['git', relative, label, base, head]),
    async () => {
      const result = await collectRange(root, repo)
      if (!result.available) throw Error('Metadados Git indisponíveis')
      return result
    },
    decodeRange,
    (entry) => !entry.gaps.some(({ code }) => code === 'git-patch-unavailable'),
  )
  return { repo, data }
}

/** Index bounded Git changes for the explicitly declared repositories. */
export async function indexGit(
  root: string,
  entries: readonly RepositorySpec[] | undefined,
  store: IntelligenceStore | null,
  stats: IndexStats,
  gaps: EvidenceGap[],
) {
  const specs: readonly RepositorySpec[] = Array.isArray(entries) ? entries : []
  if (specs.length > 4) gaps.push({ code: 'repository-limit' })
  const seen = new Set<string>()
  const repositories: IndexedRepository[] = []
  const changes: IndexedChange[] = []
  for (const spec of specs.slice(0, 4)) {
    const request = repositoryRequest(spec, seen)
    if (!request) {
      gaps.push({ code: 'invalid-git-scope' })
      continue
    }
    const { relative, label } = request
    try {
      const { repo, data } = await loadRepository({ root, store, stats, gaps }, request)
      const { base, head } = repo
      repositories.push(repo)
      gaps.push(...data.gaps)
      for (const change of data.changes)
        changes.push({ ...change, repository: label, path: relative, base, head })
    } catch {
      gaps.push({ code: 'git-unavailable', source: label })
    }
  }
  if (!repositories.length) gaps.push({ code: 'git-evidence-missing' })
  else if (!changes.length) gaps.push({ code: 'git-no-visible-changes' })
  return { repositories, changes }
}

async function candidateRange(
  repo: IndexedRepository,
  knownGood: string | undefined,
  knownBad: string | undefined,
) {
  const { directory, base, head } = repo
  const [good, bad] = await Promise.all([
    knownGood ? resolveRef(directory, knownGood) : base,
    knownBad ? resolveRef(directory, knownBad) : head,
  ])
  await isAncestor(directory, base, good)
  await isAncestor(directory, good, bad)
  await isAncestor(directory, bad, head)
  return { good, bad }
}

interface HistoryContext {
  repo: IndexedRepository
  range: CommitEvidence['range']
  commits: Map<string, CommitEvidence>
  gaps: EvidenceGap[]
}

async function collectFileHistory({ repo, range, commits, gaps }: HistoryContext, source: string) {
  try {
    const log = await fileHistory(
      repo.directory,
      range.good,
      range.bad,
      fileInRepo(repo.path, source),
    )
    const rows = log.trimEnd().split('\n').filter(Boolean)
    if (rows.length > 40) gaps.push({ code: 'commit-candidate-limit', source })
    for (const row of rows.slice(0, 40)) {
      const [hash, time, title] = row.split('\0')
      if (!hash || !time || !fullHash.test(hash) || !/^\d{1,12}$/.test(time)) continue
      const key = repo.path + ':' + hash
      const previous = commits.get(key)
      if (previous) previous.sources.push(source)
      else
        commits.set(key, {
          commit: hash,
          repository: repo.repository,
          path: repo.path,
          subject: text(title, 180),
          time: Number(time),
          sources: [source],
          range,
        })
    }
  } catch {
    gaps.push({ code: 'commit-log-unavailable', source })
  }
}

/** Collect bounded commit candidates for eligible files. */
export async function commitsForFiles(
  repositories: IndexedRepository[],
  files: string[],
  { knownGood, knownBad }: CommitBounds,
  gaps: EvidenceGap[],
) {
  if ((knownGood || knownBad) && repositories.length !== 1) {
    gaps.push({ code: 'commit-bounds-need-single-repository' })
    return []
  }
  const commits = new Map<string, CommitEvidence>()
  const pathsByLength = repositories
    .slice()
    .sort((left, right) => right.path.length - left.path.length)
  for (const repo of pathsByLength) {
    const selected = files.filter(
      (source) => pathsByLength.find(({ path }) => inside(path, source)) === repo,
    )
    if (!selected.length) continue
    let range
    try {
      range = await candidateRange(repo, knownGood, knownBad)
    } catch {
      gaps.push({ code: 'commit-range-unavailable-or-diverged', source: repo.repository })
      continue
    }
    const context = { repo, range, commits, gaps }
    for (const source of selected) await collectFileHistory(context, source)
  }
  return [...commits.values()]
}
