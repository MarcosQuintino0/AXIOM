import { setTimeout as delay } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'

import { locatorFor, locatorValue } from './browser-dom.js'
import type { AssertionDetails, ExperimentStep, StepContext } from './browser-types.js'
import { assertionComparator, liveReference, savedValue } from './browser-values.js'

type Comparator = NonNullable<ReturnType<typeof assertionComparator>>
type ReadActual = (timeout: number) => Promise<unknown>

/** A stable observation disagreed with the expected outcome. */
export class AssertionFailure extends Error {
  readonly details: AssertionDetails

  constructor(operator: string, actual: unknown, expected: unknown) {
    super(`Assertion ${operator} did not match`)
    this.details = { operator, actual, expected }
  }
}

function isAssertionWindow(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 200 && value <= 3500
}

interface Expectation {
  operator: string
  expected: unknown
  compare: Comparator
}

async function assertEventually(
  read: ReadActual,
  { operator, expected, compare }: Expectation,
  window: number,
) {
  const end = performance.now() + window
  let since = 0
  let previous: unknown
  let samples = 0
  while (true) {
    // Reserve an extra round trip for the sample at the end of the window.
    const actual = await read(Math.max(1, end + 50 - performance.now()))
    const now = performance.now()
    if (!samples || !isDeepStrictEqual(actual, previous)) since = now
    previous = actual
    samples++
    const stable = now - since >= 100
    // A list may still be loading while the excluded item is absent.
    if (compare(actual, expected) && stable && (operator !== 'notContains' || now >= end))
      return { operator, actual, expected, samples }
    if (now >= end) {
      if (!stable) throw new Error('Unstable observation at the end of the assertion window')
      throw new AssertionFailure(operator, actual, expected)
    }
    await delay(Math.min(45, Math.ceil(end - now)))
  }
}

/** Checks a saved or live observation. A timed assertion repeats only its DOM read. */
export async function runAssertion(step: ExperimentStep, { page, saved, timeout }: StepContext) {
  const operator = step.operator
  const compare = assertionComparator(operator)
  if (typeof operator !== 'string' || !compare)
    throw new Error(`Unknown assertion operator: ${step.operator}`)
  if (!Object.hasOwn(step, 'actual') || !Object.hasOwn(step, 'expected'))
    throw new Error('assert requires actual and expected')
  const operand = step.actual
  const live = liveReference(operand)
  const expected = savedValue(step.expected, saved)
  if (Object.hasOwn(step, 'eventuallyMs')) {
    const window = step.eventuallyMs
    if (!live || !isAssertionWindow(window)) {
      throw new Error('eventuallyMs requires a live target and 200 to 3500 ms')
    }
    if (timeout <= window + 50) throw new Error('Insufficient budget for observation window')
    const field = locatorFor(page, operand.target)
    const read = (remaining: number) => locatorValue(field, operand.property ?? 'text', remaining)
    return assertEventually(read, { operator, expected, compare }, window)
  }
  const actual = live
    ? await locatorValue(locatorFor(page, operand.target), operand.property ?? 'text', timeout)
    : savedValue(operand, saved)
  if (!compare(actual, expected)) throw new AssertionFailure(operator, actual, expected)
  return { operator, actual, expected }
}
