import { isDeepStrictEqual } from 'node:util'

import {
  type ExperimentPlan,
  type ExperimentStep,
  isPriority,
  isRecord as isObject,
} from '../contracts/planning.js'
import { requireThat as check } from '../core/shared/assertions.js'
import { digest } from '../core/shared/hash.js'
import type { RunContext } from '../core/types.js'

/** Selected parameter indices and omitted steps for one execution. */
export interface ScenarioVariant {
  indices: number[]
  removed: number[]
}
interface ScenarioTrigger {
  scenario: string
  outcome: string
  check?: string
}
interface ScenarioCheck {
  id: string
  kind: 'property' | 'metamorphic'
  operator: string
  actual: unknown
  expected: unknown
}
interface ScenarioStep extends Record<string, unknown> {
  action: string
  removable?: true
}

const identifier = /^[a-zA-Z][\w-]{0,47}$/
const operators = new Set([
  'equals',
  'notEquals',
  'sameMultiset',
  'contains',
  'greaterThan',
  'lessThan',
])
const productActions = new Set([
  'api',
  'cells',
  'controls',
  'database',
  'download',
  'geometry',
  'inspect',
  'select',
  'snapshot',
  'text',
])
const actions = new Set([
  ...productActions,
  'assert',
  'check',
  'click',
  'clock',
  'fill',
  'navigate',
  'network',
  'networkRelease',
  'networkWait',
  'offline',
  'press',
  'reload',
  'session',
  'viewport',
  'wait',
])
const saveable = new Set([...productActions, 'assert', 'networkWait'])
const removable = new Set([
  'cells',
  'check',
  'click',
  'controls',
  'fill',
  'geometry',
  'inspect',
  'navigate',
  'press',
  'reload',
  'select',
  'snapshot',
  'text',
  'wait',
])
const outcomes = new Set(['passed', 'failed', 'error', 'reproduced', 'inconclusive'])
const priorities = { low: 1, medium: 2, high: 3 }

const isId = (value: unknown): value is string =>
  typeof value === 'string' && identifier.test(value)
const hasText = (value: unknown): value is string =>
  typeof value === 'string' && Boolean(value.trim())

/** Sort object keys throughout a value to produce stable JSON. */
export function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (isObject(value))
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonical(value[key])]),
    )
  return value
}

function validateUrl(value: unknown, origin: URL) {
  let url: URL | undefined
  try {
    if (typeof value === 'string' && value.length) url = new URL(value, origin)
  } catch {
    /* Report the scoped error below. */
  }
  check(
    url &&
      url.protocol === origin.protocol &&
      url.origin === origin.origin &&
      !url.username &&
      !url.password,
    'URL fora da origem local da missão',
  )
}

function isParameterToken(value: unknown): value is Record<string, unknown> & { $param: unknown } {
  return isObject(value) && Object.hasOwn(value, '$param')
}

function substitute(value: unknown, params: Map<string, unknown>): unknown {
  if (Array.isArray(value)) return value.map((item) => substitute(item, params))
  if (!isObject(value)) return value
  if (isParameterToken(value)) {
    const { $param: name, $transform: transform } = value
    check(
      Object.keys(value).every((key) => ['$param', '$transform'].includes(key)) &&
        typeof name === 'string' &&
        params.has(name),
      `Parâmetro desconhecido ou inválido: ${name}`,
    )
    const input = params.get(name)
    if (transform === undefined) return input
    check(
      transform === 'reverse' && Array.isArray(input),
      'reverse requer um parâmetro com valores que sejam listas',
    )
    return input.toReversed()
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, substitute(item, params)]),
  )
}

function validateTemplate(value: unknown, domains: Map<string, unknown[]>) {
  if (Array.isArray(value)) {
    for (const item of value) validateTemplate(item, domains)
  } else if (isParameterToken(value)) {
    const name = value.$param
    const domain = typeof name === 'string' ? domains.get(name) : undefined
    check(typeof name === 'string' && domain, `Parâmetro desconhecido ou inválido: ${value.$param}`)
    for (const item of domain) substitute(value, new Map([[name, item]]))
  } else if (isObject(value)) {
    for (const item of Object.values(value)) validateTemplate(item, domains)
  }
}

function observation(operand: unknown, saved: Map<string, string>, allowTarget: boolean) {
  if (!isObject(operand)) return undefined
  const keys = Object.keys(operand)
  if (
    typeof operand.ref === 'string' &&
    keys.every((key) => ['ref', 'path', 'column', 'aggregate'].includes(key))
  ) {
    check(saved.has(operand.ref), `Observação desconhecida: ${operand.ref}`)
    return productActions.has(saved.get(operand.ref) ?? '') ? `ref:${operand.ref}` : undefined
  }
  if (allowTarget && operand.target && keys.every((key) => ['target', 'property'].includes(key)))
    return 'dom'
  return undefined
}

function explorationOrigin(url: string | undefined): URL {
  check(typeof url === 'string', 'Mission URL is required for exploration')
  return new URL(url)
}

