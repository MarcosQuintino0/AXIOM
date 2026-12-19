import { exactRecord } from '../../lifecycle/effect-input.js'
import {
  type InvestigationPlan,
  isStateValue,
  sameState,
  type StateCheck,
  type StateValue,
} from './plan.js'

/** Normalized answer of an authorized source for one subject. */
export type Reading =
  { status: 'present'; value: StateValue } | { status: 'absent' } | { status: 'unavailable' }

/** Injected time source. `sleep` must advance `now`; a stalled clock ends the run. */
interface EffectClock {
  now(): number
  sleep(ms: number): Promise<void>
}

/** Injected authorized reader. It may return any value; only exact readings are accepted. */
interface StateReader {
  read(subject: string): Promise<unknown>
}

/** Ports supplied by the trusted host. The library opens no connection of its own. */
export interface EffectPorts {
  clock: EffectClock
  reader: StateReader
  act(): Promise<unknown>
}

export type ObservationRole =
  'control-before' | 'target' | 'confirm' | 'control-after' | 'cause' | 'alternative'

/** One timed reading. `atMs` is relative to the start of the run. */
export interface Observation {
  atMs: number
  role: ObservationRole
  subject: string
  reading: Reading
}

export type PreparationReason =
  'control-unhealthy' | 'action-failed' | 'source-unavailable' | 'control-drift' | 'clock-stalled'

/**
 * `defect`: the target stayed present with another value or type until the deadline.
 * `absence`: the source answered that the target does not exist until the deadline.
 * `expected`: the target matched and an immediate reread confirmed it within the deadline.
 * `preparation-error`: the environment cannot support a verdict.
 */
export type EffectVerdict = 'defect' | 'absence' | 'expected' | 'preparation-error'

/** A cause is `confirmed` only when its probe holds and the alternative answered and failed. */
export interface CauseFinding {
  status: 'confirmed' | 'hypothesis' | 'not-applicable'
  statement: string | null
}

export interface EffectOutcome {
  verdict: EffectVerdict
  reason: PreparationReason | null
  httpStatus: number | null
  settledAtMs: number | null
  late: boolean
  withdrawn: boolean
  final: Reading | null
  cause: CauseFinding
  observations: Observation[]
}

interface RunState {
  plan: InvestigationPlan
  ports: EffectPorts
  start: number
  observations: Observation[]
}

interface WatchResult {
  settledAtMs: number | null
  late: boolean
  withdrawn: boolean
  final: Reading
  stalled: boolean
}

const unavailable: Reading = { status: 'unavailable' }

/** Accept only `{status:'present',value}`, `{status:'absent'}` or `{status:'unavailable'}`. */
export function parseReading(value: unknown): Reading {
  if (exactRecord(value, ['status', 'value'])) {
    const { status, value: state } = value
    return status === 'present' && isStateValue(state)
      ? { status: 'present', value: state }
      : unavailable
  }
  if (!exactRecord(value, ['status'])) return unavailable
  return value.status === 'absent' ? { status: 'absent' } : unavailable
}

function matches(reading: Reading, check: StateCheck): boolean {
  return reading.status === 'present' && sameState(reading.value, check.expected)
}

async function observe(state: RunState, role: ObservationRole, subject: string) {
  const atMs = state.ports.clock.now() - state.start
  let reading: Reading
  try {
    reading = parseReading(await state.ports.reader.read(subject))
  } catch {
    reading = unavailable
  }
  state.observations.push({ atMs, role, subject, reading })
  return reading
}

async function invoke(ports: EffectPorts): Promise<number | null> {
  try {
    const response = await ports.act()
    if (!exactRecord(response, ['httpStatus'])) return null
    const status = response.httpStatus
    const valid = typeof status === 'number' && Number.isInteger(status)
    return valid && status >= 100 && status <= 599 ? status : null
  } catch {
    return null
  }
}

async function watch(state: RunState): Promise<WatchResult> {
  const { clock } = state.ports
  const { target, pollMs, deadlineMs } = state.plan
  const end = state.start + deadlineMs
  let withdrawn = false
  for (let attempt = 1; ; attempt += 1) {
    const atMs = clock.now() - state.start
    let final = await observe(state, 'target', target.subject)
    if (matches(final, target)) {
      final = await observe(state, 'confirm', target.subject)
      const late = attempt > 1
      if (matches(final, target))
        return { settledAtMs: atMs, late, withdrawn, final, stalled: false }
      withdrawn = true
    }
    const now = clock.now()
    const open = { settledAtMs: null, late: false, withdrawn, final }
    if (now >= end) return { ...open, stalled: false }
    const slept = await clock.sleep(Math.min(pollMs, end - now)).then(
      () => clock.now() > now,
      () => false,
    )
    if (!slept) return { ...open, stalled: true }
  }
}

async function findCause(state: RunState, verdict: EffectVerdict): Promise<CauseFinding> {
  const cause = state.plan.cause
  if (!cause || (verdict !== 'defect' && verdict !== 'absence')) {
    return { status: 'not-applicable', statement: cause?.statement ?? null }
  }
  const held = matches(await observe(state, 'cause', cause.check.subject), cause.check)
  const other = await observe(state, 'alternative', cause.alternative.subject)
  const excluded = other.status !== 'unavailable' && !matches(other, cause.alternative)
  return { status: held && excluded ? 'confirmed' : 'hypothesis', statement: cause.statement }
}

function classify(
  watched: WatchResult,
): Exclude<EffectVerdict, 'preparation-error'> | PreparationReason {
  if (watched.stalled) return 'clock-stalled'
  if (watched.settledAtMs !== null) return 'expected'
  if (watched.final.status === 'absent') return 'absence'
  return watched.final.status === 'present' ? 'defect' : 'source-unavailable'
}

function failure(state: RunState, reason: PreparationReason, rest: Partial<EffectOutcome> = {}) {
  return outcome(state, { verdict: 'preparation-error', reason, ...rest })
}

function outcome(state: RunState, fields: Partial<EffectOutcome>): EffectOutcome {
  return {
    verdict: 'preparation-error',
    reason: null,
    httpStatus: null,
    settledAtMs: null,
    late: false,
    withdrawn: false,
    final: null,
    cause: { status: 'not-applicable', statement: state.plan.cause?.statement ?? null },
    ...fields,
    observations: state.observations,
  }
}

/**
 * Check the healthy control, run the action once, reread the target until it matches or the
 * deadline passes, reread the control and only then decide. Waiting uses only the injected clock.
 * Never throws for reader, action or sleep failures; they become `preparation-error`.
 */
export async function runEffect(plan: InvestigationPlan, ports: EffectPorts) {
  const state: RunState = { plan, ports, start: ports.clock.now(), observations: [] }
  const control = await observe(state, 'control-before', plan.control.subject)
  if (!matches(control, plan.control)) return failure(state, 'control-unhealthy')
  const httpStatus = await invoke(ports)
  if (httpStatus === null) return failure(state, 'action-failed')
  const watched = await watch(state)
  const base = { httpStatus, withdrawn: watched.withdrawn, final: watched.final }
  const kind = classify(watched)
  if (kind !== 'defect' && kind !== 'absence' && kind !== 'expected') {
    return failure(state, kind, base)
  }
  const after = await observe(state, 'control-after', plan.control.subject)
  if (!matches(after, plan.control)) return failure(state, 'control-drift', base)
  const { settledAtMs, late } = watched
  const cause = await findCause(state, kind)
  return outcome(state, { ...base, verdict: kind, settledAtMs, late, cause })
}
