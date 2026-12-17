import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

import type {
  AdapterContext,
  DataPlan,
  DataPolicy,
  PlannedResource,
  ResourceContext,
  ScopedRoutine,
} from '../../src/modules/automation/api/data/index.js'

export const area = 'checkout-lane'
export const baselineReference = 'evidence/baseline.json'
export const stabilizationMs = 20

const order = { id: 'prepare-order', revision: '1', kind: 'order', mode: 'create' } as const
const item = { id: 'prepare-item', revision: '1', kind: 'item', mode: 'create' } as const
const target = Object.freeze({
  id: 'sqlite-data-example',
  origin: 'http://127.0.0.1:4900',
  authorization: 'sqlite-synthetic-fixtures',
})

const resources: readonly PlannedResource[] = [
  { key: 'order', mode: 'create', routine: order.id, dependencies: [] },
  { key: 'item', mode: 'create', routine: item.id, dependencies: ['order'] },
]
const routines: readonly ScopedRoutine[] = [Object.freeze(order), Object.freeze(item)]

export const policy: DataPolicy = Object.freeze({
  target,
  adapter: 'sqlite-fixture-writer',
  observer: 'sqlite-fixture-observer',
  routines: Object.freeze(routines),
})

export function fixturePlan(attempt: string = randomUUID()): DataPlan {
  return {
    target: target.id,
    area,
    identity: {
      mission: 'sqlite-example',
      suite: 'orders',
      worker: 'lane-1',
      case: 'prepare',
      attempt,
    },
    baseline: baselineReference,
    leaseMs: 10_000,
    stabilizationMs,
    resources: structuredClone(resources),
  }
}

export function isOwnerId(value: string) {
  return /^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/.test(value)
}

export function authorizeArea({ owner, plan, target: actual }: AdapterContext) {
  if (
    !isDeepStrictEqual(actual, target) ||
    plan.target !== target.id ||
    plan.area !== area ||
    plan.baseline !== baselineReference ||
    plan.identity.mission !== 'sqlite-example' ||
    plan.identity.suite !== 'orders' ||
    plan.identity.worker !== 'lane-1' ||
    plan.stabilizationMs !== stabilizationMs ||
    !isDeepStrictEqual(plan.resources, resources) ||
    !isOwnerId(owner.reservation) ||
    !isOwnerId(owner.token) ||
    !Number.isSafeInteger(owner.epoch) ||
    owner.epoch < 1
  )
    throw new Error('SQLite fixture area is outside the reviewed authorization')
}

export function fixtureId(reference: string) {
  return 'fixture-' + reference
}

/** Resolve the parent reference of the fixed two-resource plan. */
export function orderReference(reservation: string) {
  return reservation + ':0'
}

export function authorizeResource(context: ResourceContext) {
  authorizeArea(context)
  const { resource, routine, reference, dependencies, owner } = context
  const isItem = resource.key === 'item'
  const index = isItem ? 1 : 0
  const parentId = isItem ? fixtureId(orderReference(owner.reservation)) : null
  const expectedDependencies = isItem ? [{ key: 'order', id: parentId }] : []
  if (
    !isDeepStrictEqual(resource, resources[index]) ||
    !isDeepStrictEqual(routine, routines[index]) ||
    reference !== owner.reservation + ':' + index ||
    !isDeepStrictEqual(dependencies, expectedDependencies)
  )
    throw new Error('SQLite fixture routine, reference, or dependency is outside the authorization')
  return { id: fixtureId(reference), reference, area, kind: routine.kind, parentId, owner }
}
