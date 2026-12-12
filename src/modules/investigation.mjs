import { join } from 'node:path'
import { mkdirSync, readFileSync } from 'node:fs'
import { digest, now, read, save, requireThat as check } from '../core/store.mjs'
import { schedule, validatePlan, allRuns } from './planning.mjs'
import { databaseReader } from './database.mjs'

import { policy } from '../core/policy.mjs'
export { policy }

const hasText = (v) => typeof v === 'string' && !!v.trim()
export function checksProduct(plan,index) {
  const step=plan.steps[index-1]
  if(step?.action!=='assert')return false
  const ref=value=>value && typeof value.ref==='string' &&
    Object.keys(value).every(k=>['ref','path','column','aggregate'].includes(k)) &&
    plan.steps.slice(0,index-1).some(s=>s.saveAs===value.ref && s.action!=='assert')
  const dom=step.actual?.target && Object.keys(step.actual).every(k=>['target','property'].includes(k))
  return Boolean(dom || ref(step.actual)||ref(step.expected))
}
function requireStrings(obj, keys) {
  for (const k of keys) check(hasText(obj[k]), 'Campo obrigatório: ' + k)
}
export async function experiment(ctx, input, runner) {
  const { state: s, mission: m, dir, flush } = ctx
  const limit = policy(m)
  const remaining = Date.parse(s.opened) + limit.maxMinutes * 60000 - Date.now()
  const consumed=allRuns(s)
  check(!s.closed && consumed.length < limit.maxRuns && remaining > 0, 'Sessão fechada ou orçamento esgotado')
  let origin,
    plan = input
  if (input.replay) {
    origin = s.runs.find((x) => x.id === input.replay)
    check(origin && origin.resultHash, 'Experimento anterior incompleto ou inexistente')
    plan = verified(dir, origin, 'plan')
  }
  check(Array.isArray(plan.steps) && plan.steps.length > 0, 'Informe steps')
  const risks=validatePlan(ctx,plan)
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
  const run = {
    id,
    started: now(),
    steps: plan.steps.length,
    replayOf: origin?.id,
    statement: plan.hypothesis,
    risks,
    status: 'interrupted',
  }
  const outDir = join(dir, id)
  mkdirSync(outDir, { recursive: true })
  function store(type, value) {
    const file = join(outDir, type + '.json')
    save(file, value)
    run[type + 'Hash'] = digest(readFileSync(file))
  }
  store('plan', plan)
  s.runs.push(run)
  flush()
  let result
  try {
    result = await runner({ url: m.url, steps: plan.steps, outDir, timeoutMs: Math.min(45000, remaining), databaseReader: databaseReader(ctx) })
  } catch (error) {
    result = { status: 'error', message: error.message }
  }
  store('result', result)
  run.status = result.status
  if(result.unsettledNetwork?.length)run.incompleteNetwork=true
  const directFailure=result.status==='failed' && !run.incompleteNetwork && checksProduct(plan,result.error?.step)
  run.checked=directFailure || (result.status==='passed' && Boolean(result.observations?.some(o=>o.action==='assert'&&checksProduct(plan,o.step))))
  if(directFailure)run.failureKey=digest(JSON.stringify([plan.steps.slice(0,result.error.step),result.error.actual,result.error.expected]))
  run.finished = now()
  flush()
  return { id, ...result, ...assertionGaps(plan,result), remainingRuns: limit.maxRuns - consumed.length - 1 }
}
export function assertionGaps(plan,result) {
  if(result.status==='passed')return {}
  const done=new Set((result.observations??[]).filter(o=>o.action==='assert').map(o=>o.step))
  if(result.status==='failed'&&result.error?.action==='assert')done.add(result.error.step)
  const skipped=plan.steps.flatMap((s,i)=>s.action==='assert'&&!done.has(i+1)?[i+1]:[])
  return skipped.length?{uncheckedAssertions:skipped}:{}
}
export function verified(dir, run, type) {
  const f = join(dir, run.id, type + '.json')
  check(digest(readFileSync(f)) === run[type + 'Hash'], 'Evidência alterada: ' + run.id)
  return read(f)
}
export function close(ctx, input) {
  const { state: s, mission: m, dir } = ctx
  check(!s.closed, 'Sessão já encerrada')
  requireStrings(input, ['summary'])
  for (const key of ['findings', 'limitations', 'discarded'])
    check(Array.isArray(input[key]), key + ' deve ser uma lista')
  const findings = input.findings.map((f, i) => {
    requireStrings(f, ['title', 'expected', 'source', 'observed', 'alternative', 'impact', 'steps'])
    const r = s.runs.find((x) => x.id === f.run)
    check(!r?.incompleteNetwork,'Confirme o resultado com as regras de rede concluídas')
    check(
      r?.resultHash && ['failed', 'passed'].includes(r.status) && r.statement,
      'Indique execução com hipótese e observação válida',
    )
    const result=verified(dir, r, 'result')
    const plan=verified(dir, r, 'plan')
    const reached=r.status==='passed'?plan.steps.length:result.error?.step??0
    check(plan.steps.slice(0,reached).some((step,i)=>['text','snapshot','api','download','cells','database','geometry','inspect','controls'].includes(step.action)||checksProduct(plan,i+1)),
      'Relato sem observação do produto')
    const repeat = s.runs.find((x) => x.id === f.replay && x.replayOf === r.id)
    if (f.replay) {
      check(repeat?.resultHash && !repeat.incompleteNetwork && repeat.status === r.status, 'Replay incompatível')
      verified(dir, repeat, 'result')
    }
    return {
      id: 'F' + (i + 1),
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
    coverage: schedule(ctx).cases,
    limitations: input.limitations,
    discarded: input.discarded,
    findings,
    hypotheses: s.hypotheses,
    runs: s.runs,
    executions: s.runs.length,
    actions: s.runs.reduce((n, x) => n + x.steps, 0),
  }
  save(join(dir, 'report.json'), report)
  s.closed = report.closed
  s.reportHash = digest(readFileSync(join(dir, 'report.json')))
  return report
}
