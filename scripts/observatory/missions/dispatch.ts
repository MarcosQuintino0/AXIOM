/**
 * Local executor gate for one mission attempt. The executor accepts only two closed inputs,
 * `{ op: 'read' }` and `{ op: 'run', action: 1..6 }`; there is no terminal or free command.
 * Each attempt may run at most two distinct actions and then one final read that confirms an
 * effect already observed. Every refusal happens before the executor callback and returns the
 * same, unchanged state. States are frozen, JSON-safe and restorable per attempt.
 */
import { isRecord } from '../../../src/contracts/record.js'

type Action = 1 | 2 | 3 | 4 | 5 | 6

/** The only inputs the executor ever receives, rebuilt from validated data. */
type Input = Readonly<{ op: 'read' } | { op: 'run'; action: Action }>

/** `pending` is reserved before the confirming read; an interrupted one restores as `failed`. */
type Confirmation = 'open' | 'pending' | 'confirmed' | 'failed'

interface DispatchState {
  readonly attempt: string
  readonly expiresAt: number
  /** Actions handed to the executor, in order, recorded before the call. */
  readonly actions: readonly Action[]
  /** Actions whose executor call returned without error. */
  readonly observed: readonly Action[]
  readonly confirmation: Confirmation
}

type Refusal =
  | 'invalid-input'
  | 'composite-input'
  | 'expired'
  | 'closed'
  | 'repeated-action'
  | 'action-limit'
  | 'nothing-observed'
  | 'persist-failed'

type Outcome =
  | { status: 'refused'; reason: Refusal; state: DispatchState }
  | { status: 'done'; result: unknown; state: DispatchState }
  | { status: 'failed'; error: string; state: DispatchState }

interface Runner {
  /** Current instant in milliseconds; a non-finite value counts as expired. */
  now: number
  execute: (input: Input) => Promise<unknown>
  /** Receives the reserved state before the executor runs; a throw refuses the call. */
  persist?: (state: DispatchState) => void
}

const maxActions = 2
const attemptPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/
const stateKeys = ['actions', 'attempt', 'confirmation', 'expiresAt', 'observed'].join()
const confirmations: readonly string[] = ['open', 'pending', 'confirmed', 'failed']

function isAction(value: unknown): value is Action {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 6
}

function isActionList(value: unknown): value is Action[] {
  return Array.isArray(value) && value.every(isAction) && new Set(value).size === value.length
}

function isConfirmation(value: unknown): value is Confirmation {
  return typeof value === 'string' && confirmations.includes(value)
}

