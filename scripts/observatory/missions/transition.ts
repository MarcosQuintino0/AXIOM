import { isRecord } from '../../../src/contracts/record.js'

/**
 * Synthetic temporal-state lab: two distinct entities and one operation per
 * instance (edit a persisted value or cancel a paid reservation with credit).
 * Effects show at once, consolidate one logical cycle later and may change
 * again one cycle after that, where optional faults act. Only `advance` moves
 * the clock; reads, outcomes and the instance shape never reveal the fault.
 */

const MAX_TICK = 8
const SETTLE_CYCLES = 2
const MAX_STEPS = 64
const MAX_REPETITIONS = 10
const FAULTS = ['lost-edit', 'double-refund'] as const
const EVIDENCE = ['initial-read', 'pre-consolidation-read', 'settled-read'] as const

/** An edit reverted at consolidation, or a refund repeated one cycle later. */
export type TransitionFault = (typeof FAULTS)[number]
/** Reads a sound replay needs around its accepted operation. */
type ReplayEvidence = (typeof EVIDENCE)[number]

/** One entity of the seed; `value` is the persisted or paid amount. */
type EntitySeed = { id: string; owner: string; value: number; credit: number }
/** Two entities with distinct ids and the upper limit accepted by edits. */
export type TransitionSeed = { entities: readonly [EntitySeed, EntitySeed]; limit: number }
export type EntityView = EntitySeed & { status: 'active' | 'cancelled' }
/** Independent read of both entities at a logical tick. */
type TransitionRead = { tick: number; entities: [EntityView, EntityView] }

export type TransitionOperation =
  | { kind: 'edit'; actor: string; target: string; value: number }
  | { kind: 'cancel'; actor: string; target: string }

/** Guard that refused an operation; a refusal leaves the state untouched. */
type Rejection = 'spent' | 'unknown-entity' | 'forbidden' | 'over-limit' | 'invalid-state'
type ApplyOutcome = { accepted: true; tick: number } | { accepted: false; reason: Rejection }

/** Restorable lab instance. */
export interface TransitionInstance {
  /** Returns a fresh copy of the persisted state. */
  read(): TransitionRead
  /** Checks availability, identity, authorization, limit and state before acting once. */
  apply(operation: TransitionOperation): ApplyOutcome
  /** Moves the logical clock one cycle; throws a RangeError past the clock limit. */
  advance(): number
  /** Returns a new instance at the initial state with the same hidden configuration. */
  restore(): TransitionInstance
}

type Applied = { index: 0 | 1; tick: number; kind: 'edit' | 'cancel'; previous: number }
type LabState = { tick: number; entities: [EntityView, EntityView]; applied: Applied | null }

function ensure(condition: boolean, message: string): asserts condition {
  if (!condition) {
    throw new RangeError(message)
  }
}

function isLabel(value: unknown): value is string {
  return typeof value === 'string' && value !== '' && value.trim() === value
}

function isAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function parseEntity(value: unknown, limit: number): EntitySeed {
  ensure(isRecord(value), 'Invalid seed: each entity must be an object')
  const { id, owner, value: amount, credit } = value
  ensure(isLabel(id) && isLabel(owner), 'Invalid seed: id and owner must be trimmed labels')
  ensure(isAmount(amount) && amount <= limit, 'Invalid seed: value must fit the limit')
  ensure(isAmount(credit) && isAmount(credit + 2 * limit), 'Invalid seed: credit out of range')
  return { id, owner, value: amount, credit }
}

function parseSeed(value: unknown): TransitionSeed {
  ensure(isRecord(value), 'Invalid seed: expected an object')
  const { entities, limit } = value
  ensure(isAmount(limit) && limit > 0, 'Invalid seed: limit must be a positive safe integer')
  ensure(Array.isArray(entities) && entities.length === 2, 'Invalid seed: expected two entities')
  const [first, second] = entities.map((entity: unknown) => parseEntity(entity, limit))
  ensure(first !== undefined && second !== undefined, 'Invalid seed: expected two entities')
  ensure(first.id !== second.id, 'Invalid seed: entity ids must be distinct')
  return { entities: [first, second], limit }
}

function parseFault(value: unknown): TransitionFault | null {
  const fault = FAULTS.find((candidate) => candidate === value)
  ensure(value === null || fault !== undefined, 'Invalid injection: unknown fault')
  return fault ?? null
}

