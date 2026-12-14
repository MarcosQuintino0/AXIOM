import { realpath } from 'node:fs/promises'
import path from 'node:path'

import type { DiagnosisInput } from '../context/intelligence-analysis.js'
import { diagnoseCause, predictRisk } from '../context/intelligence-analysis.js'
import {
  declaredFiles,
  declaredRules,
  indexFiles,
  schemaDefinitions,
  text,
} from '../context/intelligence-evidence.js'
import { indexGit } from '../context/intelligence-git.js'
import type { Invalidation, KnowledgeGraph } from '../context/intelligence-graph.js'
import { assembleGraph, invalidated, retrieve } from '../context/intelligence-graph.js'
import { confirmedHistory } from '../context/intelligence-history.js'
import { contentId, openIntelligenceStore } from '../context/intelligence-store.js'
import { isRecord, redact, scopedPath } from '../context/safety.js'
import type {
  EvidenceGap,
  FileKind,
  IndexStats,
  RepositoryEvidence,
} from '../contracts/evidence.js'
import { save } from '../core/persistence/json.js'
import { requireThat as check } from '../core/shared/assertions.js'
import { now } from '../core/shared/clock.js'
import type { Mission, RunContext } from '../core/types.js'

export type IntelligenceCommand = 'graph' | 'predict' | 'diagnose'

interface ResultIdentity {
  schema: number
  project: string | null
  version: string | null
  revision: string
  gaps: EvidenceGap[]
}

type GraphDetails = ReturnType<typeof retrieve> & {
  invalidations: Invalidation[]
  index: IndexStats
  repositories: RepositoryEvidence[]
}
type PredictDetails = ReturnType<typeof predictRisk>
type DiagnoseDetails = Awaited<ReturnType<typeof diagnoseCause>>

export interface IntelligenceResultMap {
  graph: ResultIdentity & GraphDetails
  predict: ResultIdentity & PredictDetails
  diagnose: ResultIdentity & DiagnoseDetails
}
type IntelligenceResult = IntelligenceResultMap[IntelligenceCommand]
type Totals = ReturnType<typeof retrieve>['totals']

interface IntelligenceOverview extends Totals {
  at: string
  version: string | null
  revision: string
  gaps: number
  risks?: number
  candidates?: number
  artifact?: string
  stale?: boolean
}

function isCommand(value: string): value is IntelligenceCommand {
  return value === 'graph' || value === 'predict' || value === 'diagnose'
}
const revisionFormat = 1

function missionIdentity(raw: unknown) {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 160 || redact(raw) !== raw) return null
  return raw
}

function optionalText(value: unknown): value is string | undefined {
  return value === undefined || (typeof value === 'string' && value.length <= 1200)
}

function optionalList(values: unknown, max: number): values is string[] | undefined {
  return (
    values === undefined ||
    (Array.isArray(values) &&
      values.length <= max &&
      values.every((value: unknown) => typeof value === 'string' && value.length <= 500))
  )
}

function checkOptions(
  cmd: IntelligenceCommand,
  input: unknown,
  version: string | null,
): asserts input is Record<string, unknown> {
  check(isRecord(input), 'Envie um objeto JSON')
  const allowed = [
    'query',
    'limit',
    'version',
    ...(cmd === 'diagnose' ? ['symptom', 'files', 'runIds', 'knownGood', 'knownBad'] : []),
  ]
  check(
    Object.keys(input).every((key) => allowed.includes(key)),
    'Opção de inteligência inválida',
  )
  check(
    input.version === undefined || input.version === version,
    'Use a versão declarada na missão',
  )
}

function resultLimit(cmd: IntelligenceCommand, input: Record<string, unknown>) {
  const limit = input.limit ?? (cmd === 'graph' ? 30 : 12)
  check(
    typeof limit === 'number' && Number.isSafeInteger(limit) && limit >= 1 && limit <= 100,
    'Informe limit entre 1 e 100',
  )
  return limit
}

function options(
  cmd: IntelligenceCommand,
  input: unknown,
  mission: Mission,
  version: string | null,
): DiagnosisInput {
  checkOptions(cmd, input, version)
  const limit = resultLimit(cmd, input)
  const { query: requested, symptom, knownGood, knownBad, files, runIds } = input
  check(
    optionalText(requested) &&
      optionalText(symptom) &&
      optionalText(knownGood) &&
      optionalText(knownBad),
    'Texto de entrada inválido',
  )
  check(optionalList(files, 12), 'Lista inválida em files')
  check(optionalList(runIds, 8), 'Lista inválida em runIds')
  const query = text(requested ?? symptom ?? (cmd === 'graph' ? '' : mission.prompt), 1200)
  return {
    query,
    limit,
    files: files ?? [],
    runIds: [...new Set(runIds ?? [])],
    knownGood,
    knownBad,
  }
}

function uniqueGaps(gaps: EvidenceGap[]) {
  return [...new Map(gaps.map((gap) => [contentId(gap), gap])).values()].sort(
    (a, b) => a.code.localeCompare(b.code) || (a.source ?? '').localeCompare(b.source ?? ''),
  )
}

function publish(
  ctx: RunContext,
  cmd: IntelligenceCommand,
  result: IntelligenceResult,
  { artifact, totals }: { artifact: string | undefined; totals: Totals },
) {
  const overview: IntelligenceOverview = {
    at: now(),
    version: result.version,
    revision: result.revision,
    nodes: totals.nodes,
    edges: totals.edges,
    contradictions: totals.contradictions,
    gaps: result.gaps.length,
  }
  if ('risksTotal' in result) overview.risks = result.risksTotal
  if ('candidatesTotal' in result) overview.candidates = result.candidatesTotal
  if (artifact) overview.artifact = artifact
  const records: Partial<Record<IntelligenceCommand, IntelligenceOverview>> =
    (ctx.state.intelligence ??= {})
  for (const record of Object.values(records)) record.stale = record.revision !== result.revision
  records[cmd] = overview
}

