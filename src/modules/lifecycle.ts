import type { ReportSnapshot } from './report-types.js'
import type { RunContext, JsonObject } from '../core/types.js'
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { safeRelative, scopedPath } from '../context/safety.js'
import { databaseReader } from './database.js'
import { digest, now, read, requireThat as check, save, writeArtifact } from '../core/store.js'
import { policy, verified } from './investigation.js'
import {
  cleanText,
  loopbackUrl,
  runRegression,
  validateFixture,
  validateSteps,
} from './lifecycle-regression.js'
import { handoff } from './review.js'
import { runExperiment } from '../tools/browser.js'

const findingId = /^F[1-9]\d*$/
const experimentId = /^E[1-9]\d*$/
const textRequired = (value: string, label: string, max = 4000) => {
  check(
    typeof value === 'string' && value.trim() && value.length <= max,
    `Preencha ${label} (até ${max} caracteres)`,
  )
  return value.trim()
}
const fileHash = (file: string) => digest(readFileSync(file))
const json = (value: unknown) => JSON.stringify(value, null, 2)

function optionalStat(path: string) {
  try {
    return lstatSync(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    return undefined
  }
}

function checkDirectory(path: string) {
  const stat = optionalStat(path)
  check(!stat || stat.isDirectory(), 'Os registros locais precisam usar diretórios da missão')
}

function confirmed(ctx: RunContext, finding: string) {
  check(findingId.test(finding), 'Indique o ID do achado, como F1')
  const item = handoff(ctx, finding)
  const reviewFile = join(ctx.dir, 'reviews.json')
  const decision =
    existsSync(reviewFile) &&
    read<JsonObject[]>(reviewFile).findLast((entry: JsonObject) => entry.finding === finding)
  check(
    decision && decision.verdict === 'confirmed' && decision.reportHash === ctx.state.reportHash,
    'O achado exige uma revisão confirmada vigente',
  )
  const report = read<ReportSnapshot>(join(ctx.dir, 'report.json'))
  const original = report.findings.find((entry) => entry.id === finding)
  check(original, 'Finding missing from report')
  const loadRun = (id: string) => {
    check(experimentId.test(id), 'Execução de evidência inválida')
    const run = report.runs.find((entry) => entry.id === id)
    check(run?.planHash && run.resultHash, `Evidência incompleta: ${id}`)
    const plan = verified(ctx.dir, run, 'plan')
    const result = verified(ctx.dir, run, 'result')
    check(
      Array.isArray(plan.steps) && result.status === run.status,
      `Evidência incompatível: ${id}`,
    )
    return { run, plan, result }
  }
  for (const { id } of item.evidence) loadRun(id)
  const main = loadRun(original.run)
  if (original.replay) {
    const replay = loadRun(original.replay)
    check(
      replay.run.replayOf === original.run &&
        replay.result.status === main.result.status &&
        replay.run.planHash === main.run.planHash,
      'O replay registrado não corresponde ao experimento original',
    )
    const failure = failureAt(main.plan, main.result)
    if (failure)
      check(
        sameFailure(failureAt(replay.plan, replay.result), failure),
        'O replay acusou outra falha',
      )
  }
  return { item, decision, original, main, loadRun, runs: report.runs }
}

function redactStrings(value: unknown): unknown {
  if (typeof value === 'string') return cleanText(value)
  if (Array.isArray(value)) return value.map(redactStrings)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, redactStrings(item)]),
    )
  }
  return value
}

