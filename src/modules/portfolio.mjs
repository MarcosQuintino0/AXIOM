import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { safeLabel } from '../context/safety.mjs'
import { digest, requireThat as check } from '../core/store.mjs'
import { expandSamples } from './samples.mjs'
import { addObservation, interaction } from './interactions.mjs'
import { recordComparison, challenge } from './challenges.mjs'

const priorities = new Map([['low', 1], ['medium', 2], ['high', 3]])
const productActions = new Set([
  'api', 'navigate', 'reload', 'click', 'fill', 'select', 'check', 'press', 'download',
  'text', 'cells', 'database', 'controls', 'geometry', 'inspect', 'snapshot',
])
const liveSources = new Set(['click', 'fill', 'select', 'check', 'press', 'text', 'cells', 'inspect'])
const valueActions = new Set(['api', 'download', 'select', 'text', 'cells', 'database', 'controls', 'geometry', 'inspect', 'snapshot'])
const record = value => value && typeof value === 'object' && !Array.isArray(value)
const nameKey = name => safeLabel(name, 120).normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()

export function declareOperations({ state }, input) {
  if (input === undefined) return state.operations
  check(!state.closed, 'Sessão encerrada')
  check(Array.isArray(input) && input.length <= 100, 'Informe até 100 operações')
  const catalog = new Map((state.operations ?? []).map(operation => [nameKey(operation.name), operation]))
  for (const entry of input) {
    const item = typeof entry === 'string' ? { name: entry } : entry
    check(record(item) && Object.keys(item).every(key => ['name', 'area', 'priority'].includes(key)),
      'Informe o nome, a área ou a prioridade de cada operação')
    const name = safeLabel(item.name, 120).trim()
    const key = nameKey(name)
    const area = safeLabel(item.area, 120).trim()
    check(key && (item.area === undefined || area) && (item.priority === undefined || priorities.has(item.priority)),
      'Nome, área ou prioridade inválida em operations')
    const prior = catalog.get(key)
    catalog.set(key, { name: prior?.name ?? name, area: area || prior?.area || 'geral',
      priority: item.priority ?? prior?.priority ?? 'medium' })
  }
  check(catalog.size <= 100, 'Limite de 100 operações')
  state.operations = [...catalog.values()]
  return state.operations
}

// Compare with the normal sample compiler to preserve its exact constraints after sealing.
function sampleSteps(steps) {
  const count = steps.length / 2
  if (!Number.isInteger(count) || count < 2 || count > 20) return []
  const cases = steps.slice(0, count).map((action, index) => ({ body: action?.body, expected: steps[count + index]?.expected }))
  try {
    const { url } = steps[0]
    const path = steps[count].actual.path
    const expanded = expandSamples({ samples: { url, path, cases, sideEffectFree: true } })
    return isDeepStrictEqual(steps, expanded.steps) ? cases.map((_, index) => index + 1) : []
  } catch {
    return []
  }
}

// Map interrupted comparisons back to their original requests. Only a reached,
// passing check of the same operation can be suggested as a reference.
export function pendingCases(plan, result, offline) {
  if (!offline?.some(row=>row.pass===false) || result.status!=='failed' ||
      result.error?.action!=='assert' || result.unsettledNetwork?.length) return []
  const requests = sampleSteps(plan.steps)
  const count = requests.length
  if (!count) return []
  const passed = new Set((result.observations??[]).filter(o=>o.action==='assert' &&
    o.step < result.error.step && o.step > count).map(o=>o.step-count))
  const cases = []
  for (const {step,pass} of offline) {
    const source = step-count
    if (pass!==false || step<=result.error.step || !requests.includes(source)) continue
    const link = plan.operations?.find(item=>typeof item==='string'
      ? plan.operations.length===1 : Array.isArray(item?.steps) && item.steps.includes(source))
    const operation = typeof link==='string' ? link : link?.name
    const reference = (typeof link==='string' ? requests : link?.steps)?.find(index=>passed.has(index))
    const risk = plan.riskChecks?.find(item=>item.step===step)?.risk ??
      (!plan.riskChecks && plan.risks?.length===1 ? plan.risks[0] : undefined)
    cases.push({step,source,...(operation && {operation:safeLabel(operation,120)}),
      ...(risk && {risk}),...(reference && {reference})})
  }
  return cases
}

