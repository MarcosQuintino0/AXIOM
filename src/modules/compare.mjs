import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { now, requireThat as check, save } from '../core/store.mjs'
import { runExperiment } from '../tools/browser.mjs'
import { verified } from './investigation.mjs'
import { remaining } from './planning.mjs'
import { databaseReader } from './database.mjs'
import { cleanText, validateFixture } from './lifecycle-regression.mjs'
import {
  checkShape, checkText, comparisonDatabases, comparisonTargets, comparisonViewports, localDirectory, prepareSteps,
  readArtifact, sealArtifact, validateCompareSteps, validateVersionCheck,
} from './compare-scope.mjs'
import { compareObservations, validateChecks, validatePath, validatePreconditions } from './compare-observations.mjs'

const comparisonId = /^C[1-9]\d*$/
const experimentId = /^E[1-9]\d*$/
const sides = ['baseline', 'candidate']
const executionStatuses = ['passed', 'failed', 'error']
const verdicts = ['unchanged', 'regression', 'expected-change', 'inconclusive']
const getMessage = error => cleanText(String(error?.message ?? error)).slice(0, 400)

function sourcePlan(ctx, input) {
  if (input.replay === undefined) return { steps: input.steps }
  check(input.steps === undefined && typeof input.replay === 'string' && experimentId.test(input.replay), 'Use steps ou o ID de um replay local')
  const run = ctx.state.runs.find(row => row.id === input.replay)
  check(run?.planHash && run.resultHash && ['passed', 'failed'].includes(run.status), 'O replay exige um experimento local com plano e resultado concluídos')
  const plan = verified(ctx.dir, run, 'plan')
  const result = verified(ctx.dir, run, 'result')
  check(result.status === run.status && Array.isArray(plan.steps) && run.steps === plan.steps.length, 'O replay tem metadados incompatíveis com a evidência')
  return { steps: plan.steps, source: plan.source,
    replay: { id: run.id, planHash: run.planHash, resultHash: run.resultHash } }
}

function list(history) {
  return { comparisons: history.map(({ id, baseline, candidate, started, finished, status, counts, runs }) => ({
    id, baseline, candidate, started, finished, status: status === 'started' ? 'interrupted' : status,
    counts, executions: runs.length,
  })) }
}

function detail(parent, history, id) {
  check(typeof id === 'string' && comparisonId.test(id), 'ID de comparação inválido')
  const entry = history.find(row => row.id === id)
  check(entry, 'Comparação desconhecida')
  const directory = join(parent, id)
  localDirectory(parent)
  localDirectory(directory)
  const request = JSON.parse(readArtifact(directory, entry.request).toString('utf8'))
  for (const run of entry.runs) {
    if (run.plan) readArtifact(directory, run.plan, false)
    if (run.result) readArtifact(directory, run.result, false)
    for (const receipt of Object.values(run.artifacts ?? {})) readArtifact(directory, receipt, false)
  }
  if (!entry.result) return { ...entry, status: 'interrupted', request }
  const result = JSON.parse(readArtifact(directory, entry.result).toString('utf8'))
  for (const view of result.viewports) {
    for (const check of view.observations) {
      if (check.visual?.difference) readArtifact(directory, check.visual.difference, false)
    }
  }
  return { ...result, request, receipt: entry.result }
}

function outputArtifacts(directory, relative, result) {
  const found = {}
  function include(id, reportedPath, file) {
    if (reportedPath === undefined) return
    const path = `${relative}/${file}`
    check(typeof reportedPath === 'string' && resolve(reportedPath) === resolve(directory, path), 'Artefato fora do diretório da execução')
    found[id] = sealArtifact(directory, path)
  }
  const files = result.artifacts ?? {}
  include('screenshot', files.screenshot, 'screenshot.png')
  include('log', files.log, 'log.json')
  include('trace-primary', files.traces?.primary, 'trace.zip')
  include('trace-secondary', files.traces?.secondary, 'trace-secondary.zip')
  if (!files.traces && files.trace) include('trace', files.trace, 'trace.zip')
  for (const observation of result.observations ?? []) {
    if (observation.action === 'download' && Number.isSafeInteger(observation.step) && observation.step > 0) {
      const file = `download-${observation.step}`
      include(file, observation.value?.artifact, `${file}.csv`)
    }
  }
  return found
}