function markdown(bug: JsonObject) {
  const { handoff, confirmation, history } = bug
  const literal = (value: string) =>
    String(value ?? '')
      .split(/\r\n?|\n/)
      .map((line) => `    ${line}`)
      .join('\n')
  const sections = [
    ['Como reproduzir', handoff.steps],
    ['Preparação', handoff.setup],
    ['Resultado esperado', handoff.expected],
    ['Resultado observado', handoff.observed],
    ['Origem da regra', handoff.source],
    ['Impacto', handoff.impact],
    [
      'Validação independente',
      `${confirmation.reviewer} em ${confirmation.at}\n${confirmation.reason}\n${confirmation.reproduction}`,
    ],
  ]
  return [
    `# Chamado local ${bug.finding}`,
    '',
    literal(handoff.title),
    '',
    `Estado **${bug.status}** · Sessão \`${handoff.session}\``,
    '',
    'Versão e ambiente',
    '',
    literal(`${handoff.version} · ${handoff.environment}`),
    '',
    ...sections.flatMap(([title, body]) => [`## ${title}`, '', literal(body), '']),
    '## Evidências',
    '',
    ...handoff.evidence.map(
      ({ id, resultHash }: JsonObject) =>
        `- ${id} · [Plano](../../${id}/plan.json) · [Resultado](../../${id}/result.json) · SHA-256 \`${resultHash}\``,
    ),
    '',
    '## Histórico',
    '',
    ...history.map(
      ({ at, action, status, receipt }: JsonObject) =>
        `- ${at} · ${action} · ${status}${receipt ? ` · [Registro](${receipt})` : ''}`,
    ),
    '',
  ].join('\n')
}

function writeBug(dir: string, bug: JsonObject) {
  const machine = join(dir, 'bug.json')
  const document = join(dir, 'bug.md')
  for (const file of [machine, document]) {
    const stat = optionalStat(file)
    check(!stat || stat.isFile(), 'O chamado e o histórico precisam usar arquivos da missão')
  }
  save(machine, bug)
  writeArtifact(document, markdown(bug))
}

function loadBug(ctx: RunContext, dir: string, finding: string) {
  if (!existsSync(join(dir, 'bug.json'))) return undefined
  const bug = read(join(dir, 'bug.json'))
  check(
    bug.finding === finding && bug.reportHash === ctx.state.reportHash,
    'Chamado local pertence a outra revisão do relatório',
  )
  return bug
}

function openBug(
  ctx: RunContext,
  dir: string,
  finding: string,
  data: ReturnType<typeof confirmed>,
) {
  const parent = join(ctx.dir, 'bugs')
  mkdirSync(parent, { recursive: true })
  const failure = failureAt(data.main.plan, data.main.result)
  const fingerprint = failure
    ? `${data.main.run.replayOf ?? data.main.run.id}:${failure.step}`
    : undefined
  if (fingerprint) {
    for (const entry of readdirSync(parent, { withFileTypes: true })) {
      if (!entry.isDirectory() || !findingId.test(entry.name)) continue
      const other = loadBug(ctx, join(parent, entry.name), entry.name)
      check(
        other?.fingerprint !== fingerprint,
        `Já existe um chamado para a mesma falha: ${entry.name}`,
      )
    }
  }
  const createdAt = now()
  const bug = {
    schema: 1,
    finding,
    fingerprint,
    reportHash: ctx.state.reportHash,
    createdAt,
    status: 'open',
    handoff: redactStrings(data.item),
    confirmation: redactStrings(data.decision),
    history: [{ at: createdAt, action: 'bug', status: 'open' }],
  }
  mkdirSync(dir, { recursive: true })
  writeBug(dir, bug)
  return bug
}

function failureAt(plan: JsonObject, result: JsonObject) {
  const error = result.error
  const expectedStep = Number.isSafeInteger(error?.step) && plan.steps[error.step - 1]
  if (
    result.status !== 'failed' ||
    error?.action !== 'assert' ||
    expectedStep?.action !== 'assert' ||
    error.operator !== expectedStep.operator ||
    !Object.hasOwn(error, 'expected') ||
    !Object.hasOwn(error, 'actual')
  )
    return undefined
  return error
}

function sameFailure(observed: JsonObject, original: JsonObject) {
  return (
    observed?.step === original.step &&
    observed.operator === original.operator &&
    isDeepStrictEqual(observed.expected, original.expected) &&
    isDeepStrictEqual(observed.actual, original.actual)
  )
}

// Equal values can come from unrelated fields. Keep both sides of the
// comparison and the producer of each saved observation bound to the finding.
export function comparisonSource(steps: JsonObject[], index: number) {
  const source = (operand: JsonObject) => {
    if (typeof operand?.ref !== 'string') return operand
    const producer = steps.slice(0, index - 1).find((s) => s.saveAs === operand.ref)
    check(producer, 'Observação sem origem')
    const { saveAs, ...action } = producer
    const { ref, ...projection } = operand
    return { action, projection }
  }
  const { actual, operator, expected } = steps[index - 1]!
  return { actual: source(actual), operator, expected: source(expected) }
}