export function validateOperationLinks({ state }, plan) {
  if (plan.operations === undefined) return []
  const { operations, steps } = plan
  check(Array.isArray(operations) && operations.length <= 100 && Array.isArray(steps),
    'Informe vínculos de operations e seus passos de produto')
  const catalog = new Set((state.operations ?? []).map(item => nameKey(item.name)))
  const used = new Set()
  return operations.map(entry => {
    const name = nameKey(typeof entry === 'string' ? entry : entry?.name)
    check(catalog.has(name), 'Declare no catálogo a operação vinculada em run.operations')
    const indexes = typeof entry === 'string' && operations.length === 1 ? sampleSteps(steps) : entry?.steps
    check(Array.isArray(indexes) && indexes.length > 0 && indexes.every(index =>
      Number.isSafeInteger(index) && index > 0 && productActions.has(steps[index - 1]?.action)),
    'Vincule operations a passos de produto; use um nome simples apenas em run.samples')
    for (const index of indexes) {
      check(!used.has(index), 'Vincule cada passo a uma operação')
      used.add(index)
    }
    return { name, steps: indexes }
  })
}

function readEvidence(dir, run, kind) {
  const data = readFileSync(join(dir, run.id, `${kind}.json`))
  check(digest(data) === run[kind + 'Hash'], 'Evidência alterada: ' + run.id)
  return JSON.parse(data.toString('utf8').replace(/^\uFEFF/, ''))
}

function sourceValue(operand, captured) {
  if (!record(operand) || !Object.hasOwn(operand, 'ref') || !Object.keys(operand).every(key => ['ref', 'path'].includes(key)))
    return undefined
  const source = captured.get(operand.ref)
  const path = operand.path ?? []
  if (!source || !Array.isArray(path)) return undefined
  let value = source.value
  for (const part of path) {
    if (!(typeof part === 'string' || Number.isInteger(part)) || !value || typeof value !== 'object' || !Object.hasOwn(value, part))
      return undefined
    value = value[part]
  }
  return { source, path, value }
}

function verifiesValue(evidence, other, operator) {
  if (evidence.source.action !== 'api' || evidence.path.length !== 1 || evidence.path[0] !== 'status') return true
  // A successful HTTP exchange establishes reachability. A documented client refusal can establish behavior.
  const clientRefusal = status => Number.isInteger(status) && status >= 400 && status < 500
  return operator === 'equals' && clientRefusal(evidence.value) && clientRefusal(other)
}

// Measure diversity of checked request bodies, never the number of paths
// through the implementation. Do not persist text, field names or hashes.
function shape(value, depth = 0) {
  if (depth >= 12) return '…'
  if (value === null) return 'null'
  if (Array.isArray(value)) return ['list', ...value.map(v => shape(v, depth + 1))]
  if (typeof value === 'object')
    return ['object', ...Object.keys(value).sort().map(k => [k, shape(value[k], depth + 1)])]
  if (typeof value === 'string') return value === '' ? 'empty' : !value.trim() ? 'blank' : 'text'
  if (typeof value === 'number') return value === 0 ? 'zero' : [Math.sign(value), Number.isInteger(value) ? 'integer' : 'fraction']
  if (typeof value === 'boolean') return value
  return typeof value
}

