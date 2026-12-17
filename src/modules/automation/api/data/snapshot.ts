import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

import type {
  AdapterContext,
  CleanupReason,
  CleanupReceipt,
  CleanupState,
  DataOwner,
  DataPlan,
  DataPolicy,
  DataTarget,
  ResourceStage,
  ScopedRoutine,
} from './types.js'
import {
  copyPlan,
  isArrayOf,
  isDuration,
  isLabel,
  isPlan,
  isRecord,
  isRoutine,
  isTarget,
  reviewedRoutines,
} from './validation.js'

type Phase =
  | 'reserved'
  | 'running'
  | 'recovery-required'
  | 'recovering'
  | 'awaiting-observer'
  | 'closed'
  | 'isolated'

interface ResourceState {
  key: string
  reference: string
  id: string | null
  stage: ResourceStage
}

export interface Snapshot {
  schema: 1
  target: DataTarget
  adapter: string
  observer: string
  owner: DataOwner
  leaseUntil: number
  plan: DataPlan
  routines: ScopedRoutine[]
  resources: ResourceState[]
  phase: Phase
  reason: CleanupReason
  state: CleanupState
  settlement: string | null
  observation: string | null
  abandonment: string | null
}

const phases: readonly Phase[] = [
  'reserved',
  'running',
  'recovery-required',
  'recovering',
  'awaiting-observer',
  'closed',
  'isolated',
]
const reasons: readonly CleanupReason[] = [
  null,
  'not-finalized',
  'settlement-pending',
  'ambiguous-ownership',
  'readback-mismatch',
  'adapter-failed',
  'observation-pending',
  'observation-mismatch',
  'control-damage',
  'observer-failed',
]
const states: readonly CleanupState[] = ['clean', 'recovered', 'pending', 'failed', 'no-write']
const stages: readonly ResourceStage[] = ['planned', 'intent', 'ready', 'undoing', 'undone']

/** Check the only identifier permitted in per-reservation journal and lock filenames. */
export function isReservation(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/.test(value)
  )
}

function isOwner(value: unknown): value is DataOwner {
  return (
    isRecord(value) &&
    isReservation(value.reservation) &&
    isReservation(value.token) &&
    isDuration(value.epoch) &&
    value.epoch > 0
  )
}

function oneOf<T>(values: readonly T[], value: unknown): value is T {
  return values.some((entry) => entry === value)
}

function isEvidence(value: unknown): value is string | null {
  return value === null || isLabel(value)
}

function isResourceState(value: unknown): value is ResourceState {
  return (
    isRecord(value) &&
    isLabel(value.key) &&
    isLabel(value.reference) &&
    isEvidence(value.id) &&
    oneOf(stages, value.stage)
  )
}

function isProofState(value: Record<string, unknown>) {
  return (
    oneOf(reasons, value.reason) &&
    oneOf(states, value.state) &&
    isEvidence(value.settlement) &&
    isEvidence(value.observation) &&
    isEvidence(value.abandonment)
  )
}

function isSnapshot(value: unknown): value is Snapshot {
  if (
    !isRecord(value) ||
    value.schema !== 1 ||
    !isTarget(value.target) ||
    !isOwner(value.owner) ||
    !isDuration(value.leaseUntil) ||
    !isLabel(value.adapter) ||
    !isLabel(value.observer)
  )
    return false
  return (
    isPlan(value.plan) &&
    isArrayOf(value.routines, isRoutine) &&
    isArrayOf(value.resources, isResourceState) &&
    oneOf(phases, value.phase) &&
    isProofState(value)
  )
}

function expectedReference(
  reservation: string,
  resource: DataPlan['resources'][number],
  index: number,
) {
  return resource.mode === 'create' ? reservation + ':' + index : resource.reference
}

/** Reject inconsistent schema, ownership, phases and identity in journal records before mutation. */
export function parseSnapshot(body: string, id: string): Snapshot {
  const value: unknown = JSON.parse(body)
  if (
    !isSnapshot(value) ||
    value.owner.reservation !== id ||
    value.plan.target !== value.target.id ||
    value.adapter === value.observer ||
    value.resources.length !== value.plan.resources.length ||
    value.routines.length !== value.resources.length ||
    !value.plan.resources.every((spec, index) => resourceMatches(value, spec, index))
  )
    throw new Error('Invalid API data journal record')
  return value
}

function resourceMatches(snapshot: Snapshot, spec: DataPlan['resources'][number], index: number) {
  const state = snapshot.resources[index]
  const routine = snapshot.routines[index]
  return (
    state?.key === spec.key &&
    state.reference === expectedReference(snapshot.owner.reservation, spec, index) &&
    (state.stage !== 'ready' || state.id !== null) &&
    routine?.id === spec.routine &&
    routine.mode === spec.mode
  )
}

/** Construct the durable initial reservation without accepting extra plan fields. */
export function initialSnapshot(
  policy: DataPolicy,
  plan: DataPlan,
  routines: ScopedRoutine[],
): Snapshot {
  const reservation = randomUUID()
  const { id, origin, authorization } = policy.target
  return {
    schema: 1,
    target: { id, origin, authorization },
    adapter: policy.adapter,
    observer: policy.observer,
    owner: { reservation, epoch: 1, token: randomUUID() },
    leaseUntil: Date.now() + plan.leaseMs,
    plan: copyPlan(plan),
    routines,
    resources: plan.resources.map((resource, index) => ({
      key: resource.key,
      reference: expectedReference(reservation, resource, index),
      id: null,
      stage: 'planned',
    })),
    phase: 'reserved',
    state: 'pending',
    reason: 'not-finalized',
    settlement: null,
    observation: null,
    abandonment: null,
  }
}

/** Refuse to run or recover with a changed capability, target or observer. */
export function verifyScope(snapshot: Snapshot, policy: DataPolicy) {
  if (
    !isDeepStrictEqual(snapshot.target, policy.target) ||
    snapshot.adapter !== policy.adapter ||
    snapshot.observer !== policy.observer ||
    !isDeepStrictEqual(snapshot.routines, reviewedRoutines(policy, snapshot.plan))
  )
    throw new Error('API data journal authorization or routine revision changed')
}

/** Provide a detached view so project adapters cannot mutate live journal state. */
export function adapterContext(snapshot: Snapshot): AdapterContext {
  return structuredClone({ target: snapshot.target, owner: snapshot.owner, plan: snapshot.plan })
}

/** Project durable status and resource history without including credentials or exception text. */
export function cleanupReceipt(snapshot: Snapshot): CleanupReceipt {
  return structuredClone({
    schema: 1,
    reservation: snapshot.owner.reservation,
    target: snapshot.target.id,
    area: snapshot.plan.area,
    identity: snapshot.plan.identity,
    state: snapshot.state,
    reason: snapshot.reason,
    recovered: snapshot.owner.epoch > 1,
    resources: snapshot.resources,
    settlement: snapshot.settlement,
    observation: snapshot.observation,
    abandonment: snapshot.abandonment,
  })
}