function successAt(result: JsonObject, failure: JsonObject) {
  const observed = result.observations?.find(
    (entry: JsonObject) => entry.step === failure.step && entry.action === 'assert',
  )?.value
  return (
    result.status === 'passed' &&
    observed?.operator === failure.operator &&
    Object.hasOwn(observed, 'expected') &&
    isDeepStrictEqual(observed.expected, failure.expected)
  )
}

function compatibleTarget(url: string, baseline: URL) {
  const target = loopbackUrl(url)
  check(
    (['pathname', 'search', 'hash'] as const).every((part) => target[part] === baseline[part]),
    'A URL da outra versão deve preservar rota, parâmetros e fragmento da missão',
  )
  return target
}

function relocated(steps: JsonObject[], baseline: URL, target: URL) {
  return steps.map((step) => {
    if (
      !['navigate', 'api', 'network'].includes(step.action) ||
      !/^(?:[a-z][\w+.-]*:|[/\\]{2})/i.test(step.url)
    )
      return step
    const url = new URL(step.url, baseline)
    check(
      url.origin === baseline.origin && !url.username && !url.password,
      'Passo aponta para uma origem diferente da missão',
    )
    return { ...step, url: `${target.origin}${url.pathname}${url.search}${url.hash}` }
  })
}

function begin(dir: string, bug: JsonObject, kind: string, extra: JsonObject) {
  const group = kind === 'retest' ? 'retests' : 'automation'
  checkDirectory(join(dir, group))
  mkdirSync(join(dir, group), { recursive: true })
  let index = 1
  while (optionalStat(join(dir, group, String(index)))) index++
  const attempt = `${group}/${index}`
  mkdirSync(join(dir, attempt))
  const record: JsonObject = { ...extra, at: now(), status: 'started' }
  function persist(name: string) {
    const file = join(dir, attempt, name)
    save(file, record)
    return { receipt: `${attempt}/${name}`, receiptHash: fileHash(file) }
  }
  bug.history.push({
    at: record.at,
    action: kind,
    status: record.status,
    ...persist('started.json'),
  })
  if (kind === 'retest') bug.status = 'retesting'
  writeBug(dir, bug)
  return {
    attemptDir: join(dir, attempt),
    finish(status: string, extra: JsonObject) {
      Object.assign(record, extra, { status, finished: now() })
      const reference = persist('receipt.json')
      bug.history.push({
        at: record.finished,
        action: kind,
        status,
        ...reference,
        test: extra?.test,
      })
      writeBug(dir, bug)
      return { ...record, ...reference }
    },
  }
}

function collectResult(dir: string, result: JsonObject) {
  const file = join(dir, 'result.json')
  save(file, result)
  return {
    status: result.status,
    resultHash: fileHash(file),
    failedStep: result.error?.step,
    failedAction: result.error?.action,
  }
}

function prerequisites(input: JsonObject, data: ReturnType<typeof confirmed>) {
  const others = (data.original.steps.match(/\bE[1-9]\d*\b/g) ?? []).filter(
    (id: string) => ![data.original.run, data.original.replay].includes(id),
  )
  const ids = input.prerequisites ?? []
  check(
    Array.isArray(ids) &&
      new Set(ids).size === ids.length &&
      ids.every((id) => typeof id === 'string' && experimentId.test(id)),
    'Informe execuções preparatórias distintas em prerequisites',
  )
  check(
    others.every((id: string) => ids.includes(id)),
    'Inclua em prerequisites as execuções auxiliares do relato',
  )
  const relevant = ids.map((id: string) => data.loadRun(id))
  const priorIndex = data.runs.findIndex((run) => run.id === data.main.run.id)
  for (const [index, { run, plan, result }] of relevant.entries()) {
    const position = data.runs.findIndex(({ id }) => id === run.id)
    const previous =
      index === 0 ? -1 : data.runs.findIndex(({ id }) => id === relevant[index - 1]!.run.id)
    check(
      result.status === 'passed' &&
        plan.steps.some(({ action }: JsonObject) => action === 'assert') &&
        position < priorIndex &&
        position > previous,
      'A preparação deve usar execuções anteriores, aprovadas, com asserção e na ordem original',
    )
  }
  return relevant
}