function collectEvidence(plan, result, links, run, byName) {
  const batch = sampleSteps(plan.steps).length>0
  const contexts = new Map()
  const byStep = new Map(links.flatMap(link => link.steps.map(step => [step, byName.get(link.name)])))
  const observations = new Map((result.observations ?? []).map(row => [row.step, row]))
  const failed = result.status === 'failed' && result.error?.action === 'assert' ? result.error : undefined
  const captured = new Map()
  const interactions = []
  for (const [offset, step] of plan.steps.entries()) {
    const index = offset + 1
    if (failed && index > failed.step) break
    const observation = observations.get(index)
    const operation = byStep.get(index)
    if (step.action !== 'assert') {
      if (observation?.action !== step.action || observation.saveAs !== step.saveAs) continue
      if (step.action === 'api' && !Number.isInteger(observation.value?.status)) continue
      if (valueActions.has(step.action) && !Object.hasOwn(observation, 'value')) continue
      if (operation) {
        operation.probes++
        operation.probe = { run, step: index }
      }
      if (step.saveAs && Object.hasOwn(observation, 'value')) captured.set(step.saveAs, observation)
      if (liveSources.has(step.action) && step.target)
        interactions.push({ step: index, target: step.target, session: observation.session ?? 'primary' })
      if (step.action === 'navigate' || step.action === 'reload') interactions.length = 0
      continue
    }

    const data = failed?.step === index ? failed : observation?.action === 'assert' ? observation.value : undefined
    if (!record(data) || data.operator !== step.operator || !Object.hasOwn(data, 'actual') || !Object.hasOwn(data, 'expected')) continue
    if (isDeepStrictEqual(step.actual, step.expected)) continue
    const sources = [sourceValue(step.actual, captured), sourceValue(step.expected, captured)]
    const live = record(step.actual) && step.actual.target && Object.keys(step.actual).every(key => ['target', 'property'].includes(key))
    if (sources[0] ? !isDeepStrictEqual(sources[0].value, data.actual) : !live && !isDeepStrictEqual(step.actual, data.actual)) continue
    if (!isDeepStrictEqual(sources[1] ? sources[1].value : step.expected, data.expected)) continue
    const matched = sources.flatMap((source, side) =>
      source && verifiesValue(source, side === 0 ? data.expected : data.actual, step.operator) ? [source.source.step] : [])
    if (live) {
      const session = (failed?.step === index ? failed : observation).session ?? 'primary'
      const interaction = interactions.findLast(row => row.session === session && isDeepStrictEqual(row.target, step.actual.target))
      if (interaction) matched.push(interaction.step)
    }
    const credited = new Set()
    for (const source of matched) {
      const checked = byStep.get(source)
      if (!checked) continue
      const request = plan.steps[source - 1]
      if (request.action === 'api' && !request.resolveRefs && Object.hasOwn(request, 'body')) {
        checked.shapes.add(digest(JSON.stringify(shape(request.body))))
        const operand=sources.find(s=>s?.source.step===source)
        const value=operand?.value
        if (typeof value==='boolean') checked.booleanResults.add(value)
        if (operand?.path[0]==='body' && step.operator==='equals' && !sources[1] &&
          operand.source.value.status>=200 && operand.source.value.status<300 &&
          ['GET','POST'].includes(request.method??'GET') && !request.headers && !request.query &&
          !request.pathSegments?.some(p=>p && typeof p==='object')) {
          if (!contexts.has(source)) {
            const setup=batch ? [] : plan.steps.slice(0,source-1).filter(s=>s.action!=='assert')
            contexts.set(source,digest(JSON.stringify([operand.source.session??'primary',setup])))
          }
          const context=contexts.get(source)
          const ref={run,step:source}
          const passed=failed?.step!==index && isDeepStrictEqual(value,step.expected)
          addObservation(checked.groups,request,operand.path,ref,passed,context)
          recordComparison(checked.models,context,request,operand.path,ref,value,passed)
        }
      }
      if (credited.has(checked)) continue
      credited.add(checked)
      checked.checks++
      checked.check = { run, step: index, source, outcome: failed?.step === index ? 'failed' : 'passed' }
    }
    if (observation?.saveAs && Object.hasOwn(observation, 'value')) captured.set(observation.saveAs, observation)
  }
}

