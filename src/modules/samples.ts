import { isDeepStrictEqual } from 'node:util'

import {
  type ExperimentPlan,
  type ExperimentStep,
  isRecord as record,
  type PropertyPath,
  type RiskCheck,
} from '../contracts/planning.js'
import { requireThat as check } from '../core/shared/assertions.js'

const keys = (value: unknown, allowed: readonly string[]): value is Record<string, unknown> =>
  record(value) && Object.keys(value).every((key) => allowed.includes(key))

const validPart = (value: unknown): value is string | number =>
  (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) ||
  (typeof value === 'string' && Boolean(value.trim()) && value.length <= 120)

function isLocalPath(url: unknown): url is string {
  return typeof url === 'string' && /^\/(?!\/)/.test(url) && !/[\\\s#]/.test(url)
}

function isResponsePath(path: unknown, allowStatus: boolean): path is PropertyPath {
  return (
    Array.isArray(path) &&
    path.length > 0 &&
    path.length <= 12 &&
    (path[0] === 'body' || (allowStatus && path[0] === 'status')) &&
    path.every(validPart)
  )
}

function sampleTable(samples: unknown) {
  check(
    !record(samples) || !Object.hasOwn(samples, 'method'),
    'Remova samples.method. O lote usa POST. Para outro método use steps.',
  )
  check(
    keys(samples, ['url', 'path', 'cases', 'sideEffectFree']) && samples.sideEffectFree === true,
    'Confirme que a operação é um cálculo independente sem efeitos colaterais',
  )
  const { url, path, cases } = samples
  check(isLocalPath(url), 'Use um caminho local em samples')
  check(path === undefined || isResponsePath(path, true), 'Caminho de resposta inválido')
  check(Array.isArray(cases) && cases.length >= 2 && cases.length <= 20, 'Informe 2 a 20 casos')

  return { url, path, cases }
}

function sampleBindings(plan: Record<string, unknown>, cases: unknown[]) {
  const byOperation = new Map<string, number[]>()
  const riskChecks: RiskCheck[] = []
  const operations = cases.some((row) => record(row) && Object.hasOwn(row, 'operation'))
  const risks = cases.some((row) => record(row) && Object.hasOwn(row, 'risk'))
  check(
    !operations || plan.operations === undefined,
    'Defina operações por linha ou no plano, nunca nos dois',
  )
  check(
    !risks || (plan.riskChecks === undefined && plan.probes === undefined),
    'Defina vínculos de risco por linha ou no plano',
  )

  return {
    byOperation: operations ? byOperation : undefined,
    riskChecks: risks ? riskChecks : undefined,
  }
}

function bindSample(
  row: Record<string, unknown>,
  bindings: ReturnType<typeof sampleBindings>,
  position: { step: number; assertion: number },
  declaredRisks: unknown,
) {
  const { byOperation, riskChecks } = bindings
  if (byOperation) {
    check(
      typeof row.operation === 'string' && row.operation.trim(),
      'Informe operation em todas as linhas',
    )
    const steps = byOperation.get(row.operation) ?? []
    steps.push(position.step)
    byOperation.set(row.operation, steps)
  }
  if (riskChecks) {
    check(
      typeof row.risk === 'string' &&
        Array.isArray(declaredRisks) &&
        declaredRisks.includes(row.risk),
      'Informe risk de run.risks em todas as linhas',
    )
    riskChecks.push({ risk: row.risk, step: position.assertion })
  }
}

/** Compile an explicit sample table or relation into auditable steps. */
export function expandSamples(input: { samples: unknown } | { relations: unknown }): ExperimentPlan
export function expandSamples<T>(input: T): T | ExperimentPlan
export function expandSamples(input: unknown): unknown {
  check(
    !record(input) || !Object.hasOwn(input, 'independentSamples'),
    'Use samples.sideEffectFree para declarar cálculos independentes',
  )
  if (record(input) && Object.hasOwn(input, 'relations')) return expandRelations(input)
  if (!record(input) || !Object.hasOwn(input, 'samples')) return input
  return compileSamples(input)
}

function compileSamples(input: Record<string, unknown>) {
  const { samples, ...plan } = input
  check(
    !Object.hasOwn(plan, 'steps') && !Object.hasOwn(plan, 'replay'),
    'Separe samples de steps e replay',
  )

  const { url, path, cases } = sampleTable(samples)
  const bindings = sampleBindings(plan, cases)
  const { riskChecks, byOperation } = bindings
  const unique = new Set<string>()
  const actions: ExperimentStep[] = []
  const checks: ExperimentStep[] = []
  for (const [index, row] of cases.entries()) {
    check(
      keys(row, ['body', 'expected', 'operation', 'risk', 'path']) &&
        Object.hasOwn(row, 'body') &&
        Object.hasOwn(row, 'expected'),
      'Cada caso exige body e expected',
    )
    const target = row.path === undefined ? path : row.path
    check(isResponsePath(target, true), 'Caminho de resposta inválido no caso ' + (index + 1))
    check(literalExpectation(row.expected), 'Informe uma expectativa literal')

    bindSample(row, bindings, { step: index + 1, assertion: cases.length + index + 1 }, plan.risks)
    const signature = JSON.stringify(row.body)
    check(signature !== undefined && !unique.has(signature), 'Amostra repetida ou ausente')
    unique.add(signature)
    const ref = 'sample' + (index + 1)
    actions.push({ action: 'api', method: 'POST', url, body: row.body, saveAs: ref })
    checks.push({
      action: 'assert',
      actual: { ref, path: target },
      operator: 'equals',
      expected: row.expected,
    })
  }
  return {
    ...plan,
    independentSamples: true,
    ...(riskChecks ? { riskChecks } : {}),
    ...(byOperation
      ? { operations: Array.from(byOperation, ([name, steps]) => ({ name, steps })) }
      : {}),
    steps: [...actions, ...checks],
  }
}

const relationOperators = new Set([
  'equals',
  'notEquals',
  'sameMultiset',
  'greaterThan',
  'lessThan',
])

function literalExpectation(value: unknown) {
  if (record(value) && Object.hasOwn(value, 'ref')) return false
  try {
    return isDeepStrictEqual(value, JSON.parse(JSON.stringify(value)))
  } catch {
    return false
  }
}

function transformedExpectation(
  transform: unknown,
  controlExpected: unknown,
  control: { ref: string; path: PropertyPath },
) {
  check(
    keys(transform, ['scale', 'offset']) && Object.keys(transform).length > 0,
    'Informe scale, offset ou ambos em transform',
  )
  const { scale = 1, offset = 0 } = transform
  check(
    typeof controlExpected === 'number' &&
      typeof scale === 'number' &&
      typeof offset === 'number' &&
      [controlExpected, scale, offset].every(Number.isFinite) &&
      literalExpectation(controlExpected),
    'Transform exige controle, scale e offset numéricos e finitos, com controle preservado no replay',
  )
  const expected = controlExpected * scale + offset
  check(Number.isFinite(expected), 'Resultado de transform deve ser finito')
  // The control must first match its exact literal. Compiling from that literal
  // preserves the relation and gives replay the same numeric expectation.
  return {
    expected: expected === 0 ? 0 : expected,
    transform: { control, scale, offset },
  }
}

function variantAssertion(
  row: unknown,
  actual: { ref: string; path: PropertyPath },
  control: { ref: string; path: PropertyPath },
  controlExpected: unknown,
): ExperimentStep & { body?: unknown } {
  check(
    keys(row, ['body', 'operator', 'expected', 'transform']) &&
      Object.hasOwn(row, 'body') &&
      ['operator', 'expected', 'transform'].filter((key) => Object.hasOwn(row, key)).length === 1,
    'Cada variante exige body e exatamente um de operator, expected ou transform',
  )
  const assertion = { action: 'assert', actual, operator: 'equals' }
  if (Object.hasOwn(row, 'operator')) {
    check(
      typeof row.operator === 'string' && relationOperators.has(row.operator),
      'Comparação com o controle inválida',
    )
    return { ...assertion, operator: row.operator, expected: control }
  }
  if (Object.hasOwn(row, 'expected')) {
    check(literalExpectation(row.expected), 'Informe uma expectativa literal para a variante')
    return { ...assertion, expected: row.expected }
  }

  return { ...assertion, ...transformedExpectation(row.transform, controlExpected, control) }
}

function relationTable(relations: unknown) {
  check(
    keys(relations, ['url', 'path', 'sideEffectFree', 'control', 'variants']) &&
      relations.sideEffectFree === true,
    'Relations exige um cálculo independente sem efeitos colaterais',
  )
  const { url, path, control, variants } = relations
  check(isLocalPath(url), 'Use um caminho local em relations')
  check(
    isResponsePath(path, false),
    'Informe o caminho da propriedade observada no corpo da resposta',
  )
  check(
    keys(control, ['body', 'expected']) &&
      Object.hasOwn(control, 'body') &&
      Object.hasOwn(control, 'expected') &&
      !(record(control.expected) && Object.hasOwn(control.expected, 'ref')),
    'Informe body e uma expectativa literal para o controle',
  )
  check(
    Array.isArray(variants) && variants.length >= 1 && variants.length <= 12,
    'Informe 1 a 12 variantes',
  )

  return { url, path, control, variants }
}

function expandRelations({ relations, ...plan }: Record<string, unknown>): ExperimentPlan {
  check(
    !['steps', 'samples', 'replay'].some((k) => Object.hasOwn(plan, k)),
    'Separe relations de outros planos',
  )

  const { url, path, control, variants } = relationTable(relations)
  const bodies = [control.body]
  const steps: ExperimentStep[] = []
  const value = (ref: string) => ({ ref, path })
  function request(body: unknown, ref: string) {
    steps.push(
      { action: 'api', method: 'POST', url, body, saveAs: ref },
      { action: 'assert', actual: { ref, path: ['status'] }, operator: 'equals', expected: 200 },
    )
  }
  request(control.body, 'variant1')
  steps.push({
    action: 'assert',
    actual: value('variant1'),
    operator: 'equals',
    expected: control.expected,
  })
  for (const [i, row] of variants.entries()) {
    const ref = 'variant' + (i + 2)
    const assertion = variantAssertion(row, value(ref), value('variant1'), control.expected)
    check(
      record(row) && !bodies.some((b) => isDeepStrictEqual(b, row.body)),
      'Corpo da variante repetido',
    )
    bodies.push(row.body)
    request(row.body, ref)
    steps.push(assertion)
  }
  return { ...plan, steps }
}
