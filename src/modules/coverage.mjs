import { digest, now, requireThat as check } from '../core/store.mjs'
import { safeLabel } from '../context/safety.mjs'
import { assertionGaps, checksBehavior, verified } from './investigation.mjs'
import { schedule } from './planning.mjs'
import { inspectPending, interruptedChecks } from '../tools/browser.mjs'
import { combinations } from './combinations.mjs'
import { conditionKey, scenarioSignature } from './scenario.mjs'

const priority = { high: 3, medium: 2, low: 1 }
const collections = ['rules', 'hypotheses', 'decisions', 'links']
const newMap = () => ({ schema: 1, rules: [], hypotheses: [], decisions: [], links: [], reviews: [] })

function label(value, field, max = 500) {
  const result = safeLabel(value, max).trim()
  check(result, 'Informe ' + field)
  return result
}

function choice(value, options, field) {
  check(options.includes(value), field + ' inválido')
  return value
}

function ids(list, records, field) {
  check(Array.isArray(list) && list.length <= 30 && list.every(id => records.some(record => record.id === id)),
    field + ' contém referência inválida')
  return [...new Set(list)]
}

function record(list, prefix, value) {
  const item = { id: prefix + (list.length + 1), at: now(), ...value }
  list.push(item)
  return item.id
}

function runEvidence(ctx, run) {
  const plan = verified(ctx.dir, run, 'plan')
  const result = run.resultHash ? verified(ctx.dir, run, 'result') : { status: 'interrupted' }
  const reached = new Map((result.observations ?? []).filter(o => o.action === 'assert').map(o => [o.step, 'passed']))
  if (result.status === 'failed' && result.error?.action === 'assert') reached.set(result.error.step, 'failed')
  const checked = new Map([...reached].filter(([step, outcome]) => !run.incompleteNetwork && checksBehavior(plan, step) &&
    (outcome === 'failed' ? Boolean(run.failureKey) : result.status === 'passed' || Boolean(run.failureKey))))
  return { run, plan, result, checked, reached,
    signature: digest(JSON.stringify(plan.steps)),
    unchecked: assertionGaps(plan, result).uncheckedAssertions ?? [] }
}

function addEntries(ctx, ledger, input, getEvidence) {
  const added = Object.fromEntries(collections.map(key => [key, []]))
  for (const item of input.rules ?? []) {
    const status = choice(item.status ?? 'candidate', ['candidate', 'approved'], 'Status da regra')
    added.rules.push(record(ledger.rules, 'C', {
      statement: label(item.statement, 'enunciado da regra'), source: label(item.source, 'fonte da regra'),
      priority: choice(item.priority ?? 'medium', Object.keys(priority), 'Prioridade da regra'), status,
      ...(status === 'approved' ? { reason: label(item.reason, 'motivo da aprovação') } : {}),
    }))
  }
  for (const item of input.hypotheses ?? []) {
    const prior = item.run === undefined ? null : getEvidence(item.run)
    const rules = ids(item.rules ?? [], ledger.rules, 'rules')
    const risks = ids(item.risks ?? prior?.run.risks ?? [], ctx.state.candidates ?? [], 'risks')
    check(rules.length || risks.length, 'Vincule a hipótese a uma regra ou risco')
    added.hypotheses.push(record(ledger.hypotheses, 'Q', {
      statement: label(item.statement ?? prior?.plan.hypothesis, 'hipótese'),
      alternative: label(item.alternative ?? prior?.plan.alternative, 'explicação alternativa'),
      discriminator: label(item.discriminator, 'resultado que distingue a hipótese da alternativa'),
      rules, risks, ...(prior ? { fromRun: prior.run.id } : {}),
    }))
  }
  for (const item of input.links ?? []) {
    const hypothesis = ledger.hypotheses.find(h => h.id === item.hypothesis)
    check(hypothesis?.rules.includes(item.rule), 'Vincule uma regra registrada na hipótese')
    const evidence = getEvidence(item.run)
    const role = choice(item.role, ['control', 'challenge', 'confirmation'], 'Papel do experimento')
    const assertions = item.assertions ?? []
    check(Array.isArray(assertions) && assertions.length <= 30 && assertions.every(step =>
      Number.isSafeInteger(step) && evidence.plan.steps[step - 1]?.action === 'assert'), 'Referencie passos de asserção no plano')
    check(!ledger.links.some(link => link.hypothesis === item.hypothesis && link.rule === item.rule &&
      link.run === item.run && link.role === role), 'Vínculo já registrado')
    added.links.push(record(ledger.links, 'L', {
      hypothesis: hypothesis.id, rule: item.rule, run: item.run, role,
      assertions: [...new Set(assertions)].sort((a, b) => a - b),
      condition: label(item.condition, 'condição que o experimento cobre', 220),
    }))
  }
  const subjects = [...ledger.rules, ...ledger.hypotheses, ...(ctx.state.candidates ?? []), ...ctx.state.runs]
  for (const item of input.decisions ?? []) {
    const [subject] = ids([item.subject], subjects, 'subject')
    const action = choice(item.action, ['approve', 'prioritize', 'defer', 'discard', 'resume'], 'Decisão')
    if (action === 'approve') check(ledger.rules.some(rule => rule.id === subject), 'Aprovação exige uma regra')
    const [review] = ids(item.review === undefined ? [] : [item.review], ledger.reviews, 'review')
    const considered = ids(item.considered ?? [], subjects, 'considered')
    added.decisions.push(record(ledger.decisions, 'D', {
      subject, action, considered, reason: label(item.reason, 'motivo da decisão'), ...(review ? { review } : {}),
    }))
  }
  return added
}

