import { isDeepStrictEqual } from 'node:util'

import { safeLabel } from '../../context/safety.js'
import {
  type ExperimentPlan,
  type ExperimentResult,
  type ExperimentStep,
  isPriority,
  isRecord as record,
  type Operation,
  type OperationLink,
} from '../../contracts/planning.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import type { RunContext } from '../../core/types.js'
import { expandSamples } from '../samples.js'

const productActions = new Set([
  'api',
  'navigate',
  'reload',
  'click',
  'fill',
  'select',
  'check',
  'press',
  'download',
  'text',
  'cells',
  'database',
  'controls',
  'geometry',
  'inspect',
  'snapshot',
])
/** Keep a catalog identity stable across case, whitespace and character-width differences. */
export const nameKey = (name: unknown) =>
  safeLabel(name, 120).normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()

function validateEntry(entry: unknown) {
  const item = typeof entry === 'string' ? { name: entry } : entry
  check(
    record(item) && Object.keys(item).every((key) => ['name', 'area', 'priority'].includes(key)),
    'Informe o nome, a área ou a prioridade de cada operação',
  )
  const name = safeLabel(item.name, 120).trim()
  const key = nameKey(name)
  const area = safeLabel(item.area, 120).trim()
  check(
    key &&
      (item.area === undefined || area) &&
      (item.priority === undefined || isPriority(item.priority)),
    'Nome, área ou prioridade inválida em operations',
  )

  return { name, key, area, priority: item.priority }
}

function mergeEntry(catalog: Map<string, Operation>, entry: unknown) {
  const { name, key, area, priority } = validateEntry(entry)
  const prior = catalog.get(key)
  catalog.set(key, {
    name: prior?.name ?? name,
    area: area || prior?.area || 'geral',
    priority: priority ?? prior?.priority ?? 'medium',
  })
}

/** Add or refine the operations in the session catalog. */
export function declareOperations({ state }: Pick<RunContext, 'state'>, input: unknown) {
  if (input === undefined) return state.operations
  check(!state.closed, 'Sessão encerrada')
  check(Array.isArray(input) && input.length <= 100, 'Informe até 100 operações')
  const catalog = new Map<string, Operation>(
    (state.operations ?? []).map((operation) => [nameKey(operation.name), operation]),
  )
  const entries: unknown[] = input
  for (const entry of entries) {
    mergeEntry(catalog, entry)
  }
  check(catalog.size <= 100, 'Limite de 100 operações')
  state.operations = [...catalog.values()]
  return state.operations
}

function samplePath(step: ExperimentStep | undefined) {
  const actual = step?.actual
  return record(actual) ? actual.path : undefined
}

/** Recompile the sealed sample to avoid attributing arbitrary step sequences to a single operation. */
export function sampleSteps(steps: ExperimentStep[], independent = false) {
  const count = steps.length / 2
  if (!Number.isInteger(count) || count < 2 || count > 20) return []
  const cases = steps.slice(0, count).map((action, index) => {
    const checkStep = steps[count + index]
    return { body: action?.body, expected: checkStep?.expected, path: samplePath(checkStep) }
  })
  try {
    const url = steps[0]?.url
    if (!independent && cases.some((row) => !isDeepStrictEqual(row.path, cases[0]?.path))) return []
    const expanded = expandSamples({ samples: { url, cases, sideEffectFree: true } })
    return isDeepStrictEqual(steps, expanded.steps) ? cases.map((_, index) => index + 1) : []
  } catch {
    return []
  }
}

function pendingOperation(
  plan: ExperimentPlan,
  source: number,
  requests: number[],
  passed: Set<number>,
) {
  const link = plan.operations?.find((item) =>
    typeof item === 'string'
      ? plan.operations?.length === 1
      : Array.isArray(item?.steps) && item.steps.includes(source),
  )
  const operation = typeof link === 'string' ? link : link?.name
  const reference = (typeof link === 'string' ? requests : link?.steps)?.find(
    (index) =>
      passed.has(index) &&
      isDeepStrictEqual(
        samplePath(plan.steps[requests.length + index - 1]),
        samplePath(plan.steps[requests.length + source - 1]),
      ),
  )

  return { operation, reference }
}

function pendingRisk(plan: ExperimentPlan, step: number) {
  return (
    plan.riskChecks?.find((item) => item.step === step)?.risk ??
    (!plan.riskChecks && plan.risks?.length === 1 ? plan.risks[0] : undefined)
  )
}

function pendingCase(plan: ExperimentPlan, step: number, requests: number[], passed: Set<number>) {
  const source = step - requests.length
  const { operation, reference } = pendingOperation(plan, source, requests, passed)
  const risk = pendingRisk(plan, step)
  return {
    step,
    source,
    ...(operation && { operation: safeLabel(operation, 120) }),
    ...(risk && { risk }),
    ...(reference && { reference }),
  }
}

function passingSamples(result: ExperimentResult, errorStep: number, count: number) {
  return new Set(
    (result.observations ?? [])
      .filter((o) => o.action === 'assert' && o.step < errorStep && o.step > count)
      .map((o) => o.step - count),
  )
}

function failedSampleStep(result: ExperimentResult) {
  if (
    result.status !== 'failed' ||
    result.error?.action !== 'assert' ||
    result.unsettledNetwork?.length
  )
    return undefined
  return result.error
}

/** Identify offline sample assertions with compatible, observed references. */
export function pendingCases(
  plan: ExperimentPlan,
  result: ExperimentResult,
  offline: { step: number; pass: boolean }[],
) {
  if (!offline?.some((row) => row.pass === false)) return []
  const failure = failedSampleStep(result)
  if (!failure) return []
  const requests = sampleSteps(plan.steps, plan.independentSamples)
  const count = requests.length
  if (!count) return []
  const errorStep = failure.step

  const passed = passingSamples(result, errorStep, count)
  const cases = []
  for (const { step, pass } of offline) {
    const source = step - count
    if (pass !== false || step <= errorStep || !requests.includes(source)) continue
    cases.push(pendingCase(plan, step, requests, passed))
  }
  return cases
}

/** Validate links from the operation catalog to reached product steps. */
export function validateOperationLinks(
  { state }: Pick<RunContext, 'state'>,
  plan: ExperimentPlan,
): OperationLink[] {
  if (plan.operations === undefined) return []
  const { operations, steps } = plan
  check(
    Array.isArray(operations) && operations.length <= 100 && Array.isArray(steps),
    'Informe vínculos de operations e seus passos de produto',
  )
  const catalog = new Set((state.operations ?? []).map((item) => nameKey(item.name)))
  const used = new Set()
  return operations.map((entry) => {
    const name = nameKey(typeof entry === 'string' ? entry : entry?.name)
    check(catalog.has(name), 'Declare no catálogo a operação vinculada em run.operations')
    const indexes =
      typeof entry === 'string'
        ? operations.length === 1
          ? sampleSteps(steps, plan.independentSamples)
          : undefined
        : entry?.steps
    check(
      Array.isArray(indexes) &&
        indexes.length > 0 &&
        indexes.every(
          (index) =>
            Number.isSafeInteger(index) &&
            index > 0 &&
            productActions.has(steps[index - 1]?.action ?? ''),
        ),
      'Vincule operations a passos de produto; use um nome simples apenas em run.samples',
    )
    for (const index of indexes) {
      check(!used.has(index), 'Vincule cada passo a uma operação')
      used.add(index)
    }
    return { name, steps: indexes }
  })
}
