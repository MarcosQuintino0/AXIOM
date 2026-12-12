import { join } from 'node:path'
import { mkdirSync, readFileSync } from 'node:fs'
import { digest, now, read, save, requireThat as check } from '../core/store.mjs'

export function policy(m) {
  const u = new URL(m.url)
  check(
    ['http:', 'https:'].includes(u.protocol) &&
      ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname) &&
      !u.username &&
      !u.password,
    'Somente aplicação local autorizada',
  )
  check(['ticket', 'explore'].includes(m.mode) && m.prompt?.trim(), 'Modo ou missão inválidos')
  check(
    m.environment === 'lab' && m.authorized === true,
    'Defina environment=lab e authorized=true em uma missão local autorizada',
  )
  const { maxRuns = 12, maxSteps = 150, maxMinutes = 20 } = m.budget ?? {}
  for (const n of [maxRuns, maxSteps, maxMinutes])
    check(Number.isSafeInteger(n) && n > 0, 'Orçamento inválido')
  return { maxRuns, maxSteps, maxMinutes }
}
const hasText = (v) => typeof v === 'string' && !!v.trim()
function requireStrings(obj, keys) {
  for (const k of keys) check(hasText(obj[k]), 'Campo obrigatório: ' + k)
}
export async function experiment(ctx, input, runner) {
  const { state: s, mission: m, dir, flush } = ctx
  const limit = policy(m)
  const remaining = Date.parse(s.opened) + limit.maxMinutes * 60000 - Date.now()
  check(!s.closed && s.runs.length < limit.maxRuns && remaining > 0, 'Sessão fechada ou orçamento esgotado')
  let origin,
    plan = input
  if (input.replay) {
    origin = s.runs.find((x) => x.id === input.replay)
    check(origin && origin.resultHash, 'Experimento anterior incompleto ou inexistente')
    plan = verified(dir, origin, 'plan')
  }
  check(Array.isArray(plan.steps) && plan.steps.length > 0, 'Informe steps')
  check(
    s.runs.reduce((n, r) => n + r.steps, 0) + plan.steps.length <= limit.maxSteps,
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
    result = await runner({ url: m.url, steps: plan.steps, outDir, timeoutMs: Math.min(45000, remaining) })
  } catch (error) {
    result = { status: 'error', message: error.message }
  }
  store('result', result)
  run.status = result.status
  run.finished = now()
  return { id, ...result, remainingRuns: limit.maxRuns - s.runs.length }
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
    check(
      r?.resultHash && ['failed', 'passed'].includes(r.status) && r.statement,
      'Indique execução com hipótese e observação válida',
    )
    verified(dir, r, 'result')
    verified(dir, r, 'plan')
    const repeat = s.runs.find((x) => x.id === f.replay && x.replayOf === r.id)
    if (f.replay) {
      check(repeat?.resultHash && repeat.status === r.status, 'Replay incompatível')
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