function evidenceReader(ctx) {
  const cache = new Map()
  return id => {
    const run = ctx.state.runs.find(entry => entry.id === id)
    check(run?.planHash, 'Experimento ausente do registro: ' + id)
    if (!cache.has(id)) cache.set(id, runEvidence(ctx, run))
    return cache.get(id)
  }
}

function snapshot(ledger, getEvidence) {
  const signatures = new Map()
  const links = ledger.links.map(link => {
    const evidence = getEvidence(link.run)
    const reached = link.assertions.filter(step => evidence.reached.has(step))
    const checked = link.assertions.flatMap(step => evidence.checked.has(step) ? [{ step, outcome: evidence.checked.get(step) }] : [])
    if (checked.length) {
      const lastCheck = Math.max(...checked.map(assertion => assertion.step))
      signatures.set(link.id, scenarioSignature(evidence.plan.steps, lastCheck))
    }
    return { ...link, status: evidence.result.status, reached, checked, unchecked: link.assertions.filter(step => !reached.includes(step)) }
  })
  const contrast = new Set(ledger.hypotheses.flatMap(hypothesis => hypothesis.rules.filter(rule => {
    const verified = links.filter(link => link.hypothesis === hypothesis.id && link.rule === rule && link.checked.length)
    const controls = verified.filter(link => link.role === 'control' && link.checked.length === link.assertions.length &&
      link.checked.every(assertion => assertion.outcome === 'passed'))
    return controls.some(control => verified.some(challenge => challenge.role === 'challenge' &&
      control.run !== challenge.run && conditionKey(control.condition) !== conditionKey(challenge.condition) &&
      signatures.get(control.id) !== signatures.get(challenge.id)))
  }).map(rule => hypothesis.id + '/' + rule)))
  const rules = ledger.rules.map(rule => {
    const approved = rule.status === 'approved' || ledger.decisions.some(d => d.subject === rule.id && d.action === 'approve')
    const planned = ledger.hypotheses.some(hypothesis => hypothesis.rules.includes(rule.id))
    const attempts = links.filter(link => link.rule === rule.id)
    const checked = approved && attempts.some(link => link.checked.length)
    return { id: rule.id, approved, planned, attempted: attempts.length > 0,
      verified: checked, divergent: checked && attempts.some(link => link.checked.some(a => a.outcome === 'failed')),
      contrasted: approved && ledger.hypotheses.some(hypothesis => contrast.has(hypothesis.id + '/' + rule.id)) }
  })
  const counts = { cataloged: rules.length, hypotheses: ledger.hypotheses.length, decisions: ledger.decisions.length,
    links: links.length, reviews: ledger.reviews.length }
  for (const stage of ['approved', 'planned', 'attempted', 'verified', 'divergent', 'contrasted']) {
    counts[stage] = rules.filter(rule => rule[stage]).length
  }
  return { rules, links, counts, contrast }
}

export function coverageCounts(ctx) {
  return snapshot(ctx.state.coverage ?? newMap(), evidenceReader(ctx)).counts
}

