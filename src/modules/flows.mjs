import { requireThat as check } from '../core/store.mjs'
import { safeLabel } from '../context/safety.mjs'
import { canonicalDigest, conditionKey as key, scenarioSignature } from './scenario.mjs'

const strategyConditions = {
  boundary: 'Experimente um valor no limite da regra ou imediatamente além dele.',
  state: 'Exercite a transição a partir de outro estado relevante.',
  reuse: 'Consuma, libere e volte a usar o recurso pelo fluxo comum. Compare com o estado inicial equivalente e controle o limite excedido.',
  order: 'Altere a ordem, omita uma etapa ou repita o evento quando isso distinguir o efeito.',
  conservation: 'Compare o efeito antes e depois do evento e verifique o que deve ser preservado.',
  representation: 'Varie a representação da mesma entrada ou compare duas formas de ler o efeito.',
  concurrency: 'Sobreponha operações compatíveis e confira o efeito conjunto.',
  integration: 'Verifique o efeito após uma resposta ou condição diferente na integração.',
  visual: 'Varie o espaço disponível ou o conteúdo e confira o efeito na interface.',
}
const roleNames = ['control', 'challenge', 'confirmation']
const priorities = { high: 3, medium: 2, low: 1 }
const signatureVersion = 2

function label(value, field) {
  const clean = safeLabel(value, 400).trim()
  check(clean, 'Informe ' + field)
  return clean
}

const record = (value) => value && typeof value === 'object' && !Array.isArray(value)

export function normalizeFlow(flow) {
  if (flow === undefined) return undefined
  check(record(flow), 'flow deve ser um objeto')
  check(Array.isArray(flow.effects) && flow.effects.length > 0 && flow.effects.length <= 12,
    'Registre de 1 a 12 efeitos em flow')
  check(Array.isArray(flow.strategies) && flow.strategies.length &&
    flow.strategies.every(strategy => typeof strategy === 'string' && Object.hasOwn(strategyConditions, strategy)),
  'Registre estratégias de flow válidas')
  const effects = flow.effects.map(effect => label(effect, 'o nome do efeito'))
  check(new Set(effects.map(key)).size === effects.length, 'Efeito duplicado em flow')
  return {
    from: label(flow.from, 'flow.from'), event: label(flow.event, 'flow.event'), to: label(flow.to, 'flow.to'),
    effects, strategies: [...new Set(flow.strategies)],
  }
}

export function validateProbes(state, plan, risks, checksProduct) {
  if (plan.probes === undefined) return undefined
  check(Array.isArray(plan.probes) && plan.probes.length <= plan.steps.length, 'probes deve ser uma lista com até um vínculo por passo')
  const rolesByEffect = new Map()
  const slots = new Set()
  return plan.probes.map(probe => {
    check(record(probe), 'Vínculo em probes inválido')
    const { risk, effect, role, strategy, step } = probe
    const flow = state.candidates?.find(candidate => candidate.id === risk)?.flow
    check(risks.includes(risk) && flow, 'Vincule probes a um risco de run.risks com flow')
    check(Number.isSafeInteger(effect) && effect > 0 && effect <= flow.effects.length, 'Efeito de probe inválido')
    check(roleNames.includes(role), 'Papel de probe inválido')
    check(flow.strategies.includes(strategy), 'Estratégia de probe fora do flow')
    check(Number.isSafeInteger(step) && step > 0 && step <= plan.steps.length && checksProduct(plan, step),
      'Vincule probe ao passo de uma asserção do produto')
    const condition = label(probe.condition, 'a condição de probe')
    const group = risk + '/' + effect
    check(!slots.has(step), 'Já existe um probe para esse passo')
    const roles = rolesByEffect.get(group) ?? new Set()
    roles.add(role)
    check(!(roles.has('control') && roles.has('challenge')), 'Use execuções distintas para controle e desafio do mesmo efeito')
    rolesByEffect.set(group, roles)
    slots.add(step)
    return { risk, effect, role, strategy, condition, step,
      signature: scenarioSignature(plan.steps, step), signatureVersion, reached: false, outcome: 'pending' }
  })
}