async function execute(ctx, runner, entry, directory, task, readers) {
  const budget = remaining(ctx)
  const left = Date.parse(ctx.state.opened) + (ctx.mission.budget?.maxMinutes ?? 20) * 60000 - Date.now()
  if (budget.stop || left <= 0) return { ...task, status: 'skipped' }
  const { side, attempt, viewport, steps, indexes, layoutStep, versionStep, version, url } = task
  const id = `R${entry.runs.length + 1}`
  const relative = id.toLowerCase()
  const outDir = join(directory, relative)
  mkdirSync(outDir)
  const run = { id, side, viewport: viewport.id, attempt, steps: steps.length, started: now(), status: 'interrupted' }
  save(join(outDir, 'plan.json'), { side, version, url, steps, indexes, layoutStep, versionStep })
  run.plan = sealArtifact(directory, `${relative}/plan.json`)
  entry.runs.push(run)
  ctx.flush()

  let result
  try {
    result = await runner({ url, steps, outDir, timeoutMs: Math.min(45000, left), databaseReader: readers[side] })
    check(executionStatuses.includes(result.status), 'Estado inválido do executor')
  } catch (error) {
    result = { status: 'error', error: { action: 'runner', message: getMessage(error) } }
  }
  run.status = result.status
  run.finished = now()
  try {
    save(join(outDir, 'result.json'), result)
    run.result = sealArtifact(directory, `${relative}/result.json`)
    run.artifacts = outputArtifacts(directory, relative, result)
  } catch (error) {
    run.evidenceError = getMessage(error)
  }
  ctx.flush()
  let verifiedResult
  if (run.result && !run.evidenceError) {
    verifiedResult = JSON.parse(readArtifact(directory, run.result).toString('utf8'))
  }
  return { ...run, version, origin: new URL(url).origin, indexes, layoutStep, versionStep,
    artifactsVerified: Boolean(verifiedResult), result: verifiedResult }
}

function groupVerdict(statuses) {
  if (statuses.includes('regression')) return 'regression'
  if (statuses.includes('inconclusive')) return 'inconclusive'
  if (statuses.includes('expected-change')) return 'expected-change'
  return 'unchanged'
}