interface IndexSession {
  ctx: RunContext
  workspace: string
  project: string | null
  version: string | null
  files: Map<string, FileKind>
  gaps: EvidenceGap[]
  stats: IndexStats
  collected: number
}

type ProjectStore = Awaited<ReturnType<typeof openIntelligenceStore>>

async function indexGraph(
  { ctx, workspace, project, version, files, gaps, stats }: IndexSession,
  store: ProjectStore,
) {
  const { mission } = ctx
  const context = { store, stats, gaps }
  const indexed = await indexFiles(workspace, files, context)
  const rules = declaredRules(
    mission,
    new Map(indexed.map((file) => [file.source, file])),
    version,
    gaps,
  )
  const git = await indexGit(workspace, mission.repositories, context)
  const repositories = git.repositories
  const metadata = await schemaDefinitions(workspace, mission.database, gaps)
  const confirmed = await confirmedHistory({ ...ctx, root: workspace }, project, version, gaps)
  const graph = assembleGraph({
    indexed,
    repositories,
    changes: git.changes,
    rules: [...rules, ...confirmed.rules],
    history: confirmed.history,
    metadata,
    version,
    gaps,
  })
  return { graph, repositories }
}

function persistGraph(
  { ctx: { mission }, version, files, gaps, stats, collected }: IndexSession,
  store: ProjectStore,
  graph: KnowledgeGraph,
  revision: string,
) {
  if (!store) return []
  const scope = contentId([
    version,
    [...files].sort(),
    mission.repositories ?? [],
    mission.database ?? null,
  ])
  try {
    const previous = store.commit(scope, revision, graph, collected)
    stats.persisted = true
    return invalidated(previous, graph, revision, gaps)
  } catch {
    gaps.push({ code: 'project-index-write-unavailable' })
    return []
  }
}

async function buildRevision(ctx: RunContext, project: string | null, version: string | null) {
  const { mission } = ctx
  const collected = Date.now()
  const workspace = await realpath(ctx.root)
  const gaps: EvidenceGap[] = []
  const files = declaredFiles(mission, gaps)
  const stats = { indexed: 0, reused: 0, persisted: false }
  const store = await openIntelligenceStore({ ...ctx, root: workspace }, project, version, gaps)
  if (mission.blind) gaps.push({ code: 'blind-history-disabled' })
  else if (!project || !version) gaps.push({ code: 'project-or-version-undeclared' })

  const session = { ctx, workspace, project, version, files, gaps, stats, collected }
  try {
    const { graph, repositories } = await indexGraph(session, store)
    const revision = contentId([revisionFormat, project, version, graph])
    const invalidations = persistGraph(session, store, graph, revision)
    return { ...session, graph, repositories, revision, invalidations }
  } finally {
    store?.close()
  }
}

type Revision = Awaited<ReturnType<typeof buildRevision>>

async function commandDetails(
  cmd: IntelligenceCommand,
  opts: DiagnosisInput,
  { ctx, graph, invalidations, stats, gaps, repositories, files }: Revision,
): Promise<GraphDetails | PredictDetails | DiagnoseDetails> {
  if (cmd === 'graph') {
    return {
      ...retrieve(graph, opts.query, opts.limit),
      invalidations,
      index: stats,
      repositories: graph.repositories,
    }
  } else if (cmd === 'predict') {
    return predictRisk(graph, opts.query, opts.limit, gaps)
  } else {
    return await diagnoseCause(ctx, { graph, repositories, declared: files, gaps }, opts)
  }
}

async function writeArtifact(
  { ctx, workspace, gaps }: Revision,
  cmd: IntelligenceCommand,
  contents: Omit<ResultIdentity, 'gaps'>,
) {
  if (ctx.mission.blind) return undefined
  try {
    const directory = await scopedPath(workspace, '.qa')
    check(
      (await realpath(ctx.dir)) === (await realpath(directory)),
      'Pasta de inteligência inválida',
    )
    const artifact = 'intelligence-' + cmd + '.json'
    save(path.join(directory, artifact), { ...contents, gaps: uniqueGaps(gaps) })
    return artifact
  } catch {
    gaps.push({ code: 'intelligence-artifact-unavailable' })
    return undefined
  }
}

/** Build, query, or diagnose from the mission's scoped evidence graph. */
export function intelligence<Command extends IntelligenceCommand>(
  ctx: RunContext,
  cmd: Command,
  input?: unknown,
): Promise<IntelligenceResultMap[Command]>
export function intelligence(
  ctx: RunContext,
  cmd: string,
  input?: unknown,
): Promise<IntelligenceResult>
export async function intelligence(
  ctx: RunContext,
  cmd: string,
  input: unknown = {},
): Promise<IntelligenceResult> {
  check(isCommand(cmd), 'Comando de inteligência desconhecido')
  const { mission } = ctx
  const project = missionIdentity(mission.project)
  const version = missionIdentity(mission.version)
  const opts = options(cmd, input, mission, version)
  const snapshot = await buildRevision(ctx, project, version)
  const { graph, gaps, revision } = snapshot
  const common = { schema: revisionFormat, project, version, revision }
  const totals = {
    nodes: graph.nodes.length,
    edges: graph.edges.length,
    contradictions: graph.contradictions.length,
  }
  const details = await commandDetails(cmd, opts, snapshot)
  const artifact = await writeArtifact(snapshot, cmd, { ...common, ...details })
  const result = { ...common, ...details, gaps: uniqueGaps(gaps) }
  publish(ctx, cmd, result, { artifact, totals })
  return result
}