export function applyProbeResults(probes, result, riskEvidence) {
  if (!probes) return
  const passed = new Set((result.observations ?? []).filter(observation => observation.action === 'assert').map(observation => observation.step))
  const failed = result.status === 'failed' && result.error?.action === 'assert' ? result.error.step : undefined
  const error = result.status === 'error' && result.error?.action === 'assert' ? result.error.step : undefined
  const technical = !['failed', 'passed'].includes(result.status) || result.unsettledNetwork?.length
  const failure = failed && Object.hasOwn(result.error, 'actual') && Object.hasOwn(result.error, 'expected')
    ? canonicalDigest([result.error.operator, result.error.actual, result.error.expected]) : undefined
  for (const probe of probes) {
    probe.reached = passed.has(probe.step) || failed === probe.step || error === probe.step
    const evidence = riskEvidence.find(item => item.risk === probe.risk && item.step === probe.step)
    probe.outcome = evidence?.outcome ?? (!probe.reached ? 'pending' : technical ? 'technical' : 'insufficient')
    if (probe.outcome === 'failed' && failure) probe.failure = failure
    else delete probe.failure
  }
}

const observed = (attempt) => attempt.outcome === 'passed' || attempt.outcome === 'failed'
const distinctScenario = (left, right) => left.run !== right.run && left.signatureVersion === right.signatureVersion &&
  left.signature !== right.signature &&
  key(left.condition) !== key(right.condition)

function reviewEffect(risk, name, effect, attempts, choices, rank) {
  const select = (role) => attempts.filter(attempt => attempt.role === role && observed(attempt))
  const controls = select('control').filter(control => control.outcome === 'passed')
  const challenges = select('challenge')
  const confirmations = select('confirmation')
  const suggested = (role, strategy, condition, reason, urgency, run) => {
    const previous = attempts.filter(attempt => attempt.role === role && attempt.strategy === strategy &&
      key(attempt.condition) === key(condition)).length
    choices.push({
      risk: risk.id, effect, name, role, strategy, condition, reason, ...(run ? { run } : {}),
      rank: rank + urgency - Math.min(previous * 4, 12),
    })
  }
  const strategies = risk.flow.strategies.map(strategy => {
    const varied = challenges.filter(challenge => challenge.strategy === strategy &&
      controls.some(control => distinctScenario(control, challenge)))
    const divergences = varied.filter(attempt => attempt.outcome === 'failed')
    const confirmed = divergences.filter(attempt => attempt.failure && confirmations.some(confirmation =>
      confirmation.order > attempt.order && confirmation.outcome === 'failed' && confirmation.failure === attempt.failure &&
      confirmation.strategy === strategy && confirmation.signatureVersion === attempt.signatureVersion &&
      confirmation.signature === attempt.signature &&
      key(confirmation.condition) === key(attempt.condition)))
    const pending = divergences.filter(attempt => !confirmed.includes(attempt))
    for (const challenge of pending) {
      suggested('confirmation', strategy, challenge.condition,
        'Repita a condição da divergência em outra execução e confira o mesmo efeito.', 22, challenge.run)
    }
    if (controls.length && !varied.length) {
      const prior = attempts.filter(attempt => attempt.role === 'challenge' && attempt.strategy === strategy)
      suggested('challenge', strategy, strategyConditions[strategy],
        prior.some(observed)
          ? 'Escolha uma condição e um caminho de execução distintos do controle.'
          : 'Confira o efeito em uma condição ainda sem contraste.',
        9 - Math.min(prior.length * 3, 9), controls[0].run)
    }
    return {
      strategy, contrasted: Boolean(varied.length), divergences: divergences.map(attempt => attempt.run),
      confirmed: confirmed.map(attempt => attempt.run), pending: pending.map(attempt => attempt.run),
    }
  })
  if (!controls.length) {
    suggested('control', risk.flow.strategies[0], 'Exercite o evento em uma condição de referência válida.',
      'Obtenha um controle com a asserção do efeito aprovada antes de julgar uma variação.',
      10 - Math.min(attempts.filter(attempt => attempt.role === 'control').length * 3, 9))
  }
  return {
    effect, name, observed: attempts.some(observed),
    unresolved: !controls.length || strategies.some(strategy => !strategy.contrasted || strategy.pending.length),
    attempts: attempts.map(({ signature, signatureVersion, failure, order, ...attempt }) => attempt), strategies,
  }
}

