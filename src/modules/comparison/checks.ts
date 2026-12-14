import { isDeepStrictEqual as equal } from 'node:util'

import { requireThat as check } from '../../core/shared/assertions.js'
import type { ScreenshotRegion } from '../../tools/visual-diff.js'
import {
  checkShape,
  checkText,
  type ComparisonPrecondition,
  type ComparisonStep,
  validatePath,
} from '../compare-scope.js'
import type {
  ComparisonCheck,
  ComparisonMode,
  ComparisonPoint,
  ComparisonRule,
  TimingOptions,
  VisualOptions,
} from './assessment.js'
import { unordered } from './observed.js'

export const layers: ReadonlyMap<string, string> = new Map([
  ['text', 'ui'],
  ['select', 'ui'],
  ['cells', 'ui'],
  ['controls', 'ui'],
  ['geometry', 'responsiveness'],
  ['assert', 'assertion'],
  ['api', 'api'],
  ['download', 'download'],
  ['database', 'database'],
  ['networkWait', 'network'],
  ['snapshot', 'accessibility'],
  ['inspect', 'accessibility'],
])

const idPattern = /^[a-z0-9][a-z0-9-]{0,39}$/i
const finalLayers = {
  screenshot: 'visual',
  accessibility: 'accessibility',
  layout: 'responsiveness',
  duration: 'timing',
}

function isFinalPoint(value: unknown): value is keyof typeof finalLayers {
  return typeof value === 'string' && Object.hasOwn(finalLayers, value)
}

function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isCsv(step: ComparisonStep) {
  return (
    (step.action === 'download' && step.format !== 'text') ||
    (step.action === 'api' && step.format === 'csv')
  )
}

function defaults(steps: readonly ComparisonStep[]): ComparisonCheck[] {
  return [
    ...steps.flatMap((step, i) => {
      const { action } = step
      const layer = layers.get(action)
      if (!layer) return []
      return [{ id: `${action}-${i + 1}`, at: i + 1, layer: isCsv(step) ? 'csv' : layer }]
    }),
    { id: 'accessibility', at: 'accessibility', layer: 'accessibility' },
    { id: 'horizontal-overflow', at: 'layout', layer: 'responsiveness', path: ['overflow', 'x'] },
    { id: 'screenshot', at: 'screenshot', layer: 'visual', visual: visualOptions() },
  ]
}

function visualRegion(region: unknown): ScreenshotRegion | undefined {
  if (region === undefined) return undefined
  checkShape(region, ['x', 'y', 'width', 'height'], 'visual.region')
  const { x, y, width, height } = region
  const validCoordinate = (value: unknown): value is number =>
    isInteger(value) && value >= 0 && value <= 4096
  check(
    validCoordinate(x) &&
      validCoordinate(y) &&
      validCoordinate(width) &&
      validCoordinate(height) &&
      width > 0 &&
      height > 0,
    'Região visual inválida',
  )

  return { x, y, width, height }
}

function isRatio(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0 && value < 1
}

function visualOptions(input: unknown = {}): VisualOptions {
  checkShape(input, ['channelTolerance', 'maxChangedRatio', 'maxNoiseRatio', 'region'], 'visual')
  const { channelTolerance = 12, maxChangedRatio = 0, maxNoiseRatio = 0, region } = input
  check(
    isInteger(channelTolerance) &&
      channelTolerance >= 0 &&
      channelTolerance < 255 &&
      isRatio(maxChangedRatio) &&
      isRatio(maxNoiseRatio) &&
      maxNoiseRatio <= maxChangedRatio,
    'Tolerâncias visuais inválidas',
  )
  return { channelTolerance, maxChangedRatio, maxNoiseRatio, region: visualRegion(region) }
}

function timingOptions(input: unknown): TimingOptions {
  checkShape(input, ['maxIncreaseMs', 'maxIncreaseRatio'], 'timing')
  const { maxIncreaseMs, maxIncreaseRatio } = input
  check(
    isFiniteNumber(maxIncreaseMs) &&
      maxIncreaseMs >= 0 &&
      maxIncreaseMs <= 45000 &&
      isFiniteNumber(maxIncreaseRatio) &&
      maxIncreaseRatio >= 0 &&
      maxIncreaseRatio <= 10,
    'Informe limites válidos de aumento em ms e fração para timing',
  )
  return { maxIncreaseMs, maxIncreaseRatio }
}