export function coverageMap(ctx, input) {
  if (input && Object.hasOwn(input, 'matrix')) {
    check(Object.keys(input).length === 1, 'Consulte a matriz separadamente do registro de evidências')
    return combinations(input.matrix)
  }
  check(input && typeof input === 'object' && !Array.isArray(input) && Object.keys(input).every(key => collections.includes(key)),
    'Informe rules, hypotheses, decisions ou links')
  const editing = Object.keys(input).length > 0
  if (editing) check(!ctx.state.closed, 'Sessão encerrada')
  const ledger = structuredClone(ctx.state.coverage ?? newMap())
  for (const key of collections) {
    if (!Object.hasOwn(input, key)) continue
    check(Array.isArray(input[key]) && input[key].length <= 30 && input[key].every(item => item && typeof item === 'object' && !Array.isArray(item)),
      key + ' deve conter até 30 registros')
  }
  const getEvidence = evidenceReader(ctx)
  const added = addEntries(ctx, ledger, input, getEvidence)
  const view = snapshot(ledger, getEvidence)
  if (editing) {
    ctx.state.coverage = ledger
    return { added, counts: view.counts }
  }
  return { ...ledger, links: view.links, stages: view.rules, counts: view.counts }
}

export function critic(ctx, { automatic = false, scheduled } = {}) {
  const ledger = structuredClone(ctx.state.coverage ?? newMap())
  const getEvidence = evidenceReader(ctx)
  const view = snapshot(ledger, getEvidence)
  const { cases, left, omitted, flows } = scheduled ?? schedule(ctx)
  const gaps = []
  function flag(kind, subject, rank, next, fields = {}) {
    const decision = ledger.decisions.findLast(item => item.subject === subject && item.action !== 'approve' && !item.appliedTo)
    const postponed = ['defer', 'discard'].includes(decision?.action)
    const repeats = automatic ? ledger.reviews.filter(r=>r.automatic && r.next?.kind===kind &&
      r.next.subject===subject && r.throughRun!==ctx.state.runs.at(-1)?.id).length : 0
    gaps.push({ kind, subject, next, ...fields, ...(decision ? { decision: decision.id } : {}),
      rank: rank - Math.min(repeats*8,24) + (postponed ? -100 : decision?.action === 'prioritize' ? 15 : 0), postponed })
  }
  if (!ledger.rules.length && !flows) flag('no-rules', 'map', automatic ? 4 : 45, 'Registre uma expectativa verificável e sua fonte para a próxima área de maior impacto.')
  if (flows?.next) {
    const probe = flows.next
    flag('effect-gap', probe.risk, 46, probe.reason, { probe })
  }
  for (const risk of cases) {
    const rank = priority[risk.priority] * 10
    if (!risk.runs.length) flag('untested-risk', risk.id, rank + 14, 'Teste a condição de maior impacto com controle válido e uma variação que possa contrariar a expectativa.', { title: risk.title })
    else if (['observed', 'blocked'].includes(risk.status)) flag('unchecked-risk', risk.id, rank + 12,
      'Confirme a precondição e acrescente uma asserção sobre o efeito observável, por outra via autorizada se necessário.', { runs: risk.runs })
    else if (risk.status === 'checked' && !risk.flow && !view.links.some(l=>risk.runs.includes(l.run) && l.checked.length)) {
      const samples = new Set((risk.evidence ?? []).map(({ run, step }) => scenarioSignature(getEvidence(run).plan.steps, step)))
      if (samples.size === 1) flag('single-path', risk.id, rank + 8,
        'Só uma preparação observada. Escolha outra entrada válida que passe por um ramo diferente e confira a mesma regra.',
        { title: risk.title })
    }
  }
  for (const [index, rule] of ledger.rules.entries()) {
    const stage = view.rules[index]
    const rank = priority[rule.priority] * 10
    if (!stage.approved) flag('unapproved-rule', rule.id, rank + 10, 'Localize a fonte aplicável à versão ou demonstre por que a propriedade precisa valer.')
    if (!stage.planned) flag('unplanned-rule', rule.id, rank + 8, 'Formule uma hipótese, uma explicação alternativa e a observação que distinguiria as duas.')
    else if (!stage.attempted) flag('untried-rule', rule.id, rank + 12, 'Amostre uma classe de entrada ou estado de alto impacto e registre o vínculo do experimento.')
    else if (!stage.verified && stage.approved) flag('unchecked-rule', rule.id, rank + 9, 'Associe a regra ao passo que verifica o efeito da operação em uma observação do produto.')
  }
  for (const hypothesis of ledger.hypotheses) {
    for (const rule of hypothesis.rules) {
      const attempts = view.links.filter(link => link.hypothesis === hypothesis.id && link.rule === rule)
      const rank = priority[ledger.rules.find(item => item.id === rule).priority] * 10
      if (!attempts.length && view.rules.find(item => item.id === rule).attempted) {
        flag('untried-hypothesis', hypothesis.id, rank + 7, 'Execute a observação que distingue a hipótese da alternativa.',
          { rule, discriminator: hypothesis.discriminator })
      }
      if (attempts.some(link => link.checked.length) && !view.contrast.has(hypothesis.id + '/' + rule)) {
        flag('missing-contrast', hypothesis.id, rank + 6,
          'Complete o par com um controle válido e um plano distinto que varie a condição discriminante.',
          { rule, discriminator: hypothesis.discriminator, runs: [...new Set(attempts.map(link => link.run))] })
      }
    }
  }
  const divergent = new Set()
  const reachedByPlan = new Map()
  for (const run of ctx.state.runs) {
    const evidence = getEvidence(run.id)
    const checked = reachedByPlan.get(evidence.signature) ?? new Set()
    for (const step of evidence.checked.keys()) checked.add(step)
    reachedByPlan.set(evidence.signature, checked)
  }
  for (const run of ctx.state.runs) {
    const evidence = getEvidence(run.id)
    const rank = Math.max(10, ...cases.filter(risk => run.risks?.includes(risk.id)).map(risk => priority[risk.priority] * 10))
    const pending = evidence.unchecked.filter(step => !reachedByPlan.get(evidence.signature).has(step))
    if (pending.length) {
      const offline=inspectPending(evidence.plan,evidence.result).filter(row=>pending.includes(row.step))
      const hints=interruptedChecks(evidence.plan,evidence.result).filter(row=>pending.includes(row.step))
      const signals=[...offline.filter(row=>!row.pass),...hints].map(row=>row.step)
      flag('unreached-assertions', run.id, rank + (signals.length?18:10),
        signals.length?'Confira digest e isole a divergência em um novo plano com controle.':
          'Retome os passos em um plano independente que preserve as precondições.',
        { assertions: pending, ...(signals.length?{signals}:{}) })
    }
    if (['error', 'interrupted'].includes(run.status) || run.incompleteNetwork) flag('blocked-experiment', run.id, rank + 8,
      'Identifique a etapa técnica que impediu a verificação antes de variar o comportamento do produto.')
    const mappedEffect = run.probes?.some(probe => ['passed', 'failed'].includes(probe.outcome))
    if (run.checked && !mappedEffect && !view.links.some(link => link.run === run.id && link.checked.length)) flag('unmapped-experiment', run.id, automatic ? 3 : rank + 5,
      'Consulte digest e vincule os passos pertinentes à regra e à hipótese já registradas.')
    if (run.failureKey && !divergent.has(run.failureKey)) {
      divergent.add(run.failureKey)
      const runs = ctx.state.runs.filter(other => other.failureKey === run.failureKey).map(other => other.id)
      if (runs.length > 1) flag('repeated-divergence', run.id, rank + 5,
        'Confira a regra e a alternativa por uma observação independente antes de encaminhar a evidência.', { runs })
      else flag('divergence-to-isolate', run.id, rank + 15,
        'Isole a condição mínima, tente refutar a explicação alternativa e avalie um replay seguro.', { runs })
    }
  }
  if (omitted?.criteria || omitted?.impact) flag('omitted-risks', 'plan', 42,
    'Revise os critérios ou riscos de impacto omitidos na fila automática e registre os que se aplicam.', { omitted })
  const totals = Object.fromEntries([...new Set(gaps.map(item => item.kind))].map(kind => [kind, gaps.filter(item => item.kind === kind).length]))
  const priorities = gaps.sort((a, b) => b.rank - a.rank).slice(0, 8).map(({ rank, ...item }) => item)
  const next = left.stop ? null : priorities.find(item => !item.postponed &&
    (!automatic || !['no-rules','unmapped-experiment'].includes(item.kind))) ?? null
  record(ledger.reviews, 'V', { ...(automatic ? {automatic:true} : {}), budget: left, counts: view.counts, totals, priorities, next,
    remainingGaps: gaps.length - priorities.length, throughRun: ctx.state.runs.at(-1)?.id ?? null,
    throughDecision: ledger.decisions.at(-1)?.id ?? null })
  ctx.state.coverage = ledger
  const review=ledger.reviews.at(-1)
  if(ctx.mission.output!=='compact')return review
  // Keep the full audit trail in map. Repeated recommendations should not
  // consume the same context on every pass through a short investigation.
  return {...review,priorities:review.priorities.map(({kind,subject,assertions,signals,rule,postponed})=>
    ({kind,subject,assertions,signals,rule,postponed:postponed||undefined}))}
}
