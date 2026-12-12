import { isDeepStrictEqual } from 'node:util'
import { digest, requireThat as check } from '../core/store.mjs'

const identifier = /^[a-zA-Z][\w-]{0,47}$/
const operators = new Set(['equals', 'notEquals', 'sameMultiset', 'contains', 'greaterThan', 'lessThan'])
const productActions = new Set(['api', 'cells', 'controls', 'database', 'download', 'geometry', 'inspect', 'select', 'snapshot', 'text'])
const actions = new Set([
  ...productActions, 'assert', 'check', 'click', 'clock', 'fill', 'navigate', 'network', 'networkRelease',
  'networkWait', 'offline', 'press', 'reload', 'session', 'viewport', 'wait',
])
const saveable = new Set([...productActions, 'assert', 'networkWait'])
const removable = new Set(['cells', 'check', 'click', 'controls', 'fill', 'geometry', 'inspect', 'navigate', 'press', 'reload', 'select', 'snapshot', 'text', 'wait'])
const outcomes = new Set(['passed', 'failed', 'error', 'reproduced', 'inconclusive'])
const priorities = new Map([['low', 1], ['medium', 2], ['high', 3]])

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const isId = (value) => typeof value === 'string' && identifier.test(value)
const hasText = (value) => typeof value === 'string' && Boolean(value.trim())

export function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical)
  if (isObject(value)) return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]))
  return value
}

function validateUrl(value, origin) {
  let url
  try { url = typeof value === 'string' && value.length && new URL(value, origin) } catch { /* Report the scoped error below. */ }
  check(url && url.protocol === origin.protocol && url.origin === origin.origin && !url.username && !url.password,
    'URL fora da origem local da missão')
}

function isParameterToken(value) {
  return isObject(value) && Object.hasOwn(value, '$param')
}

function substitute(value, params) {
  if (Array.isArray(value)) return value.map((item) => substitute(item, params))
  if (!isObject(value)) return value
  if (isParameterToken(value)) {
    const { $param: name, $transform: transform } = value
    check(Object.keys(value).every((key) => ['$param', '$transform'].includes(key)) && params.has(name), `Parâmetro desconhecido ou inválido: ${name}`)
    const input = params.get(name)
    if (transform === undefined) return input
    check(transform === 'reverse' && Array.isArray(input), 'reverse requer um parâmetro com valores que sejam listas')
    return input.toReversed()
  }
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, substitute(item, params)]))
}

function validateTemplate(value, domains) {
  if (Array.isArray(value)) {
    for (const item of value) validateTemplate(item, domains)
  } else if (isParameterToken(value)) {
    const domain = domains.get(value.$param)
    check(domain, `Parâmetro desconhecido ou inválido: ${value.$param}`)
    for (const item of domain) substitute(value, new Map([[value.$param, item]]))
  } else if (isObject(value)) {
    for (const item of Object.values(value)) validateTemplate(item, domains)
  }
}

function observation(operand, saved, allowTarget) {
  if (!isObject(operand)) return undefined
  const keys = Object.keys(operand)
  if (typeof operand.ref === 'string' && keys.every((key) => ['ref', 'path', 'column', 'aggregate'].includes(key))) {
    check(saved.has(operand.ref), `Observação desconhecida: ${operand.ref}`)
    return productActions.has(saved.get(operand.ref)) ? `ref:${operand.ref}` : undefined
  }
  if (allowTarget && operand.target && keys.every((key) => ['target', 'property'].includes(key))) return 'dom'
  return undefined
}

