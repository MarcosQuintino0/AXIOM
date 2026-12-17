import { isDeepStrictEqual } from 'node:util'

import type {
  DataAdapter,
  DataIdentity,
  DataPlan,
  DataPolicy,
  DataTarget,
  PlannedResource,
  ScopedRoutine,
} from './types.js'

/** Check the identifiers and evidence references allowed in the journal. */
export function isLabel(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z\d][a-z\d._:@/-]{0,159}$/i.test(value)
}

/** Guard untrusted structured data before reading fields from it. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Validate entries before parsing data that came from a JSON or adapter boundary. */
export function isArrayOf<T>(
  value: unknown,
  predicate: (part: unknown) => part is T,
): value is T[] {
  return Array.isArray(value) && value.every(predicate)
}

/** Use only bounded integer durations, so overflow cannot expire a reservation prematurely. */
export function isDuration(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

/** Require an origin that points to a local, explicitly authorized test system. */
export function isTarget(value: unknown): value is DataTarget {
  if (!isRecord(value) || !isLabel(value.id) || !isLabel(value.authorization)) return false
  if (typeof value.origin !== 'string') return false
  const url = URL.parse(value.origin)
  return (
    url !== null &&
    url.origin === value.origin &&
    ['http:', 'https:'].includes(url.protocol) &&
    ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  )
}

/** Validate the immutable identity of a single attempt. */
function isIdentity(value: unknown): value is DataIdentity {
  return (
    isRecord(value) &&
    isLabel(value.mission) &&
    isLabel(value.suite) &&
    isLabel(value.worker) &&
    isLabel(value.case) &&
    isLabel(value.attempt)
  )
}

/** Validate a reviewed resource capability. */
export function isRoutine(value: unknown): value is ScopedRoutine {
  return (
    isRecord(value) &&
    isLabel(value.id) &&
    isLabel(value.revision) &&
    isLabel(value.kind) &&
    (value.mode === 'create' || value.mode === 'restore')
  )
}

/** A restoration requires a selectively leased reference and an initial state fingerprint. */
function isResource(value: unknown): value is PlannedResource {
  if (
    !isRecord(value) ||
    !isLabel(value.key) ||
    !isLabel(value.routine) ||
    !isArrayOf(value.dependencies, isLabel)
  )
    return false
  if (value.mode === 'create') return true
  return value.mode === 'restore' && isLabel(value.reference) && isLabel(value.baseline)
}

/** Require a topologically ordered graph and unique keys, so undo can safely reverse it. */
function isKnownGraph(resources: readonly PlannedResource[]) {
  const keys = new Set<string>()
  for (const resource of resources) {
    if (
      keys.has(resource.key) ||
      new Set(resource.dependencies).size !== resource.dependencies.length ||
      !resource.dependencies.every((dependency) => keys.has(dependency))
    )
      return false
    keys.add(resource.key)
  }
  const references = resources.flatMap((resource) =>
    resource.mode === 'restore' ? [resource.reference] : [],
  )
  return new Set(references).size === references.length
}

/** Bound all identifiers, initial-state references, dates and instructions at the plan boundary. */
export function isPlan(value: unknown): value is DataPlan {
  return (
    isRecord(value) &&
    isLabel(value.target) &&
    isLabel(value.area) &&
    isIdentity(value.identity) &&
    isLabel(value.baseline) &&
    isDuration(value.leaseMs) &&
    value.leaseMs > 0 &&
    value.leaseMs <= 86_400_000 &&
    isDuration(value.stabilizationMs) &&
    isArrayOf(value.resources, isResource) &&
    isKnownGraph(value.resources)
  )
}

/** Copy only the fields that the reviewed plan is allowed to put in persistent evidence. */
export function copyPlan(plan: DataPlan): DataPlan {
  const { mission, suite, worker, case: caseId, attempt } = plan.identity
  return {
    target: plan.target,
    area: plan.area,
    identity: { mission, suite, worker, case: caseId, attempt },
    baseline: plan.baseline,
    leaseMs: plan.leaseMs,
    stabilizationMs: plan.stabilizationMs,
    resources: plan.resources.map(copyResource),
  }
}

function copyResource(resource: PlannedResource): PlannedResource {
  const shared = {
    key: resource.key,
    routine: resource.routine,
    dependencies: [...resource.dependencies],
  }
  return resource.mode === 'create'
    ? { ...shared, mode: 'create' }
    : { ...shared, mode: 'restore', reference: resource.reference, baseline: resource.baseline }
}

/** Bind the reviewed target and adapter to the same canonical identity before any action. */
export function validatePolicy(policy: DataPolicy, adapter: DataAdapter) {
  if (!isTarget(policy.target) || !isDeepStrictEqual(adapter.target, policy.target))
    throw new Error('API data adapter does not match an authorized local target')
  if (
    !isLabel(policy.adapter) ||
    !isLabel(policy.observer) ||
    policy.adapter === policy.observer ||
    adapter.id !== policy.adapter
  )
    throw new Error('API data policy requires the reviewed adapter and an independent observer')
  if (
    !isArrayOf(policy.routines, isRoutine) ||
    new Set(policy.routines.map(({ id }) => id)).size !== policy.routines.length
  )
    throw new Error('API data policy has an invalid routine registry')
}

/** Resolve and snapshot the exact revision of each authorized capability. */
export function reviewedRoutines(policy: DataPolicy, plan: DataPlan) {
  if (!isPlan(plan) || plan.target !== policy.target.id)
    throw new Error('API data requires a valid plan for the reviewed target')
  return plan.resources.map(({ routine, mode }) => {
    const found = policy.routines.find(({ id }) => id === routine)
    if (!found || found.mode !== mode)
      throw new Error('API data routine is outside the plan authorization: ' + routine)
    const { id, revision, kind } = found
    return { id, revision, kind, mode }
  })
}