function compileScenario(raw: unknown, ctx: Pick<RunContext, 'state' | 'mission'>) {
  check(
    isObject(raw) && isId(raw.id),
    'Informe id do cenário com até 48 letras, dígitos, hífens ou sublinhados',
  )
  const {
    id,
    title,
    expected,
    source,
    alternative,
    priority = 'medium',
    risks = [],
    parameters = {},
    repeatable = true,
  } = raw
  check(
    hasText(title) && hasText(expected) && hasText(source) && hasText(alternative),
    `Informe title, expected, source e alternative de ${id}`,
  )
  check(
    isPriority(priority) && typeof repeatable === 'boolean',
    `Prioridade ou repeatable inválido em ${id}`,
  )
  check(
    Array.isArray(risks) &&
      risks.every(
        (risk): risk is string =>
          typeof risk === 'string' &&
          Boolean(ctx.state.candidates?.some((candidate) => candidate.id === risk)),
      ),
    `Risco desconhecido em ${id}`,
  )
  check(isObject(parameters), `parameters deve ser um objeto em ${id}`)
  const domains = new Map<string, unknown[]>()
  for (const name of Object.keys(parameters).sort()) {
    const values = parameters[name]
    check(
      isId(name) && Array.isArray(values) && values.length,
      `Informe domínio de ${name} em ${id}`,
    )
    const domain: unknown[] = values
    domains.set(name, domain)
    check(
      domain.every(
        (value, index) => domain.findIndex((other) => isDeepStrictEqual(other, value)) === index,
      ),
      `Domínio com valores repetidos: ${name} em ${id}`,
    )
  }

  check(
    Array.isArray(raw.steps) && raw.steps.length && Array.isArray(raw.checks) && raw.checks.length,
    `Informe steps e checks em ${id}`,
  )
  check(raw.steps.length + raw.checks.length <= 100, `Mais de 100 passos no cenário ${id}`)
  const saved = new Map<string, string>()
  const steps: ScenarioStep[] = []
  const rawSteps: unknown[] = raw.steps
  const origin = explorationOrigin(ctx.mission.url)
  for (const step of rawSteps) {
    check(
      isObject(step) && typeof step.action === 'string' && actions.has(step.action),
      `Ação declarativa desconhecida em ${id}`,
    )
    validateTemplate(step, domains)
    if (step.saveAs !== undefined) {
      check(
        isId(step.saveAs) && saveable.has(step.action) && !saved.has(step.saveAs),
        `saveAs inválido ou repetido em ${id}`,
      )
      saved.set(step.saveAs, step.action)
    }
    if (step.removable !== undefined)
      check(
        step.removable === true && removable.has(step.action),
        `Ação ${step.action} não pode ser removida em ${id}`,
      )
    if (['api', 'navigate', 'network'].includes(step.action)) {
      if (isParameterToken(step.url)) {
        const name = step.url.$param
        const domain = typeof name === 'string' ? domains.get(name) : undefined
        check(typeof name === 'string' && domain, 'Parâmetro de URL desconhecido')
        for (const value of domain)
          validateUrl(substitute(step.url, new Map([[name, value]])), origin)
      } else {
        validateUrl(step.url, origin)
      }
    }
    steps.push({
      ...step,
      action: step.action,
      ...(step.removable === true ? { removable: true } : {}),
    })
  }

  const checkIds = new Set<string>()
  const checks: ScenarioCheck[] = []
  const rawChecks: unknown[] = raw.checks
  for (const assertion of rawChecks) {
    check(
      isObject(assertion) &&
        isId(assertion.id) &&
        !checkIds.has(assertion.id) &&
        !saved.has(assertion.id),
      `ID de verificação inválido ou repetido em ${id}`,
    )
    check(
      (assertion.kind === 'property' || assertion.kind === 'metamorphic') &&
        typeof assertion.operator === 'string' &&
        operators.has(assertion.operator),
      `Tipo ou operador de verificação inválido em ${id}`,
    )
    check(
      Object.hasOwn(assertion, 'actual') && Object.hasOwn(assertion, 'expected'),
      `Informe actual e expected em ${id}`,
    )
    validateTemplate(assertion, domains)
    const actual = observation(assertion.actual, saved, true)
    const reference = observation(assertion.expected, saved, false)
    check(actual || reference, `A verificação ${assertion.id} precisa observar o produto`)
    if (assertion.kind === 'metamorphic') {
      check(
        actual && reference && actual !== reference,
        `A relação ${assertion.id} precisa de duas observações distintas do produto`,
      )
    }
    checkIds.add(assertion.id)
    checks.push({
      id: assertion.id,
      kind: assertion.kind,
      operator: assertion.operator,
      actual: assertion.actual,
      expected: assertion.expected,
    })
  }

  let control: number[] | undefined
  const rawControl = raw.control
  if (rawControl !== undefined) {
    check(
      isObject(rawControl) && Object.keys(rawControl).length === domains.size,
      `Informe todos os parâmetros do controle em ${id}`,
    )
    control = Array.from(domains, ([name, values]) => {
      const index = values.findIndex((value) => isDeepStrictEqual(value, rawControl[name]))
      check(
        Object.hasOwn(rawControl, name) && index !== -1,
        `Controle fora do domínio de ${name} em ${id}`,
      )
      return index
    })
  }
  let when: ScenarioTrigger | undefined
  if (raw.when !== undefined) {
    check(
      isObject(raw.when) &&
        isId(raw.when.scenario) &&
        typeof raw.when.outcome === 'string' &&
        outcomes.has(raw.when.outcome),
      `Gatilho inválido em ${id}`,
    )
    check(
      raw.when.check === undefined || (isId(raw.when.check) && raw.when.outcome !== 'error'),
      `ID de verificação inválido no gatilho de ${id}`,
    )
    when = {
      scenario: raw.when.scenario,
      outcome: raw.when.outcome,
      ...(raw.when.check === undefined ? {} : { check: raw.when.check }),
    }
  }

  return {
    id,
    title,
    expected,
    source,
    alternative,
    risks,
    repeatable,
    domains,
    control,
    when,
    weight: priorities[priority],
    steps,
    checks,
    checkIds,
    combinations: Array.from(domains.values()).reduce(
      (size, domain) => size * BigInt(domain.length),
      1n,
    ),
  }
}