function compileScenario(raw, ctx) {
  check(isObject(raw) && isId(raw.id), 'Informe id do cenário com até 48 letras, dígitos, hífens ou sublinhados')
  const { id, title, expected, source, alternative, priority = 'medium', risks = [], parameters = {}, repeatable = true } = raw
  check([title, expected, source, alternative].every(hasText), `Informe title, expected, source e alternative de ${id}`)
  check(priorities.has(priority) && typeof repeatable === 'boolean', `Prioridade ou repeatable inválido em ${id}`)
  check(Array.isArray(risks) && risks.every((risk) => ctx.state.candidates?.some((candidate) => candidate.id === risk)), `Risco desconhecido em ${id}`)
  check(isObject(parameters), `parameters deve ser um objeto em ${id}`)
  const domains = new Map(Object.keys(parameters).sort().map((name) => [name, parameters[name]]))
  for (const [name, values] of domains) {
    check(isId(name) && Array.isArray(values) && values.length, `Informe domínio de ${name} em ${id}`)
    check(values.every((value, index) => values.findIndex((other) => isDeepStrictEqual(other, value)) === index), `Domínio com valores repetidos: ${name} em ${id}`)
  }

  check(Array.isArray(raw.steps) && raw.steps.length && Array.isArray(raw.checks) && raw.checks.length, `Informe steps e checks em ${id}`)
  check(raw.steps.length + raw.checks.length <= 100, `Mais de 100 passos no cenário ${id}`)
  const saved = new Map()
  const origin = new URL(ctx.mission.url)
  for (const step of raw.steps) {
    check(isObject(step) && actions.has(step.action), `Ação declarativa desconhecida em ${id}`)
    validateTemplate(step, domains)
    if (step.saveAs !== undefined) {
      check(isId(step.saveAs) && saveable.has(step.action) && !saved.has(step.saveAs), `saveAs inválido ou repetido em ${id}`)
      saved.set(step.saveAs, step.action)
    }
    if (step.removable !== undefined) check(step.removable === true && removable.has(step.action), `Ação ${step.action} não pode ser removida em ${id}`)
    if (['api', 'navigate', 'network'].includes(step.action)) {
      const urls = isParameterToken(step.url)
        ? domains.get(step.url.$param).map((value) => substitute(step.url, new Map([[step.url.$param, value]])))
        : [step.url]
      for (const url of urls) validateUrl(url, origin)
    }
  }

  const checkIds = new Set()
  for (const assertion of raw.checks) {
    check(isObject(assertion) && isId(assertion.id) && !checkIds.has(assertion.id) && !saved.has(assertion.id), `ID de verificação inválido ou repetido em ${id}`)
    check(['property', 'metamorphic'].includes(assertion.kind) && operators.has(assertion.operator), `Tipo ou operador de verificação inválido em ${id}`)
    check(Object.hasOwn(assertion, 'actual') && Object.hasOwn(assertion, 'expected'), `Informe actual e expected em ${id}`)
    validateTemplate(assertion, domains)
    const actual = observation(assertion.actual, saved, true)
    const reference = observation(assertion.expected, saved, false)
    check(actual || reference, `A verificação ${assertion.id} precisa observar o produto`)
    if (assertion.kind === 'metamorphic') {
      check(actual && reference && actual !== reference, `A relação ${assertion.id} precisa de duas observações distintas do produto`)
    }
    checkIds.add(assertion.id)
  }

  let control
  if (raw.control !== undefined) {
    check(isObject(raw.control) && Object.keys(raw.control).length === domains.size, `Informe todos os parâmetros do controle em ${id}`)
    control = Array.from(domains, ([name, values]) => {
      const index = values.findIndex((value) => isDeepStrictEqual(value, raw.control[name]))
      check(Object.hasOwn(raw.control, name) && index !== -1, `Controle fora do domínio de ${name} em ${id}`)
      return index
    })
  }
  if (raw.when !== undefined) {
    check(isObject(raw.when) && isId(raw.when.scenario) && outcomes.has(raw.when.outcome), `Gatilho inválido em ${id}`)
    check(raw.when.check === undefined || (isId(raw.when.check) && raw.when.outcome !== 'error'),
      `ID de verificação inválido no gatilho de ${id}`)
  }

  return {
    id, title, expected, source, alternative, risks, repeatable, domains, control, when: raw.when,
    weight: priorities.get(priority), steps: raw.steps, checks: raw.checks, checkIds,
    combinations: Array.from(domains.values()).reduce((size, domain) => size * BigInt(domain.length), 1n),
  }
}

export function explorationSpec(ctx, input, maxRuns) {
  check(isObject(input) && Array.isArray(input.scenarios) && input.scenarios.length, 'Informe scenarios para explorar')
  const { seed = 'qa', maxCases = maxRuns, maxShrinkRuns = Math.min(6, maxRuns), scenarios: raw } = input
  check((hasText(seed) && seed.length <= 100) || Number.isSafeInteger(seed), 'Seed inválida')
  check(Number.isSafeInteger(maxCases) && maxCases > 0, 'maxCases deve ser inteiro positivo')
  check(Number.isSafeInteger(maxShrinkRuns) && maxShrinkRuns >= 0, 'maxShrinkRuns deve ser inteiro não negativo')
  const scenarios = raw.map((entry) => compileScenario(entry, ctx))
  const byId = new Map(scenarios.map((scenario) => [scenario.id, scenario]))
  check(byId.size === scenarios.length, 'IDs de cenário repetidos')
  for (const scenario of scenarios) {
    const seen = new Set([scenario.id])
    for (let when = scenario.when; when; ) {
      const previous = byId.get(when.scenario)
      check(previous && !seen.has(previous.id), `Cenário desconhecido ou gatilho circular em ${scenario.id}`)
      check(when.check === undefined || previous.checkIds.has(when.check), `Verificação desconhecida no gatilho de ${scenario.id}`)
      seen.add(previous.id)
      when = previous.when
    }
  }
  const id = digest(JSON.stringify(canonical({ seed, maxCases, maxShrinkRuns, scenarios: raw })))
  return { id, seed, maxCases, maxShrinkRuns, scenarios, byId }
}

export function parametersFor(scenario, indices) {
  return Object.fromEntries(Array.from(scenario.domains, ([key, domain], index) => [key, domain[indices[index]]]))
}

export function compileCase(scenario, { indices, removed }) {
  const params = new Map(Object.entries(parametersFor(scenario, indices)))
  const steps = scenario.steps.flatMap(({ removable, ...step }, index) => removed.includes(index) ? [] : [substitute(step, params)])
  for (const { id, operator, actual, expected } of scenario.checks) {
    steps.push(substitute({ action: 'assert', saveAs: id, operator, actual, expected }, params))
  }
  return {
    hypothesis: scenario.title, expected: scenario.expected, source: scenario.source,
    alternative: scenario.alternative, risks: scenario.risks, steps,
  }
}