async function retest(
  ctx: RunContext,
  dir: string,
  bug: JsonObject,
  data: ReturnType<typeof confirmed>,
  input: JsonObject,
) {
  const failure = failureAt(data.main.plan, data.main.result)
  check(failure, 'O reteste executável exige uma asserção original que falhou')
  const baseline = loopbackUrl(ctx.mission.url)
  const target = compatibleTarget(input.url, baseline)
  const initialVersion = textRequired(data.item.version, 'versão original', 180)
  const version = textRequired(input.version, 'versão corrigida', 180)
  const setup = textRequired(input.setup, 'preparação da versão corrigida')
  check(
    initialVersion !== 'não verificada' && initialVersion !== version,
    'Indique uma versão corrigida diferente da versão original registrada',
  )
  validateFixture({ version, setup })
  const preparations = prerequisites(input, data)
  const executions = [...preparations, data.main].map(({ run, plan, result }) => ({
    source: { id: run.id, planHash: run.planHash, resultHash: run.resultHash },
    steps: relocated(plan.steps, baseline, target),
    previous: result,
  }))
  const prepared = []
  let reader, databasePath
  if (executions.some((p) => p.steps.some((s) => s.action === 'database'))) {
    databasePath = safeRelative(input.databasePath)
    check(
      ctx.mission.database && databasePath && !databasePath.startsWith('.qa/'),
      'Indique databasePath da versão corrigida dentro da missão',
    )
    const dbFile = await scopedPath(ctx.root, databasePath)
    check(lstatSync(dbFile).isFile(), 'Indique uma base de reteste existente')
    reader = databaseReader({
      root: ctx.root,
      mission: { database: { ...ctx.mission.database, path: databasePath } },
    })
  }
  const session = begin(dir, bug, 'retest', {
    baseline: { version: cleanText(initialVersion), url: baseline.href },
    fixed: { version, url: target.href, setup, databasePath },
    prerequisites: preparations.map(({ run }) => run.id),
    comparison: {
      source: executions.at(-1)!.source,
      step: failure.step,
      operator: failure.operator,
    },
  })

  for (const [index, execution] of executions.entries()) {
    const main = index === executions.length - 1
    const relative = main ? 'verification' : `preparation-${execution.source.id}`
    const outDir = join(session.attemptDir, relative)
    mkdirSync(outDir)
    save(join(outDir, 'steps.json'), execution.steps)
    const result = await runExperiment({
      url: target.href,
      steps: execution.steps,
      outDir,
      timeoutMs: 45_000,
      databaseReader: reader,
    })
    const receipt = {
      ...execution.source,
      runPlanHash: fileHash(join(outDir, 'steps.json')),
      ...collectResult(outDir, result),
      evidence: `${relative}/result.json`,
    }
    if (!main) {
      prepared.push(receipt)
      const assertions =
        execution.previous.observations?.filter((entry: JsonObject) => entry.action === 'assert') ??
        []
      if (
        !assertions.length ||
        !assertions.every((entry: JsonObject) =>
          successAt(result, { step: entry.step, ...entry.value }),
        )
      ) {
        bug.status = 'retest-inconclusive'
        return session.finish(bug.status, {
          prepared,
          reason: 'A preparação não comprovou as mesmas precondições',
        })
      }
      continue
    }
    const observed = failureAt(execution, result)
    const repeated = sameFailure(observed, failure)
    bug.status = successAt(result, failure)
      ? 'fixed'
      : repeated
        ? 'still-failing'
        : 'retest-inconclusive'
    return session.finish(bug.status, {
      prepared,
      verification: receipt,
      reason:
        bug.status === 'retest-inconclusive'
          ? 'A execução não permite comparar a mesma asserção e seu esperado'
          : undefined,
    })
  }
  throw new Error('Missing verification step')
}

export function latestReceipt(dir: string, bug: JsonObject, kind: string) {
  const entry = bug.history.findLast((item: JsonObject) => item.action === kind)
  if (!entry) return null
  return readReceipt(dir, entry)
}

