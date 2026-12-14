import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { safeLabel } from '../context/safety.js'
import { digest, requireThat as check } from '../core/store.js'
import { expandSamples } from './samples.js'
import { addObservation, interaction } from './interactions.js'
import { recordComparison, challenge, type ComparisonModels } from './challenges.js'
import type { RunContext } from '../core/types.js'
import type { InteractionGroups } from './interactions.js'
import {
  isPriority,
  isRecord as record,
  type BudgetRemaining,
  type ExperimentPlan,
  type ExperimentResult,
  type ExperimentStep,
  type Observation,
  type Operation,
  type OperationLink,
  type PropertyPath,
  type RunRecord,
} from './planning-types.js'

/** Reference to a numbered step in a sealed run. */
export interface StepRef {
  run: string
  step: number
}
interface OperationEvidence extends Operation {
  probes: number
  checks: number
  probe?: StepRef
  check?: StepRef & { source: number; outcome: 'passed' | 'failed' }
}
interface OperationAudit extends OperationEvidence {
  shapes: Set<string>
  booleanResults: Set<boolean>
  groups: InteractionGroups
  models: ComparisonModels
}
/** Observed operation coverage and the evidence behind it. */
export interface OperationSummary extends OperationEvidence {
  bodyShapes: number
  onlyBoolean?: boolean | undefined
  status: 'verified' | 'probed' | 'unprobed'
}
interface SourceValue {
  source: Observation
  path: PropertyPath
  value: unknown
}
type PortfolioContext = Pick<RunContext, 'state' | 'mission'> & { dir?: string }

const priorities = { low: 1, medium: 2, high: 3 }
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
const liveSources = new Set([
  'click',
  'fill',
  'select',
  'check',
  'press',
  'text',
  'cells',
  'inspect',
])
const valueActions = new Set([
  'api',
  'download',
  'select',
  'text',
  'cells',
  'database',
  'controls',
  'geometry',
  'inspect',
  'snapshot',
])
const nameKey = (name: unknown) =>
  safeLabel(name, 120).normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()

/** Add or refine the operations in the session catalog. */
export function declareOperations({ state }: Pick<RunContext, 'state'>, input: unknown) {
  if (input === undefined) return state.operations
  check(!state.closed, 'Sessão encerrada')
  check(Array.isArray(input) && input.length <= 100, 'Informe até 100 operações')
  const catalog = new Map(
    (state.operations ?? []).map((operation) => [nameKey(operation.name), operation]),
  )
  const entries: unknown[] = input
  for (const entry of entries) {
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
    const prior = catalog.get(key)
    catalog.set(key, {
      name: prior?.name ?? name,
      area: area || prior?.area || 'geral',
      priority: item.priority ?? prior?.priority ?? 'medium',
    })
  }
  check(catalog.size <= 100, 'Limite de 100 operações')
  state.operations = [...catalog.values()]
  return state.operations
}

// Compare with the normal sample compiler to preserve its exact constraints after sealing.
function sampleSteps(steps: ExperimentStep[]) {
  const count = steps.length / 2
  if (!Number.isInteger(count) || count < 2 || count > 20) return []
  const cases = steps
    .slice(0, count)
    .map((action, index) => ({ body: action?.body, expected: steps[count + index]?.expected }))
  try {
    const url = steps[0]?.url
    const actual = steps[count]?.actual
    const path = record(actual) ? actual.path : undefined
    const expanded = expandSamples({ samples: { url, path, cases, sideEffectFree: true } })
    return isDeepStrictEqual(steps, expanded.steps) ? cases.map((_, index) => index + 1) : []
  } catch {
    return []
  }
}