function parseOperation(value: unknown): TransitionOperation {
  ensure(isRecord(value), 'Invalid operation: expected an object')
  const { kind, actor, target, value: amount } = value
  ensure(isLabel(actor) && isLabel(target), 'Invalid operation: invalid actor or target')
  if (kind === 'cancel') {
    return { kind, actor, target }
  }
  ensure(kind === 'edit' && isAmount(amount), 'Invalid operation: unknown kind or value')
  return { kind, actor, target, value: amount }
}

function guard(state: LabState, operation: TransitionOperation, limit: number): Rejection | 0 | 1 {
  const index = state.entities.findIndex((entity) => entity.id === operation.target)
  if (state.applied !== null || (index !== 0 && index !== 1)) {
    return state.applied === null ? 'unknown-entity' : 'spent'
  }
  const entity = state.entities[index]
  const unpaid = operation.kind === 'cancel' && entity.value === 0
  const refusals: [Rejection, boolean][] = [
    ['forbidden', entity.owner !== operation.actor],
    ['over-limit', operation.kind === 'edit' && operation.value > limit],
    ['invalid-state', entity.status !== 'active' || unpaid],
  ]
  return refusals.find(([, refused]) => refused)?.[0] ?? index
}

function applyOperation(state: LabState, limit: number, op: TransitionOperation): ApplyOutcome {
  const index = guard(state, op, limit)
  if (typeof index === 'string') {
    return { accepted: false, reason: index }
  }
  const entity = state.entities[index]
  state.applied = { index, tick: state.tick, kind: op.kind, previous: entity.value }
  if (op.kind === 'edit') {
    entity.value = op.value
  } else {
    entity.status = 'cancelled'
    entity.credit += entity.value
  }
  return { accepted: true, tick: state.tick }
}

/** Moves the clock and runs the hidden transitions scheduled for the new cycle. */
function advanceClock(state: LabState, fault: TransitionFault | null): number {
  ensure(state.tick < MAX_TICK, `Invalid advance: the logical clock stops at ${MAX_TICK}`)
  state.tick += 1
  const { applied } = state
  const elapsed = applied === null ? 0 : state.tick - applied.tick
  if (fault === 'lost-edit' && applied?.kind === 'edit' && elapsed === 1) {
    state.entities[applied.index].value = applied.previous
  }
  if (fault === 'double-refund' && applied?.kind === 'cancel' && elapsed === SETTLE_CYCLES) {
    state.entities[applied.index].credit += applied.previous
  }
  return state.tick
}

function buildInstance(seed: TransitionSeed, fault: TransitionFault | null): TransitionInstance {
  const [first, second] = seed.entities
  const open = (entity: EntitySeed): EntityView => ({ ...entity, status: 'active' })
  const state: LabState = { tick: 0, entities: [open(first), open(second)], applied: null }
  return Object.freeze({
    read: (): TransitionRead => ({
      tick: state.tick,
      entities: [{ ...state.entities[0] }, { ...state.entities[1] }],
    }),
    apply: (operation: TransitionOperation): ApplyOutcome =>
      applyOperation(state, seed.limit, parseOperation(operation)),
    advance: (): number => advanceClock(state, fault),
    restore: (): TransitionInstance => buildInstance(seed, fault),
  })
}

/**
 * Creates an instance from a validated copy of the seed; a `null` fault builds the control.
 * @throws {RangeError} When the seed or the fault is invalid.
 */
export function createTransitionLab(seed: TransitionSeed, fault: TransitionFault | null = null) {
  return buildInstance(parseSeed(seed), parseFault(fault))
}

export type ReplayStep =
  { step: 'read' | 'advance' | 'restore' } | { step: 'apply'; operation: TransitionOperation }

/** Observation of one step; `advance` and `restore` record `null`. */
interface ReplayRecord {
  index: number
  step: ReplayStep['step']
  tick: number
  observation: TransitionRead | ApplyOutcome | null
}

/** Generic diagnosis of the subject runs against a control run. */
interface ReplayDiagnosis {
  verdict: 'insufficient' | 'unstable' | 'diverged' | 'matches-control'
  missing: ReplayEvidence[]
  divergentStep: number | null
  divergentEntities: string[]
}

export interface ReplayReport {
  control: ReplayRecord[]
  runs: ReplayRecord[][]
  diagnosis: ReplayDiagnosis
}