function reviewRuns(ctx, byName) {
  if (!ctx.dir) return
  for (const run of ctx.state.runs ?? []) {
    if (run.hasOperations === false || !run.planHash || !run.resultHash || !['passed', 'failed'].includes(run.status) ||
      run.incompleteNetwork || run.counted === false || run.technical) continue
    const plan = readEvidence(ctx.dir, run, 'plan')
    if (!plan.operations?.length || plan.counted === false) continue
    const result = readEvidence(ctx.dir, run, 'result')
    if (result.status !== run.status || result.unsettledNetwork?.length || result.counted === false || result.technical) continue
    collectEvidence(plan, result, validateOperationLinks(ctx, plan), run.id, byName)
  }
}

function recommendations(operations, left) {
  if (!left || left.stop) return []
  const limit = Math.min(3, left.runs, Math.floor(left.steps / 2))
  const gaps = operations.filter(operation => operation.status !== 'verified').sort((a, b) =>
    priorities.get(b.priority) - priorities.get(a.priority) || a.probes - b.probes)
  const selected = []
  const areas = new Set()
  while (selected.length < limit && gaps.length) {
    const diverse = gaps.findIndex(operation => !areas.has(nameKey(operation.area)))
    const [{ name, priority, area, status, probe }] = gaps.splice(Math.max(0, diverse), 1)
    areas.add(nameKey(area))
    selected.push({ name, priority, area, status, action: probe
      ? 'Confira com uma asserção o valor retornado ou o efeito observado.'
      : 'Exercite a operação com uma entrada válida e confira o resultado.', ...(probe ? { probe } : {}) })
  }
  if (selected.length || left.runs < 2 || left.steps < 4) return selected
  return operations.filter(x => x.status === 'verified' && (x.bodyShapes === 1 || x.onlyBoolean !== undefined) && x.check.outcome === 'passed')
    .sort((a,b) => priorities.get(b.priority) - priorities.get(a.priority) || a.checks - b.checks)
    .slice(0, Math.min(limit, left.runs - 1)).map(({ name, area, priority, status, bodyShapes, onlyBoolean }) => ({
      name, area, priority, status, bodyShapes,
      action: onlyBoolean !== undefined ?
        'Só foi conferido o resultado booleano '+onlyBoolean+'. Se a regra admitir os dois lados, altere um único componente para obter '+(!onlyBoolean)+'.' :
        'Só uma estrutura de entrada conferida. Se permitido pelo contrato, varie um campo opcional, tipo ou composição e mantenha um controle.'
    }))
}

export function portfolio(ctx, left) {
  if (!ctx.state.operations?.length) return undefined
  const byName = new Map(ctx.state.operations.map(item => [nameKey(item.name), { ...item, probes: 0, checks: 0, shapes: new Set(), booleanResults:new Set(), groups:new Map(), models:new Map() }]))
  reviewRuns(ctx, byName)
  const operations = [...byName.values()].map(({shapes, booleanResults, groups, models, ...item}) => ({ ...item, bodyShapes: shapes.size,
    ...(booleanResults.size===1?{onlyBoolean:[...booleanResults][0]}:{}),
    status: item.checks ? 'verified' : item.probes ? 'probed' : 'unprobed' }))
  const counts = { unprobed: 0, probed: 0, verified: 0 }
  for (const operation of operations) counts[operation.status]++
  const result={ total: operations.length, ...counts, operations, next: ctx.state.closed ? [] : recommendations(operations, left) }
  if (!ctx.state.closed && !left?.stop && left?.runs>=2 && left.steps>=4 && ctx.mission?.mode!=='ticket') {
    for(const op of [...byName.values()].sort((a,b)=>priorities.get(b.priority)-priorities.get(a.priority))) {
      const alternative=challenge(op.models)
      if (alternative && !result.challenge) result.challenge={operation:op.name,...alternative}
      const suggestion=interaction(op.groups)
      if (suggestion) {
        result.interaction={operation:op.name,...suggestion}
        break
      }
    }
  }
  return result
}
