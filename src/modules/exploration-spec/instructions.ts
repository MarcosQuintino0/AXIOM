import { isRecord as isObject } from '../../contracts/planning.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import { type Domains, isId, validateStepUrl, validateTemplate } from './parameters.js'

export interface ScenarioCheck {
  id: string
  kind: 'property' | 'metamorphic'
  operator: string
  actual: unknown
  expected: unknown
}

export interface ScenarioStep extends Record<string, unknown> {
  action: string
  removable?: true
}

const operators = new Set([
  'equals',
  'notEquals',
  'sameMultiset',
  'contains',
  'notContains',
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

interface InstructionScope {
  id: string
  domains: Domains
  origin: URL
  saved: Map<string, string>
}

function compileAction(
  step: unknown,
  { id, domains, origin, saved }: InstructionScope,
): ScenarioStep {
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

  if (['api', 'navigate', 'network'].includes(step.action))
    validateStepUrl(step.url, domains, origin)
  return {
    ...step,
    action: step.action,
    ...(step.removable === true ? { removable: true } : {}),
  }
}

function readCheck(
  assertion: unknown,
  scope: InstructionScope,
  checkIds: Set<string>,
): ScenarioCheck {
  const { id, domains, saved } = scope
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

  return {
    id: assertion.id,
    kind: assertion.kind,
    operator: assertion.operator,
    actual: assertion.actual,
    expected: assertion.expected,
  }
}

function verifyObservation(assertion: ScenarioCheck, saved: Map<string, string>) {
  const actual = observation(assertion.actual, saved, true)
  const reference = observation(assertion.expected, saved, false)
  check(actual || reference, `A verificação ${assertion.id} precisa observar o produto`)
  if (assertion.kind === 'metamorphic') {
    check(
      actual && reference && actual !== reference,
      `A relação ${assertion.id} precisa de duas observações distintas do produto`,
    )
  }
}

/** Compile actions before checks so references resolve only against recorded product observations. */
export function compileInstructions(
  raw: Record<string, unknown>,
  id: string,
  domains: Domains,
  url: string | undefined,
) {
  check(
    Array.isArray(raw.steps) && raw.steps.length && Array.isArray(raw.checks) && raw.checks.length,
    `Informe steps e checks em ${id}`,
  )
  check(raw.steps.length + raw.checks.length <= 100, `Mais de 100 passos no cenário ${id}`)

  const scope: InstructionScope = { id, domains, origin: explorationOrigin(url), saved: new Map() }
  const steps: ScenarioStep[] = []
  const rawSteps: unknown[] = raw.steps
  for (const step of rawSteps) steps.push(compileAction(step, scope))
  const checkIds = new Set<string>()
  const checks: ScenarioCheck[] = []
  const rawChecks: unknown[] = raw.checks
  for (const rawCheck of rawChecks) {
    const assertion = readCheck(rawCheck, scope, checkIds)
    verifyObservation(assertion, scope.saved)
    checkIds.add(assertion.id)
    checks.push(assertion)
  }
  return { steps, checks, checkIds }
}