function isAttempt(value: unknown): value is string {
  return typeof value === 'string' && attemptPattern.test(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function freeze(state: DispatchState): DispatchState {
  return Object.freeze({
    ...state,
    actions: Object.freeze([...state.actions]),
    observed: Object.freeze([...state.observed]),
  })
}

/** Open a new attempt. Throws on a non-opaque attempt id or a non-finite expiry. */
export function startDispatch(attempt: string, expiresAt: number): DispatchState {
  if (!isAttempt(attempt) || !Number.isFinite(expiresAt))
    throw new Error('Dispatch needs an opaque attempt and a finite expiry')
  return freeze({ attempt, expiresAt, actions: [], observed: [], confirmation: 'open' })
}

function consistent(actions: Action[], observed: Action[], confirmation: Confirmation): boolean {
  if (actions.length > maxActions) return false
  if (!observed.every((action) => actions.includes(action))) return false
  return confirmation !== 'confirmed' || observed.length > 0
}

/**
 * Restore a trusted, serially persisted state of the same attempt. Returns `null` for another attempt, an unknown
 * or missing field, or an impossible combination. An interrupted confirmation becomes `failed`.
 */
export function restoreDispatch(raw: unknown, attempt: string): DispatchState | null {
  if (!isRecord(raw) || Object.keys(raw).sort().join() !== stateKeys) return null
  const { actions, observed, confirmation, expiresAt } = raw
  if (!isAttempt(attempt) || raw['attempt'] !== attempt) return null
  if (!isFiniteNumber(expiresAt)) return null
  if (!isActionList(actions) || !isActionList(observed) || !isConfirmation(confirmation))
    return null
  if (!consistent(actions, observed, confirmation)) return null
  const settled = confirmation === 'pending' ? 'failed' : confirmation
  return freeze({ attempt, expiresAt, actions, observed, confirmation: settled })
}

/** Own data properties of a plain object; accessors, symbols and prototypes are not closed. */
function dataFields(raw: object): Map<string, unknown> | null {
  const prototype: unknown = Object.getPrototypeOf(raw)
  if (prototype !== Object.prototype && prototype !== null) return null
  const fields = new Map<string, unknown>()
  for (const key of Reflect.ownKeys(raw)) {
    const descriptor = Object.getOwnPropertyDescriptor(raw, key)
    if (typeof key !== 'string' || !descriptor || !('value' in descriptor)) return null
    fields.set(key, descriptor.value)
  }
  return fields
}

function readInput(raw: unknown): Input | Refusal {
  if (Array.isArray(raw)) return 'composite-input'
  if (!isRecord(raw)) return 'invalid-input'
  const fields = dataFields(raw)
  if (!fields) return 'invalid-input'
  if ([...fields.values()].some((value) => typeof value === 'object' && value !== null))
    return 'composite-input'
  const op = fields.get('op')
  if (op === 'read' && fields.size === 1) return Object.freeze({ op: 'read' })
  const action = fields.get('action')
  if (op === 'run' && fields.size === 2 && isAction(action))
    return Object.freeze({ op: 'run', action })
  return 'invalid-input'
}

/** Proxies and other exotic objects may throw while inspected; that is an invalid input. */
function parseInput(raw: unknown): Input | Refusal {
  try {
    return readInput(raw)
  } catch {
    return 'invalid-input'
  }
}

function gate(state: DispatchState, input: Input, now: number): Refusal | null {
  if (!(now < state.expiresAt)) return 'expired'
  if (state.confirmation !== 'open') return 'closed'
  if (input.op === 'read') return state.observed.length > 0 ? null : 'nothing-observed'
  if (state.actions.includes(input.action)) return 'repeated-action'
  return state.actions.length < maxActions ? null : 'action-limit'
}

function reserve(state: DispatchState, input: Input): DispatchState {
  return input.op === 'run'
    ? freeze({ ...state, actions: [...state.actions, input.action] })
    : freeze({ ...state, confirmation: 'pending' })
}

function observe(state: DispatchState, input: Input): DispatchState {
  return input.op === 'run'
    ? freeze({ ...state, observed: [...state.observed, input.action] })
    : freeze({ ...state, confirmation: 'confirmed' })
}

async function settle(reserved: DispatchState, input: Input, runner: Runner): Promise<Outcome> {
  try {
    const result = await runner.execute(input)
    return { status: 'done', result, state: observe(reserved, input) }
  } catch (error) {
    const state = input.op === 'read' ? freeze({ ...reserved, confirmation: 'failed' }) : reserved
    const message = error instanceof Error ? error.message : String(error)
    return { status: 'failed', error: message, state }
  }
}

/**
 * Validate `raw` and the attempt rules, then call the executor once with a rebuilt input.
 * A failed action stays spent but unobserved; a failed confirmation closes the attempt.
 * Callers must keep and persist the returned state; the given state is never modified.
 */
export async function dispatch(
  state: DispatchState,
  raw: unknown,
  runner: Runner,
): Promise<Outcome> {
  const input = parseInput(raw)
  if (typeof input === 'string') return { status: 'refused', reason: input, state }
  const reason = gate(state, input, runner.now)
  if (reason) return { status: 'refused', reason, state }
  const reserved = reserve(state, input)
  try {
    runner.persist?.(reserved)
  } catch {
    return { status: 'refused', reason: 'persist-failed', state }
  }
  return settle(reserved, input, runner)
}