function parseStep(value: unknown): ReplayStep {
  ensure(isRecord(value), 'Invalid step: expected an object')
  const { step } = value
  if (step === 'read' || step === 'advance' || step === 'restore') {
    return { step }
  }
  ensure(step === 'apply', 'Invalid step: expected read, advance, restore or apply')
  return { step, operation: parseOperation(value.operation) }
}

function parsePlan(plan: unknown, repetitions: unknown): { steps: ReplayStep[]; count: number } {
  const size = Array.isArray(plan) ? plan.length : 0
  ensure(Array.isArray(plan) && size > 0 && size <= MAX_STEPS, 'Invalid plan: 1 to 64 steps')
  const count = isAmount(repetitions) && repetitions <= MAX_REPETITIONS ? repetitions : 0
  ensure(count > 0, `Invalid repetitions: expected an integer from 1 to ${MAX_REPETITIONS}`)
  return { steps: plan.map((step: unknown) => parseStep(step)), count }
}

function runPlan(seed: TransitionSeed, fault: TransitionFault | null, plan: ReplayStep[]) {
  let instance = buildInstance(seed, fault)
  return plan.map((step, index): ReplayRecord => {
    let observation: ReplayRecord['observation'] = null
    if (step.step === 'apply') {
      observation = instance.apply(step.operation)
    } else if (step.step === 'read') {
      observation = instance.read()
    } else if (step.step === 'advance') {
      instance.advance()
    } else {
      instance = instance.restore()
    }
    return { index, step: step.step, tick: instance.read().tick, observation }
  })
}

function isAcceptedApply({ observation }: ReplayRecord): boolean {
  return observation !== null && 'accepted' in observation && observation.accepted
}

function segmentStart(records: ReplayRecord[]) {
  return records.reduce((at, { step, index }) => (step === 'restore' ? index : at), 0)
}

/** Lists the reads missing around the accepted operation that follows the last restore. */
function missingEvidence(records: ReplayRecord[]): ReplayEvidence[] {
  const start = segmentStart(records)
  const segment = records.slice(start)
  const applied = segment.find(isAcceptedApply)
  if (applied === undefined) {
    return [...EVIDENCE]
  }
  const reads = segment.filter((record) => record.step === 'read')
  const later = reads.filter((read) => read.index > applied.index)
  const present = [
    reads.some((read) => read.index < applied.index),
    later.some((read) => read.tick === applied.tick),
    later.some((read) => read.tick >= applied.tick + SETTLE_CYCLES),
  ]
  return EVIDENCE.filter((_, at) => present[at] !== true)
}

function entitiesOf(record: ReplayRecord | undefined): EntityView[] {
  const observation = record?.observation ?? null
  return observation !== null && 'entities' in observation ? observation.entities : []
}

function divergence(run: ReplayRecord[], control: ReplayRecord[]) {
  const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right)
  const start = segmentStart(control)
  const index = run.findIndex((record, at) => at >= start && !same(record, control[at]))
  const expected = entitiesOf(control[index])
  const changed = entitiesOf(run[index]).filter((entity, at) => !same(entity, expected[at]))
  const divergentEntities = changed.map((entity) => entity.id)
  return { divergentStep: index < 0 ? null : index, divergentEntities }
}

function diagnose(runs: ReplayRecord[][], control: ReplayRecord[]): ReplayDiagnosis {
  const missing = missingEvidence(control)
  const [first = []] = runs
  const stable = runs.every((run) => JSON.stringify(run) === JSON.stringify(first))
  const found = divergence(first, control)
  const compared = found.divergentStep === null ? 'matches-control' : 'diverged'
  const verdict = missing.length > 0 ? 'insufficient' : stable ? compared : 'unstable'
  return { verdict, missing, ...found }
}

/**
 * Open replay: runs the plan once as control and `repetitions` times with the
 * optional fault, each on a fresh instance, then reports missing reads,
 * stability across repetitions and the first step that departs from the control after the last restore.
 * @throws {RangeError} For invalid inputs or a plan that outruns the clock.
 */
export function replayTransition(
  seed: TransitionSeed,
  plan: readonly ReplayStep[],
  fault: TransitionFault | null = null,
  repetitions = 1,
): ReplayReport {
  const checked = parseSeed(seed)
  const injected = parseFault(fault)
  const { steps, count } = parsePlan(plan, repetitions)
  const control = runPlan(checked, null, steps)
  const runs = Array.from({ length: count }, () => runPlan(checked, injected, steps))
  return { control, runs, diagnosis: diagnose(runs, control) }
}
