import { redact } from '../../context/safety.js'
import {
  type ExperimentPlan,
  type ExperimentResult,
  isRecord,
  type Observation,
} from '../../contracts/planning.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import type { RunContext } from '../../core/types.js'
import { guideDatabase } from './database.js'
import type {
  GuideChannel,
  GuideSeverity,
  GuideStep,
  Illustration,
  ReproductionGuide,
} from './types.js'

const interfaceActions = new Set([
  'click',
  'fill',
  'select',
  'check',
  'uncheck',
  'press',
  'text',
  'controls',
  'inspect',
  'geometry',
  'cells',
])

const illustrationKinds: readonly Illustration[] = ['button', 'field', 'row', 'read', 'api']
const severities: readonly GuideSeverity[] = ['alta', 'média', 'baixa', 'crítica']

function hasFields(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return isRecord(value) && Object.keys(value).every((key) => keys.includes(key))
}

function text(value: unknown, name: string, max = 800): string {
  check(
    typeof value === 'string' && value.trim() && value.length <= max,
    'Informe ' + name + ' como texto de até ' + max + ' caracteres',
  )
  return redact(value.trim())
}

function optionalText(value: unknown, name: string, max?: number): string | undefined {
  return value === undefined ? undefined : text(value, name, max)
}

function observedStep(
  step: unknown,
  kind: Illustration,
  observations: readonly Observation[],
): number | undefined {
  if (step === undefined) return undefined
  const proof = observations.find((observation) => observation.step === step)
  check(
    typeof step === 'number' &&
      Number.isSafeInteger(step) &&
      step > 0 &&
      proof &&
      (kind === 'api'
        ? proof.action === 'api'
        : kind === 'read' || interfaceActions.has(proof.action)),
    'O passo at precisa corresponder a uma observação alcançada do mesmo tipo',
  )
  return step
}

function readFields(pairs: readonly unknown[]): [string, string][] {
  return pairs.map((pair) => {
    check(Array.isArray(pair) && pair.length === 2, 'Use pares de rótulo e valor em fields')
    return [text(pair[0], 'rótulo', 80), text(pair[1], 'valor', 160)]
  })
}

function manualStep(input: unknown, observations: readonly Observation[]): GuideStep {
  check(
    hasFields(input, [
      'title',
      'instruction',
      'expected',
      'screen',
      'target',
      'kind',
      'fields',
      'at',
    ]),
    'Formato de passo inválido em guide.steps',
  )
  const value = input.kind ?? 'read'
  const kind = illustrationKinds.find((item) => item === value)
  check(kind, 'Tipo de ilustração inválido em guide.steps')
  const at = observedStep(input.at, kind, observations)
  const pairs = input.fields ?? []
  check(Array.isArray(pairs) && pairs.length <= 8, 'Use até oito campos por desenho')

  return {
    title: text(input.title, 'title', 120),
    instruction: text(input.instruction, 'instruction'),
    expected: text(input.expected, 'expected'),
    kind,
    at,
    screen: optionalText(input.screen, 'screen', 100),
    target:
      input.target === undefined && kind === 'read' ? undefined : text(input.target, 'target', 140),
    fields: readFields(pairs),
  }
}

function guideSeverity(value: unknown): GuideSeverity | undefined {
  if (value === undefined) return undefined
  const severity = severities.find((item) => item === value)
  check(severity, 'Use gravidade crítica, alta, média ou baixa')
  return severity
}

function guideChannel(observations: readonly Observation[]): GuideChannel {
  const api = observations.some((observation) => observation.action === 'api')
  const screen = observations.some((observation) => interfaceActions.has(observation.action))
  if (screen) return api ? 'Tela e API' : 'Tela'
  return api ? 'API' : 'Observação técnica'
}

/** Build manual steps from confirmed observations and authorized, already-recorded data. */
export function reproductionGuide(
  context: RunContext,
  finding: { guide?: unknown },
  plan: Pick<ExperimentPlan, 'steps'>,
  result: Pick<ExperimentResult, 'observations'>,
): ReproductionGuide {
  const guide = finding.guide === undefined ? {} : finding.guide
  check(
    hasFields(guide, ['setup', 'rule', 'severity', 'control', 'steps', 'database']),
    'Formato inválido em guide',
  )
  const observations = (result.observations ?? []).filter(
    (observation) => observation.action === plan.steps[observation.step - 1]?.action,
  )
  const { steps } = guide
  check(
    steps === undefined || (Array.isArray(steps) && steps.length >= 1 && steps.length <= 24),
    'Use de 1 a 24 passos em guide.steps',
  )
  const manualSteps: readonly unknown[] | undefined = steps
  const severity = guideSeverity(guide.severity)
  return {
    channel: guideChannel(observations),
    severity,
    rule: optionalText(guide.rule, 'rule'),
    setup: optionalText(guide.setup, 'setup'),
    control: optionalText(guide.control, 'control'),
    database: guideDatabase(context, guide.database),
    steps: manualSteps?.map((input) => manualStep(input, observations)),
  }
}