export async function compare(ctx, input = {}, runner = runExperiment) {
  const history = ctx.state.comparisons ?? []
  const parent = join(ctx.dir, 'comparisons')
  checkShape(input, ['id', 'candidate', 'fixture', 'steps', 'replay', 'viewports', 'checks', 'repeats', 'source'], 'compare')
  if (!Object.keys(input).length) return list(history)
  if (Object.hasOwn(input, 'id')) {
    check(Object.keys(input).length === 1, 'Consulte o histórico somente pelo ID')
    localDirectory(ctx.dir)
    return detail(parent, history, input.id)
  }
  const budget = remaining(ctx)
  check(!budget.stop, 'Sessão fechada ou orçamento esgotado')
  validateFixture(input)
  const targets = comparisonTargets(ctx.mission, input.candidate)
  const baseline = new URL(targets.baseline.url)
  const plan = sourcePlan(ctx, input)
  validateCompareSteps(plan.steps, baseline)
  const assertionSource = input.source ?? plan.source
  if (assertionSource !== undefined) checkText(assertionSource, 'source')
  const repeats = input.repeats ?? 2
  check(Number.isInteger(repeats) && repeats >= 2 && repeats <= 5, 'Use de duas a cinco repetições por versão e viewport')
  checkShape(input.fixture, ['id', 'setup', 'synthetic', 'isolated', 'preconditions'], 'fixture')
  const fixture = {
    id: checkText(input.fixture.id, 'fixture.id', 180), setup: checkText(input.fixture.setup, 'fixture.setup'),
    synthetic: input.fixture.synthetic, isolated: input.fixture.isolated,
    preconditions: validatePreconditions(input.fixture.preconditions ?? [], plan.steps),
  }
  check(fixture.synthetic === true && fixture.isolated === true, 'Confirme massa sintética e isolada para as duas versões')
  const allowedFixtures = ctx.mission.comparison?.fixtures
  if (allowedFixtures !== undefined) check(Array.isArray(allowedFixtures) && allowedFixtures.includes(fixture.id), 'Massa fora do escopo da missão')
  const checks = validateChecks(input.checks, plan.steps, repeats)
  const viewports = comparisonViewports(input.viewports, plan.steps)
  const versionCheck = validateVersionCheck(ctx.mission.comparison?.versionCheck, baseline)
  if (versionCheck) validatePath(versionCheck.path)
  const databases = await comparisonDatabases(ctx, targets, plan.steps.some(step => step.action === 'database'))
  const readers = Object.fromEntries(Object.entries(databases).map(([side, path]) => [side,
    databaseReader({ ...ctx, mission: { ...ctx.mission, database: { ...ctx.mission.database, path } } })]))
  const tasks = viewports.map(viewport => ({ viewport, runs: Array.from({ length: repeats }, (_, i) => {
    const order = i % 2 ? [...sides].reverse() : sides
    return order.map(side => ({
      side, attempt: i + 1, viewport, ...targets[side],
      ...prepareSteps(plan.steps, baseline, targets[side], viewport, versionCheck, fixture.preconditions),
    }))
  }).flat() }))
  const executions = tasks.flatMap(view => view.runs)
  check(executions.length <= budget.runs && executions.reduce((count, run) => count + run.steps.length, 0) <= budget.steps,
    'Orçamento insuficiente para comparar e repetir as duas versões')

  localDirectory(ctx.dir)
  localDirectory(parent)
  mkdirSync(parent, { recursive: true })
  const id = `C${history.length + 1}`
  const directory = join(parent, id)
  mkdirSync(directory)
  const request = { schema: 1, id, ...targets, fixture, source: assertionSource, replay: plan.replay,
    steps: plan.steps, viewports, checks, repeats, versionCheck }
  save(join(directory, 'request.json'), request)
  const entry = { id, started: now(), status: 'started', ...targets, fixture: { id: fixture.id }, runs: [],
    request: sealArtifact(directory, 'request.json') }
  history.push(entry)
  ctx.state.comparisons = history
  ctx.flush()

  const views = []
  for (const { viewport, runs } of tasks) {
    const completed = []
    for (const task of runs) completed.push(await execute(ctx, runner, entry, directory, task, readers))
    const groups = sides.map(side => completed.filter(run => run.side === side))
    const saveDiff = (checkId, image) => {
      const relative = `diff-${views.length + 1}-${checks.findIndex(item => item.id === checkId) + 1}.png`
      writeFileSync(join(directory, relative), image, { mode: 0o600, flag: 'wx' })
      return sealArtifact(directory, relative)
    }
    const assessment = compareObservations({ checks, steps: plan.steps, assertionSource, fixture, versionCheck, groups, directory, saveDiff })
    const statuses = assessment.observations.map(item => item.status)
    if (assessment.runProblems.length || assessment.problems.length || completed.some(run => run.status !== 'passed')) statuses.push('inconclusive')
    views.push({ ...viewport, ...assessment, status: groupVerdict(statuses) })
  }
  const counts = Object.fromEntries(verdicts.map(status => [status, views.reduce((total, view) =>
    total + view.observations.filter(observation => observation.status === status).length, 0)]))
  Object.assign(entry, { status: groupVerdict(views.map(view => view.status)), counts, finished: now() })
  const result = {
    schema: 1, id, ...targets, fixture, identity: versionCheck ? 'endpoint' : 'mission',
    started: entry.started, finished: entry.finished, status: entry.status, counts,
    replay: plan.replay, viewports: views, runs: entry.runs,
  }
  save(join(directory, 'comparison.json'), result)
  entry.result = sealArtifact(directory, 'comparison.json')
  entry.resultHash = entry.result.hash
  ctx.flush()
  return { ...result, receipt: entry.result }
}