// Equal state labels suggest a comparison, never equivalence or coverage.
export function journey({edges, next}) {
  if (next?.role==='confirmation') return
  const exits=new Map()
  const ordered=edges.filter(e=>key(e.from)!==key(e.to))
    .sort((a,b)=>priorities[b.priority]-priorities[a.priority])
  const seen=new Map()
  for(const edge of ordered) {
    const from=key(edge.from)
    if(!exits.has(from)) exits.set(from,[])
    exits.get(from).push(edge)
    const steps=new Map()
    for(const a of edge.effects.flatMap(e=>e.attempts)) {
      if(a.outcome!=='passed') continue
      steps.set(a.run,Math.min(steps.get(a.run)??Infinity,a.step))
    }
    seen.set(edge,steps)
  }
  for(const a of ordered) {
    for(const b of exits.get(key(a.to))??[]) {
      const back=key(a.from)===key(b.to)
      const direct=exits.get(key(a.from)).find(e=>key(e.to)===key(b.to))
      if (!back && !direct) continue
      if (b.effects.some(e=>e.attempts.some(p=>observed(p) && seen.get(a).get(p.run)<p.step))) continue
      const consumer=exits.get(key(b.to))?.find(e=>e!==a && e!==b)
      return {kind:back?'return':'shortcut',via:[a.risk,b.risk],
        ...(direct && {direct:direct.risk}),...(consumer && {consumer:consumer.risk}),
        action:'Se a regra exigir estados equivalentes, compare a sequência com '+
          (back?'o estado inicial':'a via direta')+'. Confira o efeito na próxima ação com dados independentes.'}
    }
  }
}

export function flowReview(state, stopped = false, diverged = new Set(), readPlan) {
  const candidates = (state.candidates ?? []).filter(candidate => candidate.flow)
  if (!candidates.length) return undefined
  const runs = state.runs ?? []
  const attempts = new Map()
  for (const [order, run] of runs.entries()) {
    let plan
    for (const probe of run.probes ?? []) {
      const index = probe.risk + '/' + probe.effect
      if (!attempts.has(index)) attempts.set(index, [])
      const attempt = { ...probe, run: run.id, runStatus: run.status, order }
      if (readPlan && run.planHash && observed(attempt) && attempt.signatureVersion === undefined) {
        plan ??= readPlan(run)
        attempt.signature = scenarioSignature(plan.steps, probe.step)
        attempt.signatureVersion = signatureVersion
      }
      attempts.get(index).push(attempt)
    }
  }
  const choices = []
  const edges = candidates.map(risk => {
    const { from, event, to, strategies } = risk.flow
    const rank = (priorities[risk.priority] ?? 1) * 10 + (risk.after?.some(id => diverged.has(id)) ? 20 : 0)
    const effects = risk.flow.effects.map((name, index) =>
      reviewEffect(risk, name, index + 1, attempts.get(risk.id + '/' + (index + 1)) ?? [], choices, rank))
    return { risk: risk.id, title: risk.title, priority: risk.priority, from, event, to, strategies, effects }
  })
  const effects = edges.flatMap(edge => edge.effects)
  const best = !stopped && !state.closed ? choices.sort((a, b) => b.rank - a.rank)[0] : undefined
  const next = best ? Object.fromEntries(Object.entries(best).filter(([field]) => field !== 'rank')) : null
  return {
    edges, total: effects.length, observed: effects.filter(effect => effect.observed).length,
    unresolved: effects.filter(effect => effect.unresolved).length, next,
  }
}
