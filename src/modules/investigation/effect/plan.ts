import { requireThat } from '../../../core/shared/assertions.js'
import { isIdentifier } from '../../lifecycle/effect-input.js'

/** Exact JSON scalar accepted as an observed or expected state. */
export type StateValue = string | number | boolean | null

/** `open` explores without a ticket; `guided` reproduces a reported claim. */
export type InvestigationMode = 'open' | 'guided'

/** One subject read from an authorized source and the exact value expected there. */
export interface StateCheck {
  subject: string
  expected: StateValue
}

/** A candidate explanation and the observation that would refute it. */
interface Hypothesis {
  id: string
  statement: string
  refutedBy: string
}

/** Optional cause probe. A cause is confirmed only when it holds and the alternative fails. */
interface CauseProbe {
  statement: string
  check: StateCheck
  alternative: StateCheck
}

/** Untrusted request accepted by {@link planInvestigation}. */
export interface InvestigationInput {
  mode: InvestigationMode
  rule: string
  steps: string[]
  impact: string
  target: StateCheck
  control: StateCheck
  deadlineMs: number
  pollMs: number
  alternative: string
  claim?: string
  cause?: CauseProbe
}

/** Validated plan: hypotheses, healthy control, readback window and refutation criteria. */
export interface InvestigationPlan extends Omit<InvestigationInput, 'claim'> {
  hypotheses: Hypothesis[]
  refutation: string[]
}

const MAX_WAIT_MS = 120_000

/** Return true for a JSON scalar; numbers must be finite. */
export function isStateValue(value: unknown): value is StateValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true
  return typeof value === 'number' && Number.isFinite(value)
}

/** Compare value and type exactly, so `'10'` never matches `10` and `0` never matches `false`. */
export function sameState(left: StateValue, right: StateValue): boolean {
  return typeof left === typeof right && Object.is(left, right)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function checkState(value: StateCheck, field: string): void {
  requireThat(isRecord(value), `Missing ${field}`)
  requireThat(isIdentifier(value.subject), `Invalid ${field}.subject`)
  requireThat(isStateValue(value.expected), `Invalid ${field}.expected`)
}

function checkText(value: unknown, field: string): asserts value is string {
  requireThat(typeof value === 'string' && value.trim().length > 0, `Missing ${field}`)
}

function checkWindow({ deadlineMs, pollMs }: InvestigationInput): void {
  requireThat(Number.isInteger(deadlineMs) && deadlineMs >= 0, 'Invalid deadlineMs')
  requireThat(deadlineMs <= MAX_WAIT_MS, 'Invalid deadlineMs')
  requireThat(Number.isInteger(pollMs) && pollMs > 0, 'Invalid pollMs')
}

/**
 * The probe and the alternative must read their own subjects: reading the target or the control
 * would reuse the effect as its cause, and a shared subject would let one reading both confirm
 * and exclude.
 */
function checkCause({ cause, target, control }: InvestigationInput): void {
  if (cause === undefined) return
  requireThat(isRecord(cause), 'Invalid cause')
  checkText(cause.statement, 'cause.statement')
  checkState(cause.check, 'cause.check')
  checkState(cause.alternative, 'cause.alternative')
  const effect = [target.subject, control.subject]
  requireThat(
    !effect.includes(cause.check.subject),
    'Cause must be observed apart from the effect and the control',
  )
  requireThat(
    !effect.includes(cause.alternative.subject),
    'Invalid cause.alternative: it must be observed apart from the effect and the control',
  )
  requireThat(
    cause.alternative.subject !== cause.check.subject,
    'Invalid cause.alternative: it must differ from cause.check',
  )
}

function openHypotheses({ target }: InvestigationInput): Hypothesis[] {
  const subject = target.subject
  return [
    {
      id: 'wrong-state',
      statement: `The operation reports success but ${subject} keeps a wrong value`,
      refutedBy: `${subject} reads back the expected value and type within the deadline`,
    },
    {
      id: 'late-update',
      statement: `${subject} converges only after the deadline`,
      refutedBy: `${subject} matches before the deadline and stays on reread`,
    },
    {
      id: 'missing-source',
      statement: `No authorized source confirms ${subject}`,
      refutedBy: `The source answers for ${subject} and for the healthy control`,
    },
  ]
}

function guidedHypotheses(input: InvestigationInput): Hypothesis[] {
  checkText(input.claim, 'claim')
  return [
    {
      id: 'claim',
      statement: input.claim,
      refutedBy: `${input.target.subject} reads back the expected value and type within the deadline`,
    },
  ]
}

/**
 * Validate a request and choose hypotheses, control, readback window and refutation criteria.
 * Open exploration uses the standard open cases; guided reproduction tests only the claim.
 *
 * @throws Error naming the rejected field when the request is incomplete or out of bounds.
 */
export function planInvestigation(input: InvestigationInput): InvestigationPlan {
  requireThat(isRecord(input), 'Invalid input')
  requireThat(input.mode === 'open' || input.mode === 'guided', 'Invalid mode')
  for (const field of ['rule', 'impact', 'alternative'] as const) checkText(input[field], field)
  requireThat(Array.isArray(input.steps) && input.steps.length > 0, 'Missing steps')
  input.steps.forEach((step, index) => checkText(step, `steps[${index}]`))
  checkState(input.target, 'target')
  checkState(input.control, 'control')
  requireThat(input.control.subject !== input.target.subject, 'Control must differ from target')
  checkWindow(input)
  checkCause(input)
  const hypotheses = input.mode === 'open' ? openHypotheses(input) : guidedHypotheses(input)
  const { mode, rule, impact, alternative, target, control, deadlineMs, pollMs, cause } = input
  return {
    mode,
    rule,
    impact,
    alternative,
    target: { ...target },
    control: { ...control },
    deadlineMs,
    pollMs,
    ...(cause
      ? {
          cause: {
            statement: cause.statement,
            check: { ...cause.check },
            alternative: { ...cause.alternative },
          },
        }
      : {}),
    steps: [...input.steps],
    hypotheses,
    refutation: [
      ...hypotheses.map(({ refutedBy }) => refutedBy),
      `The healthy control ${input.control.subject} changes during the window`,
      `Alternative explanation holds: ${input.alternative}`,
    ],
  }
}