function readReceipt(dir: string, entry: JsonObject) {
  check(
    /^(?:retests|automation)\/[1-9]\d*\/(?:started|receipt)\.json$/.test(entry.receipt),
    'Referência de registro inválida',
  )
  const file = join(dir, entry.receipt)
  check(fileHash(file) === entry.receiptHash, 'Registro do ciclo alterado')
  return read(file)
}

/** Emit a standalone Node ESM test that uses the public regression entry point. */
export function testSource(title: string, steps: JsonObject[]) {
  validateFixture(title)
  validateSteps(steps)
  return `import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { runRegression } from 'qa-intelligence/regression'\n\nconst steps = ${json(steps)}\n\ntest(${JSON.stringify(title)}, async () => {\n  const result = await runRegression({ baseUrl: process.env.QA_BASE_URL, steps })\n  assert.equal(result.status, 'passed',\n    \`Regressão: \${result.status} na etapa \${result.error?.step ?? '?'} (\${result.error?.action ?? '?'})\`)\n})\n`
}

function prepareOutput(root: string, output: string | undefined, finding: string) {
  const relative = safeRelative(output ?? `qa-regressions/${finding.toLowerCase()}.test.mjs`)
  check(
    relative &&
      relative.startsWith('qa-regressions/') &&
      !relative.split('/').some((name) => name.startsWith('.')) &&
      relative.endsWith('.test.mjs'),
    'Gere testes .test.mjs somente em qa-regressions/ na pasta de QA',
  )
  const parents = relative.split('/').slice(0, -1)
  let directory = root
  for (const name of parents) {
    directory = join(directory, name)
    const stat = optionalStat(directory)
    if (!stat) break
    check(stat.isDirectory(), 'A saída precisa usar diretórios do projeto')
  }
  const file = join(root, relative)
  const stat = optionalStat(file)
  check(!stat || stat.isFile(), 'A saída precisa ser um arquivo do projeto')
  return { relative, file, exists: !!stat, parent: join(root, ...parents) }
}

export function verifiedRetest(dir: string, bug: JsonObject) {
  const retestEntry = bug.history.findLast(({ action }: JsonObject) => action === 'retest')
  const retestRecord = retestEntry && readReceipt(dir, retestEntry)
  check(
    bug.status === 'fixed' && retestRecord?.status === 'fixed',
    'Automatização permanente exige reteste vigente aprovado',
  )
  const retestDir = dirname(join(dir, retestEntry.receipt))
  for (const evidence of [retestRecord.verification, ...retestRecord.prepared]) {
    check(
      /^(?:verification|preparation-E[1-9]\d*)\/result\.json$/.test(evidence.evidence),
      'Referência de evidência inválida',
    )
    check(
      fileHash(join(retestDir, evidence.evidence)) === evidence.resultHash,
      'Evidência do reteste alterada',
    )
  }
  return retestRecord
}