// Map interrupted comparisons back to their original requests. Only a reached,
// passing check of the same operation can be suggested as a reference.
/** Identify offline sample assertions with compatible, observed references. */
export function pendingCases(
  plan: ExperimentPlan,
  result: ExperimentResult,
  offline: { step: number; pass: boolean }[],
) {
  if (
    !offline?.some((row) => row.pass === false) ||
    result.status !== 'failed' ||
    result.error?.action !== 'assert' ||
    result.unsettledNetwork?.length
  )
    return []
  const requests = sampleSteps(plan.steps)
  const count = requests.length
  if (!count) return []
  const errorStep = result.error.step
  const passed = new Set(
    (result.observations ?? [])
      .filter((o) => o.action === 'assert' && o.step < errorStep && o.step > count)
      .map((o) => o.step - count),
  )
  const cases = []
  for (const { step, pass } of offline) {
    const source = step - count
    if (pass !== false || step <= errorStep || !requests.includes(source)) continue
    const link = plan.operations?.find((item) =>
      typeof item === 'string'
        ? plan.operations?.length === 1
        : Array.isArray(item?.steps) && item.steps.includes(source),
    )
    const operation = typeof link === 'string' ? link : link?.name
    const reference = (typeof link === 'string' ? requests : link?.steps)?.find((index) =>
      passed.has(index),
    )
    const risk =
      plan.riskChecks?.find((item) => item.step === step)?.risk ??
      (!plan.riskChecks && plan.risks?.length === 1 ? plan.risks[0] : undefined)
    cases.push({
      step,
      source,
      ...(operation && { operation: safeLabel(operation, 120) }),
      ...(risk && { risk }),
      ...(reference && { reference }),
    })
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
          ? sampleSteps(steps)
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

function readEvidence<T>(dir: string, run: RunRecord, kind: 'plan' | 'result'): T {
  const data = readFileSync(join(dir, run.id, `${kind}.json`))
  check(
    digest(data) === (kind === 'plan' ? run.planHash : run.resultHash),
    'Evidência alterada: ' + run.id,
  )
  return JSON.parse(data.toString('utf8').replace(/^\uFEFF/, ''))
}

function sourceValue(
  operand: unknown,
  captured: Map<string, Observation>,
): SourceValue | undefined {
  if (
    !record(operand) ||
    typeof operand.ref !== 'string' ||
    !Object.hasOwn(operand, 'ref') ||
    !Object.keys(operand).every((key) => ['ref', 'path'].includes(key))
  )
    return undefined
  const source = captured.get(operand.ref)
  const path = operand.path ?? []
  if (!source || !Array.isArray(path)) return undefined
  let value = source.value
  const parts: PropertyPath = []
  const segments: unknown[] = path
  for (const part of segments) {
    if (
      !(typeof part === 'string' || (typeof part === 'number' && Number.isInteger(part))) ||
      !value ||
      typeof value !== 'object' ||
      !Object.hasOwn(value, part)
    )
      return undefined
    const descriptor = Object.getOwnPropertyDescriptor(value, part)
    value = descriptor?.value
    parts.push(part)
  }
  return { source, path: parts, value }
}

function verifiesValue(evidence: SourceValue, other: unknown, operator: unknown) {
  if (
    evidence.source.action !== 'api' ||
    evidence.path.length !== 1 ||
    evidence.path[0] !== 'status'
  )
    return true
  // A successful HTTP exchange establishes reachability. A documented client refusal can establish behavior.
  const clientRefusal = (status: unknown) =>
    typeof status === 'number' && Number.isInteger(status) && status >= 400 && status < 500
  return operator === 'equals' && clientRefusal(evidence.value) && clientRefusal(other)
}

// Measure diversity of checked request bodies, never the number of paths
// through the implementation. Do not persist text, field names or hashes.
function shape(value: unknown, depth = 0): unknown {
  if (depth >= 12) return '…'
  if (value === null) return 'null'
  if (Array.isArray(value)) return ['list', ...value.map((v) => shape(v, depth + 1))]
  if (record(value))
    return [
      'object',
      ...Object.keys(value)
        .sort()
        .map((k) => [k, shape(value[k], depth + 1)]),
    ]
  if (typeof value === 'string') return value === '' ? 'empty' : !value.trim() ? 'blank' : 'text'
  if (typeof value === 'number')
    return value === 0
      ? 'zero'
      : [Math.sign(value), Number.isInteger(value) ? 'integer' : 'fraction']
  if (typeof value === 'boolean') return value
  return typeof value
}

function collectEvidence(
  plan: ExperimentPlan,
  result: ExperimentResult,
  links: OperationLink[],
  run: string,
  byName: Map<string, OperationAudit>,
) {
  const batch = sampleSteps(plan.steps).length > 0
  const contexts = new Map<number, string>()
  const byStep = new Map(
    links.flatMap((link) => link.steps.map((step) => [step, byName.get(link.name)])),
  )
  const observations = new Map((result.observations ?? []).map((row) => [row.step, row]))
  const failed =
    result.status === 'failed' && result.error?.action === 'assert' ? result.error : undefined
  const captured = new Map<string, Observation>()
  const interactions: { step: number; target: unknown; session: string }[] = []
  for (const [offset, step] of plan.steps.entries()) {
    const index = offset + 1
    if (failed && index > failed.step) break
    const observation = observations.get(index)
    const operation = byStep.get(index)
    if (step.action !== 'assert') {
      if (observation?.action !== step.action || observation.saveAs !== step.saveAs) continue
      if (
        step.action === 'api' &&
        (!record(observation.value) || !Number.isInteger(observation.value.status))
      )
        continue
      if (valueActions.has(step.action) && !Object.hasOwn(observation, 'value')) continue
      if (operation) {
        operation.probes++
        operation.probe = { run, step: index }
      }
      if (step.saveAs && Object.hasOwn(observation, 'value')) captured.set(step.saveAs, observation)
      if (liveSources.has(step.action) && step.target)
        interactions.push({
          step: index,
          target: step.target,
          session: observation.session ?? 'primary',
        })
      if (step.action === 'navigate' || step.action === 'reload') interactions.length = 0
      continue
    }

    const matchedObservation = failed?.step === index ? failed : observation
    const data =
      failed?.step === index
        ? failed
        : observation?.action === 'assert'
          ? observation.value
          : undefined
    if (
      !record(data) ||
      data.operator !== step.operator ||
      !Object.hasOwn(data, 'actual') ||
      !Object.hasOwn(data, 'expected')
    )
      continue
    if (isDeepStrictEqual(step.actual, step.expected)) continue
    const sources = [sourceValue(step.actual, captured), sourceValue(step.expected, captured)]
    const liveTarget =
      record(step.actual) &&
      Object.keys(step.actual).every((key) => ['target', 'property'].includes(key))
        ? step.actual.target
        : undefined
    if (
      sources[0]
        ? !isDeepStrictEqual(sources[0].value, data.actual)
        : !liveTarget && !isDeepStrictEqual(step.actual, data.actual)
    )
      continue
    if (!isDeepStrictEqual(sources[1] ? sources[1].value : step.expected, data.expected)) continue
    const matched = sources.flatMap((source, side) =>
      source && verifiesValue(source, side === 0 ? data.expected : data.actual, step.operator)
        ? [source.source.step]
        : [],
    )
    if (liveTarget) {
      const session = matchedObservation?.session ?? 'primary'
      const interaction = interactions.findLast(
        (row) => row.session === session && isDeepStrictEqual(row.target, liveTarget),
      )
      if (interaction) matched.push(interaction.step)
    }
    const credited = new Set<OperationAudit>()
    for (const source of matched) {
      const checked = byStep.get(source)
      if (!checked) continue
      const request = plan.steps[source - 1]
      if (request?.action === 'api' && !request.resolveRefs && Object.hasOwn(request, 'body')) {
        checked.shapes.add(digest(JSON.stringify(shape(request.body))))
        const operand = sources.find((s) => s?.source.step === source)
        const value = operand?.value
        if (typeof value === 'boolean') checked.booleanResults.add(value)
        const status = record(operand?.source.value) ? operand.source.value.status : undefined
        if (
          operand?.path[0] === 'body' &&
          step.operator === 'equals' &&
          !sources[1] &&
          typeof status === 'number' &&
          status >= 200 &&
          status < 300 &&
          ['GET', 'POST'].includes(request.method ?? 'GET') &&
          !request.headers &&
          !request.query &&
          !request.pathSegments?.some((p) => p && typeof p === 'object')
        ) {
          let context = contexts.get(source)
          if (context === undefined) {
            const setup = batch
              ? []
              : plan.steps.slice(0, source - 1).filter((s) => s.action !== 'assert')
            context = digest(JSON.stringify([operand.source.session ?? 'primary', setup]))
            contexts.set(source, context)
          }
          const ref = { run, step: source }
          const passed = failed?.step !== index && isDeepStrictEqual(value, step.expected)
          addObservation(checked.groups, request, operand.path, ref, passed, context)
          recordComparison(checked.models, context, request, operand.path, ref, value, passed)
        }
      }
      if (credited.has(checked)) continue
      credited.add(checked)
      checked.checks++
      checked.check = {
        run,
        step: index,
        source,
        outcome: failed?.step === index ? 'failed' : 'passed',
      }
    }
    if (observation?.saveAs && Object.hasOwn(observation, 'value'))
      captured.set(observation.saveAs, observation)
  }
}

function reviewRuns(ctx: PortfolioContext, byName: Map<string, OperationAudit>) {
  if (!ctx.dir) return
  const runs: RunRecord[] = ctx.state.runs ?? []
  for (const run of runs) {
    if (
      run.hasOperations === false ||
      !run.planHash ||
      !run.resultHash ||
      !['passed', 'failed'].includes(run.status) ||
      run.incompleteNetwork ||
      run.counted === false ||
      run.technical
    )
      continue
    const plan = readEvidence<ExperimentPlan>(ctx.dir, run, 'plan')
    if (!plan.operations?.length || plan.counted === false) continue
    const result = readEvidence<ExperimentResult>(ctx.dir, run, 'result')
    if (
      result.status !== run.status ||
      result.unsettledNetwork?.length ||
      result.counted === false ||
      result.technical
    )
      continue
    collectEvidence(plan, result, validateOperationLinks(ctx, plan), run.id, byName)
  }
}

function recommendations(operations: OperationSummary[], left: BudgetRemaining | undefined) {
  if (!left || left.stop) return []
  const limit = Math.min(3, left.runs, Math.floor(left.steps / 2))
  const gaps = operations
    .filter((operation) => operation.status !== 'verified')
    .sort((a, b) => priorities[b.priority] - priorities[a.priority] || a.probes - b.probes)
  const selected = []
  const areas = new Set()
  while (selected.length < limit && gaps.length) {
    const diverse = gaps.findIndex((operation) => !areas.has(nameKey(operation.area)))
    const [operation] = gaps.splice(Math.max(0, diverse), 1)
    if (!operation) break
    const { name, priority, area, status, probe } = operation
    areas.add(nameKey(area))
    selected.push({
      name,
      priority,
      area,
      status,
      action: probe
        ? 'Confira com uma asserção o valor retornado ou o efeito observado.'
        : 'Exercite a operação com uma entrada válida e confira o resultado.',
      ...(probe ? { probe } : {}),
    })
  }
  if (selected.length || left.runs < 2 || left.steps < 4) return selected
  return operations
    .filter(
      (x) =>
        x.status === 'verified' &&
        (x.bodyShapes === 1 || x.onlyBoolean !== undefined) &&
        x.check?.outcome === 'passed',
    )
    .sort((a, b) => priorities[b.priority] - priorities[a.priority] || a.checks - b.checks)
    .slice(0, Math.min(limit, left.runs - 1))
    .map(({ name, area, priority, status, bodyShapes, onlyBoolean }) => ({
      name,
      area,
      priority,
      status,
      bodyShapes,
      action:
        onlyBoolean !== undefined
          ? 'Só foi conferido o resultado booleano ' +
            onlyBoolean +
            '. Se a regra admitir os dois lados, altere um único componente para obter ' +
            !onlyBoolean +
            '.'
          : 'Só uma estrutura de entrada conferida. Se permitido pelo contrato, varie um campo opcional, tipo ou composição e mantenha um controle.',
    }))
}

/** Summarize observed operation coverage and propose the next checks. */
export function portfolio(ctx: PortfolioContext, left?: BudgetRemaining) {
  if (!ctx.state.operations?.length) return undefined
  const byName = new Map<string, OperationAudit>(
    ctx.state.operations.map((item) => [
      nameKey(item.name),
      {
        ...item,
        probes: 0,
        checks: 0,
        shapes: new Set(),
        booleanResults: new Set(),
        groups: new Map(),
        models: new Map(),
      },
    ]),
  )
  reviewRuns(ctx, byName)
  const operations: OperationSummary[] = [...byName.values()].map(
    ({ shapes, booleanResults, groups: _groups, models: _models, ...item }) => ({
      ...item,
      bodyShapes: shapes.size,
      ...(booleanResults.size === 1 ? { onlyBoolean: [...booleanResults][0] } : {}),
      status: item.checks ? 'verified' : item.probes ? 'probed' : 'unprobed',
    }),
  )
  const counts = { unprobed: 0, probed: 0, verified: 0 }
  for (const operation of operations) counts[operation.status]++
  const result: {
    total: number
    unprobed: number
    probed: number
    verified: number
    operations: OperationSummary[]
    next: ReturnType<typeof recommendations>
    challenge?: { operation: string } & NonNullable<ReturnType<typeof challenge>>
    interaction?: { operation: string } & NonNullable<ReturnType<typeof interaction>>
  } = {
    total: operations.length,
    ...counts,
    operations,
    next: ctx.state.closed ? [] : recommendations(operations, left),
  }
  if (
    !ctx.state.closed &&
    left &&
    !left.stop &&
    left.runs >= 2 &&
    left.steps >= 4 &&
    ctx.mission?.mode !== 'ticket'
  ) {
    for (const op of [...byName.values()].sort(
      (a, b) => priorities[b.priority] - priorities[a.priority],
    )) {
      const alternative = challenge(op.models)
      if (alternative && !result.challenge)
        result.challenge = { operation: op.name, ...alternative }
      const suggestion = interaction(op.groups)
      if (suggestion) {
        result.interaction = { operation: op.name, ...suggestion }
        break
      }
    }
  }
  return result
}
