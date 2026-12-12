import { realpath } from 'node:fs/promises'
import path from 'node:path'
import { now, requireThat as check, save } from '../core/store.mjs'
import { diagnoseCause, predictRisk } from '../context/intelligence-analysis.mjs'
import { declaredFiles, declaredRules, indexFiles, schemaDefinitions, text } from '../context/intelligence-evidence.mjs'
import { indexGit } from '../context/intelligence-git.mjs'
import { assembleGraph, invalidated, retrieve } from '../context/intelligence-graph.mjs'
import { confirmedHistory } from '../context/intelligence-history.mjs'
import { contentId, openIntelligenceStore } from '../context/intelligence-store.mjs'
import { redact, scopedPath } from '../context/safety.mjs'

const commands = new Set(['graph', 'predict', 'diagnose'])
const revisionFormat = 1

function missionIdentity(raw) {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > 160 || redact(raw) !== raw) return null
  return raw
}

function options(cmd, input, mission, version) {
  check(input && typeof input === 'object' && !Array.isArray(input), 'Envie um objeto JSON')
  const allowed = ['query', 'limit', 'version', ...(cmd === 'diagnose' ? ['symptom', 'files', 'runIds', 'knownGood', 'knownBad'] : [])]
  check(Object.keys(input).every((key) => allowed.includes(key)), 'Opção de inteligência inválida')
  check(input.version === undefined || input.version === version, 'Use a versão declarada na missão')
  const limit = input.limit ?? (cmd === 'graph' ? 30 : 12)
  check(Number.isSafeInteger(limit) && limit >= 1 && limit <= 100, 'Informe limit entre 1 e 100')
  for (const value of [input.query, input.symptom, input.knownGood, input.knownBad])
    check(value === undefined || (typeof value === 'string' && value.length <= 1200), 'Texto de entrada inválido')
  for (const [values, label, max] of [[input.files, 'files', 12], [input.runIds, 'runIds', 8]])
    check(values === undefined || (Array.isArray(values) && values.length <= max &&
      values.every((value) => typeof value === 'string' && value.length <= 500)), 'Lista inválida em ' + label)
  const query = text(input.query ?? input.symptom ?? (cmd === 'graph' ? '' : mission.prompt), 1200)
  return { ...input, query, limit, files: input.files ?? [], runIds: [...new Set(input.runIds ?? [])] }
}

function uniqueGaps(gaps) {
  return [...new Map(gaps.map((gap) => [contentId(gap), gap])).values()]
    .sort((a, b) => a.code.localeCompare(b.code) || (a.source ?? '').localeCompare(b.source ?? ''))
}

function publish(ctx, cmd, result, artifact, totals) {
  const overview = {
    at: now(), version: result.version, revision: result.revision,
    nodes: totals.nodes, edges: totals.edges, contradictions: totals.contradictions, gaps: result.gaps.length,
  }
  if (cmd === 'predict') overview.risks = result.risksTotal
  if (cmd === 'diagnose') overview.candidates = result.candidatesTotal
  if (artifact) overview.artifact = artifact
  ctx.state.intelligence ??= {}
  for (const record of Object.values(ctx.state.intelligence)) record.stale = record.revision !== result.revision
  ctx.state.intelligence[cmd] = overview
}

export async function intelligence(ctx, cmd, input = {}) {
  check(commands.has(cmd), 'Comando de inteligência desconhecido')
  const { mission } = ctx
  const project = missionIdentity(mission.project)
  const version = missionIdentity(mission.version)
  const opts = options(cmd, input, mission, version)
  const collected = Date.now()
  const workspace = await realpath(ctx.root)
  const gaps = []
  const files = declaredFiles(mission, gaps)
  const stats = { indexed: 0, reused: 0, persisted: false }
  const store = await openIntelligenceStore({ ...ctx, root: workspace }, project, version, gaps)
  if (mission.blind) gaps.push({ code: 'blind-history-disabled' })
  else if (!project || !version) gaps.push({ code: 'project-or-version-undeclared' })
  let graph, revision, invalidations = [], repositories
  try {
    const indexed = await indexFiles(workspace, files, store, stats, gaps)
    const rules = declaredRules(mission, new Map(indexed.map((file) => [file.source, file])), version, gaps)
    const git = await indexGit(workspace, mission.repositories, store, stats, gaps)
    repositories = git.repositories
    const metadata = await schemaDefinitions(workspace, mission.database, gaps)
    const confirmed = await confirmedHistory({ ...ctx, root: workspace }, project, version, gaps)
    graph = assembleGraph({
      indexed, repositories, changes: git.changes, rules: [...rules, ...confirmed.rules],
      history: confirmed.history, metadata, version, gaps,
    })
    revision = contentId([revisionFormat, project, version, graph])
    if (store) {
      const scope = contentId([version, [...files].sort(), mission.repositories ?? [], mission.database ?? null])
      try {
        const previous = store.commit(scope, revision, graph, collected)
        stats.persisted = true
        invalidations = invalidated(previous, graph, revision, gaps)
      } catch {
        gaps.push({ code: 'project-index-write-unavailable' })
      }
    }
  } finally {
    store?.close()
  }
  const common = { schema: revisionFormat, project, version, revision }
  const totals = { nodes: graph.nodes.length, edges: graph.edges.length, contradictions: graph.contradictions.length }
  let details
  if (cmd === 'graph') {
    details = { ...retrieve(graph, opts.query, opts.limit), invalidations, index: stats, repositories: graph.repositories }
  } else if (cmd === 'predict') {
    details = predictRisk(graph, opts.query, opts.limit, gaps)
  } else {
    details = await diagnoseCause(ctx, graph, repositories, files, opts, gaps)
  }
  let artifact
  if (!mission.blind) {
    try {
      const directory = await scopedPath(workspace, '.qa')
      check(await realpath(ctx.dir) === await realpath(directory), 'Pasta de inteligência inválida')
      artifact = 'intelligence-' + cmd + '.json'
      save(path.join(directory, artifact), { ...common, ...details, gaps: uniqueGaps(gaps) })
    } catch {
      artifact = undefined
      gaps.push({ code: 'intelligence-artifact-unavailable' })
    }
  }
  const result = { ...common, ...details, gaps: uniqueGaps(gaps) }
  publish(ctx, cmd, result, artifact, totals)
  return result
}