async function automate(
  ctx: RunContext,
  dir: string,
  bug: JsonObject,
  data: ReturnType<typeof confirmed>,
  input: JsonObject,
) {
  const retestRecord = verifiedRetest(dir, bug)
  const current = bug.history.findLast(
    ({ action, status }: JsonObject) => action === 'automate' && status === 'validated',
  )
  if (current) {
    const published = readReceipt(dir, current)
    const output = prepareOutput(ctx.root, published.test, bug.finding)
    if (output.exists) check(fileHash(output.file) === published.testHash, 'Teste gerado alterado')
    else {
      const stepsPath = join(dirname(join(dir, current.receipt)), 'steps.json')
      check(fileHash(stepsPath) === published.stepsHash, 'Passos da regressão alterados')
      const source = testSource(published.title, read<JsonObject[]>(stepsPath))
      check(digest(source) === published.testHash, 'O teste não corresponde à automação validada')
      mkdirSync(output.parent, { recursive: true })
      writeFileSync(output.file, source, { flag: 'wx' })
    }
    return published
  }
  const title = textRequired(input.title, 'título da regressão', 180)
  const reviewer = textRequired(input.reviewer, 'revisor da regressão', 180)
  const rationale = textRequired(input.rationale, 'por que a comparação representa o defeito')
  const fixture = textRequired(input.fixture, 'como restaurar a massa sintética')
  check(input.synthetic === true, 'Confirme synthetic=true após a revisão da massa e dos passos')
  validateFixture({ title, reviewer, rationale, fixture })
  validateSteps(input.steps)
  const output = prepareOutput(ctx.root, input.output, bug.finding)
  check(!output.exists, 'Já existe um arquivo na saída indicada')
  const baselineUrl = loopbackUrl(retestRecord.baseline.url)
  const baseline = input.baseline ?? retestRecord.baseline
  const original = compatibleTarget(baseline.url, baselineUrl)
  check(
    baseline.version === retestRecord.baseline.version,
    'Use a mesma versão defeituosa registrada na investigação',
  )
  const fixed = input.fixed ?? retestRecord.fixed
  const corrected = compatibleTarget(fixed.url, loopbackUrl(retestRecord.fixed.url))
  check(
    fixed.version === retestRecord.fixed.version,
    'Use a versão corrigida registrada no reteste',
  )
  check(
    original.origin !== corrected.origin,
    'Mantenha versões defeituosa e corrigida em origens locais distintas para a validação',
  )
  const originalFailure = failureAt(data.main.plan, data.main.result)
  check(originalFailure, 'Evidência de falha original incompatível com o reteste')
  const session = begin(dir, bug, 'automate', {
    baseline: { version: baseline.version, url: original.href },
    fixed: { version: fixed.version, url: corrected.href },
    reviewer,
    rationale,
    fixture,
    title,
    synthetic: true,
    intendedOutput: output.relative,
  })
  const stepsPath = join(session.attemptDir, 'steps.json')
  save(stepsPath, input.steps)
  const run = async (url: URL, name: string) => {
    const outDir = join(session.attemptDir, name)
    const result = await runRegression({ baseUrl: url.href, steps: input.steps, outDir })
    return { result, evidence: { ...collectResult(outDir, result), path: `${name}/result.json` } }
  }
  const broken = await run(original, 'baseline')
  const healthy = await run(corrected, 'fixed')
  const validation = { baseline: broken.evidence, fixed: healthy.evidence }
  const failure = failureAt(input, broken.result)
  if (
    failure?.step !== input.steps.length ||
    !isDeepStrictEqual(
      comparisonSource(input.steps, failure.step),
      comparisonSource(data.main.plan.steps, originalFailure.step),
    ) ||
    !sameFailure(failure, { ...originalFailure, step: input.steps.length }) ||
    !successAt(healthy.result, failure)
  ) {
    return session.finish('validation-failed', {
      validation,
      reason:
        'A regressão deve reproduzir a falha original na asserção central e passar na versão corrigida',
    })
  }
  check(
    !prepareOutput(ctx.root, output.relative, bug.finding).exists,
    'Já existe um arquivo na saída indicada',
  )
  const source = testSource(title, input.steps)
  const completed = session.finish('validated', {
    validation,
    test: output.relative,
    testHash: digest(source),
    stepsHash: fileHash(stepsPath),
  })
  mkdirSync(output.parent, { recursive: true })
  writeFileSync(output.file, source, { flag: 'wx' })
  return completed
}

/** Validate the reviewed finding and dispatch a local bug, retest, or automation request. */
export async function lifecycle(
  ctx: RunContext,
  cmd: string,
  finding: string,
  input: JsonObject = {},
) {
  policy(ctx.mission)
  check(
    input && typeof input === 'object' && !Array.isArray(input),
    'A entrada deve ser um objeto JSON',
  )
  const data = confirmed(ctx, finding)
  const dir = join(ctx.dir, 'bugs', finding)
  checkDirectory(join(ctx.dir, 'bugs'))
  checkDirectory(dir)
  let bug = loadBug(ctx, dir, finding)
  if (cmd === 'bug') {
    if (!bug) bug = openBug(ctx, dir, finding, data)
    else writeBug(dir, bug)
    return { ...bug, json: join(dir, 'bug.json'), markdown: join(dir, 'bug.md') }
  }
  check(bug, `Gere o chamado com bug ${finding}`)
  check(['retest', 'automate'].includes(cmd), 'Comando do ciclo desconhecido')
  if (!Object.keys(input).length) return latestReceipt(dir, bug, cmd)
  return cmd === 'retest'
    ? retest(ctx, dir, bug, data, input)
    : automate(ctx, dir, bug, data, input)
}