/** A validated executable scenario and its parameter domains. */
export type CompiledScenario = ReturnType<typeof compileScenario>

/** Validate an exploration specification against the mission's allowed origin and risks. */
export function explorationSpec(
  ctx: Pick<RunContext, 'state' | 'mission'>,
  input: unknown,
  maxRuns: number,
) {
  check(
    isObject(input) && Array.isArray(input.scenarios) && input.scenarios.length,
    'Informe scenarios para explorar',
  )
  const {
    seed = 'qa',
    maxCases = maxRuns,
    maxShrinkRuns = Math.min(6, maxRuns),
    scenarios: raw,
  } = input
  check(
    (hasText(seed) && seed.length <= 100) ||
      (typeof seed === 'number' && Number.isSafeInteger(seed)),
    'Seed inválida',
  )
  check(
    typeof maxCases === 'number' && Number.isSafeInteger(maxCases) && maxCases > 0,
    'maxCases deve ser inteiro positivo',
  )
  check(
    typeof maxShrinkRuns === 'number' && Number.isSafeInteger(maxShrinkRuns) && maxShrinkRuns >= 0,
    'maxShrinkRuns deve ser inteiro não negativo',
  )
  const scenarios = raw.map((entry) => compileScenario(entry, ctx))
  const byId = new Map(scenarios.map((scenario) => [scenario.id, scenario]))
  check(byId.size === scenarios.length, 'IDs de cenário repetidos')
  for (const scenario of scenarios) {
    const seen = new Set([scenario.id])
    for (let when = scenario.when; when;) {
      const previous = byId.get(when.scenario)
      check(
        previous && !seen.has(previous.id),
        `Cenário desconhecido ou gatilho circular em ${scenario.id}`,
      )
      check(
        when.check === undefined || previous.checkIds.has(when.check),
        `Verificação desconhecida no gatilho de ${scenario.id}`,
      )
      seen.add(previous.id)
      when = previous.when
    }
  }
  const id = digest(JSON.stringify(canonical({ seed, maxCases, maxShrinkRuns, scenarios: raw })))
  return { id, seed, maxCases, maxShrinkRuns, scenarios, byId }
}

/** An exploration campaign's validated specification. */
export type ExplorationSpec = ReturnType<typeof explorationSpec>

/** Read parameter values for a candidate execution. */
export function parametersFor(scenario: CompiledScenario, indices: number[]) {
  return Object.fromEntries(
    Array.from(scenario.domains, ([key, domain], index) => {
      const selected = indices[index]
      check(selected !== undefined, 'Índice de parâmetro ausente')
      return [key, domain[selected]]
    }),
  )
}

function compileStep(step: Record<string, unknown>, params: Map<string, unknown>): ExperimentStep {
  const value = substitute(step, params)
  check(isObject(value) && typeof value.action === 'string', 'Ação declarativa inválida')
  const { action, ...fields } = value
  return { ...fields, action }
}

/** Substitute parameters and compile one auditable execution plan. */
export function compileCase(
  scenario: CompiledScenario,
  { indices, removed }: ScenarioVariant,
): ExperimentPlan {
  const params = new Map(Object.entries(parametersFor(scenario, indices)))
  const steps = scenario.steps.flatMap(({ removable: _removable, ...step }, index) =>
    removed.includes(index) ? [] : [compileStep(step, params)],
  )
  for (const { id, operator, actual, expected } of scenario.checks) {
    steps.push(compileStep({ action: 'assert', saveAs: id, operator, actual, expected }, params))
  }
  return {
    hypothesis: scenario.title,
    expected: scenario.expected,
    source: scenario.source,
    alternative: scenario.alternative,
    risks: scenario.risks,
    steps,
  }
}
