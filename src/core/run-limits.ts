import { savedReference } from '../contracts/saved-reference.js'
import { isRecord, requireThat } from './shared/assertions.js'

type Step = Record<string, unknown>
const targetFields = ['css', 'role', 'label', 'text', 'testId']

function validTarget(target: unknown) {
  if (typeof target === 'string') return Boolean(target.trim())
  return (
    isRecord(target) &&
    targetFields.some((key) => {
      const value = target[key]
      return typeof value === 'string' && value.trim()
    })
  )
}

function checkReference(operand: unknown, saved: Map<string, Step>, at: string) {
  if (!savedReference(operand)) return
  const source = typeof operand.ref === 'string' && saved.get(operand.ref)
  requireThat(source, 'Unknown observation reference. Confira o saveAs anterior' + at)
  requireThat(
    operand.path === undefined || Array.isArray(operand.path),
    'path deve ser uma lista' + at,
  )
  if (source.action === 'text' && !source.all) {
    requireThat(
      !operand.path?.length &&
        !Object.hasOwn(operand, 'column') &&
        !Object.hasOwn(operand, 'aggregate'),
      'text já devolve uma string. Use somente ref, sem path, column ou aggregate' + at,
    )
  }
}

function checkAction(step: Step, saved: Map<string, Step>, at: string) {
  if (step.action === 'assert') {
    checkReference(step.actual, saved, at)
    checkReference(step.expected, saved, at)
  }
  if (step.action === 'press')
    requireThat(
      validTarget(step.target),
      'press exige target do elemento que receberá a tecla' + at,
    )
  if (step.action === 'wait' && step.target === undefined && !Object.hasOwn(step, 'changedFrom')) {
    const { ms } = step
    requireThat(
      typeof ms === 'number' && Number.isInteger(ms) && ms >= 0 && ms <= 4000,
      'Use wait.ms entre 0 e 4000' + at,
    )
  }
}

/** Only API calls and assertions qualify for the extended per-run step limit. */
export function checkStepCount(steps: readonly unknown[]) {
  requireThat(Array.isArray(steps), 'Informe steps')
  if (steps.length <= 100) return
  const apiOnly = steps.every(
    (step: unknown) => isRecord(step) && (step.action === 'api' || step.action === 'assert'),
  )
  const limit = apiOnly ? 1500 : 100
  requireThat(
    steps.length <= limit,
    'Limite por ensaio de ' + limit + ' passos. Recebidos ' + steps.length + '.',
  )
}

/** Reject invalid references before reserving an attempt. The runner still validates live data. */
export function checkRunLimits(steps: readonly unknown[]) {
  checkStepCount(steps)
  const saved = new Map<string, Step>()
  for (const [index, step] of steps.entries()) {
    const at = ' no passo ' + (index + 1)
    requireThat(isRecord(step), 'Passo inválido' + at)
    checkAction(step, saved, at)
    if (step.saveAs === undefined) continue
    requireThat(typeof step.saveAs === 'string' && step.saveAs.trim(), 'saveAs inválido' + at)
    requireThat(!saved.has(step.saveAs), 'saveAs repetido' + at)
    saved.set(step.saveAs, step)
  }
}
