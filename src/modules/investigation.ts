import type { ExperimentOptions } from '../tools/browser.js'
import type { ExperimentPlan, ExperimentResult, RunRecord } from './planning-types.js'
import type { RunContext, JsonObject } from '../core/types.js'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { mkdirSync, readFileSync } from 'node:fs'
import {
  checkOutput,
  digest,
  now,
  save,
  writeArtifact,
  requireThat as check,
} from '../core/store.js'
import { reproductionGuide } from './guide/model.js'
import { guidePage } from './guide/render.js'
import { html } from './report.js'
import {
  allRuns,
  checksBehavior,
  checksProduct,
  collectRiskEvidence,
  schedule,
  validatePlan,
  validateRiskChecks,
  verified,
} from './planning.js'
import { databaseReader } from './database.js'
import { applyProbeResults, validateProbes } from './flows.js'
import { expandSamples } from './samples.js'
import { validateOperationLinks } from './portfolio.js'

import { policy } from '../core/policy.js'
export { policy }
export { checksBehavior, checksProduct, verified }

const hasText = (v: unknown) => typeof v === 'string' && !!v.trim()
function requireStrings(obj: JsonObject, keys: string[]) {
  for (const k of keys) check(hasText(obj[k]), 'Campo obrigatório: ' + k)
}
/** Reserve the run before invoking the runner. A runner failure still consumes the reserved attempt. */
export async function experiment(
  ctx: RunContext,
  input: JsonObject,
  runner: (options: ExperimentOptions) => Promise<ExperimentResult>,
) {
  const { state: s, mission: m, dir, flush } = ctx
  const limit = policy(m)
  const remaining = Date.parse(s.opened) + limit.maxMinutes * 60000 - Date.now()
  const consumed = allRuns(s)
  check(
    !s.closed && consumed.length < limit.maxRuns && remaining > 0,
    'Sessão fechada ou orçamento esgotado',
  )
  let origin,
    plan = expandSamples(input) as ExperimentPlan
  if (input.replay) {
    origin = s.runs.find((x) => x.id === input.replay)
    check(origin && origin.resultHash, 'Experimento anterior incompleto ou inexistente')
    plan = verified(dir, origin, 'plan')
  }
  check(Array.isArray(plan.steps) && plan.steps.length > 0, 'Informe steps')
  const risks = validatePlan(ctx, plan)
  validateOperationLinks(ctx, plan)
  const probes = validateProbes(s, plan, risks, origin ? checksProduct : checksBehavior)
  const riskChecks = validateRiskChecks(plan, risks, probes)
  check(
    consumed.reduce((n, r) => n + r.steps, 0) + plan.steps.length <= limit.maxSteps,
    'Limite de ações excedido',
  )
  if (plan.hypothesis) {
    requireStrings(plan, ['hypothesis', 'expected', 'source', 'alternative'])
    if (!origin)
      s.hypotheses.push({
        id: 'H' + (s.hypotheses.length + 1),
        statement: plan.hypothesis,
        source: plan.source,
        expected: plan.expected,
        alternative: plan.alternative,
        at: now(),
      })
  }
  const id = 'E' + (s.runs.length + 1)
  const run: RunRecord = {
    id,
    started: now(),
    steps: plan.steps.length,
    replayOf: origin?.id,
    statement: plan.hypothesis,
    risks,
    status: 'interrupted',
    ...(s.operations?.length ? { hasOperations: !!plan.operations?.length } : {}),
    ...(riskChecks ? { riskChecks } : {}),
    ...(probes?.length ? { probes } : {}),
  }
  const outDir = join(dir, id)
  checkOutput(dir, true)
  mkdirSync(dir, { recursive: true })
  // Never reuse an experiment directory that could redirect evidence into product files.
  mkdirSync(outDir)
  function store(type: 'plan' | 'result', value: unknown) {
    const file = join(outDir, type + '.json')
    save(file, value)
    run[`${type}Hash`] = digest(readFileSync(file))
  }
  store('plan', plan)
  s.runs.push(run)
  flush()
  let result
  try {
    result = await runner({
      url: m.url,
      steps: plan.steps,
      outDir,
      timeoutMs: Math.min(45000, remaining),
      databaseReader: databaseReader(ctx),
    })
  } catch (error) {
    result = { status: 'error', message: error instanceof Error ? error.message : String(error) }
  }
  store('result', result)
  run.status = result.status
  if (result.unsettledNetwork?.length) run.incompleteNetwork = true
  const directFailure =
    result.status === 'failed' &&
    result.error?.action === 'assert' &&
    !run.incompleteNetwork &&
    checksProduct(plan, result.error.step)
  run.checked =
    directFailure ||
    (result.status === 'passed' &&
      !run.incompleteNetwork &&
      Boolean(
        result.observations?.some((o) => o.action === 'assert' && checksBehavior(plan, o.step)),
      ))
  if (directFailure && result.error)
    run.failureKey = digest(
      JSON.stringify([
        plan.steps.slice(0, result.error.step),
        result.error.actual,
        result.error.expected,
      ]),
    )
  run.riskEvidence = collectRiskEvidence(plan, result, run)
  applyProbeResults(probes, result, run.riskEvidence)
  run.finished = now()
  flush()
  return {
    id,
    ...result,
    ...assertionGaps(plan, result),
    ...(probes?.length ? { probes } : {}),
    ...(risks.length ? { riskEvidence: run.riskEvidence } : {}),
    remainingRuns: limit.maxRuns - consumed.length - 1,
  }
}
/** Return one-based indexes of planned assertions never reached by a partial execution. */
export function assertionGaps(
  plan: Pick<ExperimentPlan, 'steps'>,
  result: ExperimentResult,
): { uncheckedAssertions?: number[] } {
  if (result.status === 'passed') return {}
  const done = new Set(
    (result.observations ?? [])
      .filter((o: JsonObject) => o.action === 'assert')
      .map((o: JsonObject) => o.step),
  )
  if (result.status === 'failed' && result.error?.action === 'assert') done.add(result.error.step)
  const skipped = plan.steps.flatMap((s: JsonObject, i: number) =>
    s.action === 'assert' && !done.has(i + 1) ? [i + 1] : [],
  )
  return skipped.length ? { uncheckedAssertions: skipped } : {}
}
function sameFailure(result: JsonObject, other: JsonObject) {
  return (
    result.error?.action === 'assert' &&
    other.status === 'failed' &&
    ['step', 'action', 'operator', 'actual', 'expected'].every(
      (field) =>
        Object.hasOwn(result.error, field) &&
        Object.hasOwn(other.error ?? {}, field) &&
        isDeepStrictEqual(result.error[field], other.error[field]),
    )
  )
}
/** Validate findings against recorded evidence and publish the report before marking the session closed. */
export function close(ctx: RunContext, input: JsonObject) {
  const { state: s, mission: m, dir } = ctx
  check(!s.closed, 'Sessão já encerrada')
  requireStrings(input, ['summary'])
  for (const key of ['findings', 'limitations', 'discarded'])
    check(Array.isArray(input[key]), key + ' deve ser uma lista')
  const limitations = new Set(input.limitations)
  const findings = input.findings.map((f: JsonObject, i: number) => {
    requireStrings(f, ['title', 'expected', 'source', 'observed', 'alternative', 'impact', 'steps'])
    const r = s.runs.find((x) => x.id === f.run)
    check(!r?.incompleteNetwork, 'Confirme o resultado com as regras de rede concluídas')
    check(
      r?.resultHash && ['failed', 'passed'].includes(r.status) && r.statement,
      'Indique execução com hipótese e observação válida',
    )
    const result = verified(dir, r, 'result')
    const plan = verified(dir, r, 'plan')
    const reached = r.status === 'passed' ? plan.steps.length : (result.error?.step ?? 0)
    check(
      plan.steps
        .slice(0, reached)
        .some(
          (step: JsonObject, i: number) =>
            [
              'text',
              'snapshot',
              'api',
              'download',
              'cells',
              'database',
              'geometry',
              'inspect',
              'controls',
            ].includes(step.action) || checksProduct(plan, i + 1),
        ),
      'Relato sem observação do produto',
    )
    const repeat = s.runs.find((x) => x.id === f.replay && x.replayOf === r.id)
    if (f.replay) {
      check(
        repeat?.resultHash && !repeat.incompleteNetwork && repeat.status === r.status,
        'Replay incompatível',
      )
      const other = verified(dir, repeat, 'result')
      check(
        isDeepStrictEqual(plan, verified(dir, repeat, 'plan')),
        'O plano do replay divergiu do original',
      )
      if (r.status === 'failed') {
        check(
          sameFailure(result, other),
          'O replay falhou em outro passo ou com outro valor. Retire replay e registre a diferença nas limitações.',
        )
      }
    }
    if (result.status === 'failed') {
      for (const attempt of s.runs.filter((x) => x.replayOf === r.id && x !== repeat)) {
        if (
          !attempt.resultHash ||
          attempt.incompleteNetwork ||
          !sameFailure(result, verified(dir, attempt, 'result'))
        )
          limitations.add(
            'A tentativa ' +
              attempt.id +
              ' não confirmou a mesma falha de ' +
              r.id +
              '. Confira os dois resultados.',
          )
      }
    }
    return {
      id: 'F' + (i + 1),
      guide: reproductionGuide(ctx, f, plan, result),
      ...Object.fromEntries(
        [
          'title',
          'expected',
          'source',
          'observed',
          'alternative',
          'impact',
          'steps',
          'run',
          'replay',
          'cause',
        ].map((k) => [k, f[k]]),
      ),
      state: repeat ? 'replay pendente de revisão' : 'divergência observada',
    }
  })
  const { cases, flows, portfolio } = schedule(ctx)
  const report = {
    schema: 1,
    id: s.id,
    mission: m.prompt,
    mode: m.mode,
    version: m.version ?? 'não verificada',
    environment: m.environment,
    started: s.opened,
    closed: now(),
    summary: input.summary,
    coverage: cases,
    ...(s.coverage
      ? {
          decisions: s.coverage.decisions,
          reviews: s.coverage.reviews.map(({ id, automatic, throughRun, next }: JsonObject) => ({
            id,
            automatic: Boolean(automatic),
            throughRun,
            next: next ? { kind: next.kind, subject: next.subject, action: next.next } : null,
          })),
        }
      : {}),
    ...(portfolio ? { portfolio: { ...portfolio, next: [] } } : {}),
    ...(flows ? { flows: { ...flows, next: null } } : {}),
    limitations: [...limitations],
    discarded: input.discarded,
    findings,
    hypotheses: s.hypotheses,
    runs: s.runs,
    executions: s.runs.length,
    actions: s.runs.reduce((n, x) => n + x.steps, 0),
  }
  // Check all destinations before closing. A rejected path must leave close retryable.
  for (const file of [
    'report.json',
    'report.html',
    ...findings.map((f: JsonObject) => f.id + '.html'),
  ])
    checkOutput(join(dir, file))
  for (const f of findings) writeArtifact(join(dir, f.id + '.html'), guidePage(report, f))
  writeArtifact(join(dir, 'report.html'), html(report))
  save(join(dir, 'report.json'), report)
  s.closed = report.closed
  s.reportHash = digest(readFileSync(join(dir, 'report.json')))
  return report
}
