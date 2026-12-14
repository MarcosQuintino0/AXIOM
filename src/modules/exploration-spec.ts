import {
  type ExperimentPlan,
  type ExperimentStep,
  isPriority,
  isRecord as isObject,
} from '../contracts/planning.js'
import { requireThat as check } from '../core/shared/assertions.js'
import { digest } from '../core/shared/hash.js'
import type { RunContext } from '../core/types.js'
import { compileInstructions } from './exploration-spec/instructions.js'
import {
  canonical,
  controlIndices,
  isId,
  parameterDomains,
  substitute,
} from './exploration-spec/parameters.js'

export { canonical }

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

const outcomes = new Set(['passed', 'failed', 'error', 'reproduced', 'inconclusive'])
const priorities = { low: 1, medium: 2, high: 3 }

const hasText = (value: unknown): value is string =>
  typeof value === 'string' && Boolean(value.trim())

type ExplorationContext = Pick<RunContext, 'state' | 'mission'>

function scenarioRisks(id: string, risks: unknown, ctx: ExplorationContext) {
  check(
    Array.isArray(risks) &&
      risks.every(
        (risk): risk is string =>
          typeof risk === 'string' &&
          Boolean(ctx.state.candidates?.some((candidate) => candidate.id === risk)),
      ),
    `Risco desconhecido em ${id}`,
  )

  return risks
}

function trigger(id: string, raw: Record<string, unknown>): ScenarioTrigger | undefined {
  if (raw.when === undefined) return undefined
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
  return {
    scenario: raw.when.scenario,
    outcome: raw.when.outcome,
    ...(raw.when.check === undefined ? {} : { check: raw.when.check }),
  }
}

function scenarioDetails(id: string, raw: Record<string, unknown>, ctx: ExplorationContext) {
  const {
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

  return {
    id,
    title,
    expected,
    source,
    alternative,
    risks: scenarioRisks(id, risks, ctx),
    repeatable,
    parameters,
    weight: priorities[priority],
  }
}

function compileScenario(raw: unknown, ctx: ExplorationContext) {
  check(
    isObject(raw) && isId(raw.id),
    'Informe id do cenário com até 48 letras, dígitos, hífens ou sublinhados',
  )

  const id = raw.id
  const { parameters, weight, ...details } = scenarioDetails(id, raw, ctx)
  const domains = parameterDomains(id, parameters)
  const instructions = compileInstructions(raw, id, domains, ctx.mission.url)
  const control = controlIndices(id, domains, raw.control)
  const when = trigger(id, raw)
  return {
    ...details,
    domains,
    control,
    when,
    weight,
    ...instructions,
    combinations: Array.from(domains.values()).reduce(
      (size, domain) => size * BigInt(domain.length),
      1n,
    ),
  }
}

/** A validated executable scenario and its parameter domains. */
export type CompiledScenario = ReturnType<typeof compileScenario>

function indexScenarios(scenarios: CompiledScenario[]) {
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

  return byId
}

function executionLimits(input: Record<string, unknown>, maxRuns: number) {
  const { seed = 'qa', maxCases = maxRuns, maxShrinkRuns = Math.min(6, maxRuns) } = input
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

  return { seed, maxCases, maxShrinkRuns }
}

/** Validate an exploration specification against the mission's allowed origin and risks. */
export function explorationSpec(ctx: ExplorationContext, input: unknown, maxRuns: number) {
  check(
    isObject(input) && Array.isArray(input.scenarios) && input.scenarios.length,
    'Informe scenarios para explorar',
  )

  const { seed, maxCases, maxShrinkRuns } = executionLimits(input, maxRuns)
  const raw: unknown[] = input.scenarios
  const scenarios = raw.map((entry: unknown) => compileScenario(entry, ctx))
  const byId = indexScenarios(scenarios)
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