function normalizedRule(input: unknown, mode: ComparisonMode): ComparisonRule {
  checkShape(input, ['source', 'expectation', 'baseline', 'candidate'], 'rule')
  const source = checkText(input.source, 'rule.source')
  const { expectation } = input
  check(
    expectation === 'preserve' || expectation === 'change',
    'rule.expectation deve ser preserve ou change',
  )
  if (input.expectation === 'preserve')
    check(!Object.hasOwn(input, 'candidate'), 'Uma regra de preservação usa o valor de referência')
  const rule: ComparisonRule = { ...input, source, expectation }
  if (mode === 'unordered') {
    for (const side of ['baseline', 'candidate'] as const)
      if (Object.hasOwn(rule, side)) rule[side] = unordered(rule[side])
  }
  if (input.expectation === 'change') {
    check(
      Object.hasOwn(rule, 'baseline') &&
        Object.hasOwn(rule, 'candidate') &&
        !equal(rule.baseline, rule.candidate),
      'Informe valores de referência e candidata distintos para uma mudança prevista',
    )
  }
  return rule
}

function resolvePoint(
  at: unknown,
  steps: readonly ComparisonStep[],
  timing: TimingOptions | undefined,
): { at: ComparisonPoint; layer: string } {
  const message = 'Verificação aponta para um passo ou observação inexistente'
  if (isFinalPoint(at)) return { at, layer: timing ? 'timing' : finalLayers[at] }
  check(isInteger(at), message)
  const step = steps[at - 1]
  check(step, message)
  const layer = timing ? 'timing' : layers.get(step.action)
  check(layer, message)
  return { at, layer: !timing && isCsv(step) ? 'csv' : layer }
}

function checkVisualRule(
  visual: unknown,
  { at, path, rule, timing }: ComparisonCheck,
  mode: ComparisonMode,
) {
  if (at === 'screenshot') {
    check(!path && mode === 'exact' && !timing, 'Use visual para delimitar uma captura')
    if (rule?.expectation === 'change')
      check(
        [rule.baseline, rule.candidate].every(
          (v) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v),
        ),
        'Mudança visual prevista exige SHA-256 das duas capturas aprovadas',
      )
    else
      check(
        !rule || !Object.hasOwn(rule, 'baseline'),
        'A regra visual de preservação usa as tolerâncias em visual',
      )
  } else check(visual === undefined, 'visual exige at=screenshot')
}

function checkTimingRule(checkInput: ComparisonCheck, repeats: number, mode: ComparisonMode) {
  const { at, path, timing, rule } = checkInput
  if (timing || at === 'duration') {
    check(
      !path &&
        mode === 'exact' &&
        (!timing ||
          (repeats >= 3 &&
            rule?.expectation === 'preserve' &&
            !Object.hasOwn(rule, 'baseline') &&
            (at === 'duration' || Number.isInteger(at)))),
      'Um limite de tempo exige três amostras e uma regra de preservação',
    )
    check(timing || !rule, 'Use timing para declarar um limite de tempo')
  }
}

/** Validates comparison checks against the replay and its repetition count. */
export function validateChecks(
  input: unknown,
  steps: readonly ComparisonStep[],
  repeats: number,
): ComparisonCheck[] {
  if (input === undefined) return defaults(steps)
  check(
    Array.isArray(input) && input.length >= 1 && input.length <= 100,
    'Informe de 1 a 100 verificações',
  )
  const ids = new Set<string>()
  return input.map((item: unknown) => {
    checkShape(item, ['id', 'at', 'path', 'mode', 'rule', 'visual', 'timing'], 'check')
    const { id, path, mode = 'exact' } = item
    check(
      typeof id === 'string' && idPattern.test(id) && !ids.has(id),
      'ID de verificação inválido ou duplicado',
    )
    ids.add(id)

    const timing = item.timing !== undefined ? timingOptions(item.timing) : undefined
    const { at, layer } = resolvePoint(item.at, steps, timing)
    check(mode === 'exact' || mode === 'unordered', 'Modo de comparação inválido')
    if (path !== undefined) validatePath(path)
    const rule = item.rule === undefined ? undefined : normalizedRule(item.rule, mode)
    const current = { id, at, layer, path, rule, timing }
    checkVisualRule(item.visual, current, mode)
    checkTimingRule(current, repeats, mode)
    return {
      ...item,
      id,
      at,
      layer,
      rule,
      timing,
      visual: at === 'screenshot' ? visualOptions(item.visual) : undefined,
    }
  })
}

/** Validates the observation and expected value for each fixture precondition. */
export function validatePreconditions(
  items: unknown,
  steps: readonly ComparisonStep[],
): ComparisonPrecondition[] {
  check(Array.isArray(items) && items.length <= 12, 'Use até 12 precondições da massa')
  return items.map((item: unknown) => {
    checkShape(item, ['step', 'path', 'equals'], 'fixture.preconditions')
    const { step, path, equals } = item
    const planned = isInteger(step) ? steps[step - 1] : undefined
    check(
      isInteger(step) && planned && layers.has(planned.action) && Object.hasOwn(item, 'equals'),
      'A precondição deve indicar um passo observável e seu valor',
    )
    if (path !== undefined) validatePath(path)
    if (path === undefined) return { ...item, step, equals }
    return { ...item, step, path, equals }
  })
}
