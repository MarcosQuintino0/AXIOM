import { amount, budget, choice, decision, fields, list } from './read.js'
import type { Budget, Opportunity, TimedPair } from './types.js'

/** Read twenty external rubric judgments, grouped in the five standard dimensions. */
export function readRubric(input: unknown, path: string) {
  const dimensions = list(input, path)
  if (dimensions.length !== 5) throw new Error(path + ' must have five rubric dimensions')
  return dimensions.map((dimension, index) => {
    const items = list(dimension, path + '[' + index + ']')
    if (items.length !== 4) throw new Error(path + ' must have four items per rubric dimension')
    return items.filter((item) => decision(item, path + ' rubric item')).length
  })
}

/** Decide whether an unchanged test passes control and detects the predicted contrast effect. */
export function detectContrast(input: unknown, path: string) {
  const value = fields(input, path, ['sameSpec', 'control', 'contrast'])
  const same = decision(value.sameSpec, path + '.sameSpec')
  const control = choice(value.control, path + '.control', [
    'passed',
    'failed',
    'technical',
    'missing',
  ])
  const contrast = choice(value.contrast, path + '.contrast', [
    'expected-effect',
    'wrong-effect',
    'passed',
    'technical',
    'missing',
  ])
  return same && control === 'passed' && contrast === 'expected-effect'
}

/** Recognize verdict oscillation while preserving incomplete no-retry series. */
export function checkStability(input: unknown, path: string) {
  const attempts = list(input, path).map((attempt, index) =>
    choice(attempt, path + '[' + index + ']', ['passed', 'failed', 'technical', 'missing']),
  )
  if (attempts.length > 10) throw new Error(path + ' must have at most ten attempts')
  const changed = attempts.includes('passed') && attempts.includes('failed')
  const complete =
    attempts.length === 10 && attempts.every((item) => item === 'passed' || item === 'failed')
  return { changed, complete }
}

function exceeded(used: Budget, limits: Budget) {
  const overCost = used.cost !== null && limits.cost !== null && used.cost > limits.cost
  return (
    used.minutes > limits.minutes ||
    used.tokens > limits.tokens ||
    used.rounds > limits.rounds ||
    used.attempts > limits.attempts ||
    overCost
  )
}

/** Enforce predeclared budgets and distinguish a valid decision from a cutoff. */
export function checkBudget(input: unknown, opportunity: Opportunity, path: string) {
  const value = fields(input, path, ['consumption', 'validDecision', 'cutoff'])
  const used = budget(value.consumption, path + '.consumption')
  const valid = decision(value.validDecision, path + '.validDecision')
  const cutoff = decision(value.cutoff, path + '.cutoff')
  const limits = opportunity.limits
  if (!limits) throw new Error(path + ' requires predeclared limits')
  if (limits.cost !== null && used.cost === null)
    throw new Error(path + ' requires cost under a monetary budget')
  const over = exceeded(used, limits)
  return { compliant: valid && !cutoff && !over, over }
}

/** Read comparable human time on both sides of a pair using its previously fixed deadline. */
export function readTime(input: unknown, limit: number | null, path: string): TimedPair {
  const value = fields(input, path, [
    'currentMinutes',
    'newMinutes',
    'currentCompleted',
    'newCompleted',
  ])
  const currentMinutes = amount(value.currentMinutes, path + '.currentMinutes')
  const newMinutes = amount(value.newMinutes, path + '.newMinutes')
  if (!limit || currentMinutes === 0 || currentMinutes > limit || newMinutes > limit) {
    throw new Error(
      path + ' must report positive baseline time and both times within the predeclared limit',
    )
  }
  return {
    currentMinutes,
    newMinutes,
    currentCompleted: decision(value.currentCompleted, path + '.currentCompleted'),
    newCompleted: decision(value.newCompleted, path + '.newCompleted'),
  }
}

/** Count gains against the deadline for incomplete tasks without rewarding failed replacements. */
export function minutesGain(pair: TimedPair, limit: number) {
  const current = pair.currentCompleted ? pair.currentMinutes : limit
  const next = pair.newCompleted ? pair.newMinutes : limit
  const gain = 100 * ((current - next) / current)
  return pair.newCompleted ? gain : Math.min(0, gain)
}
