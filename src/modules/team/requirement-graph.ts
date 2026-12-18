import { type ExperimentPlan, type ExperimentStep, isRecord } from '../../contracts/planning.js'
import type { TaskRequirement } from '../../core/types.js'
import { checksBehavior } from '../planning.js'

const maxRequirements = 500
const maxSteps = 100
const maxSource = 2000
const maxId = 200

/** Safe codes for a requirement list that cannot be trusted as a whole. */
export type GraphFailure =
  'malformed-requirements' | 'unknown-risk' | 'duplicate-requirement' | 'requirement-cycle'

/** A validated prerequisite graph in an order where every parent precedes its children. */
export interface RequirementGraph {
  order: string[]
  incoming: Map<string, TaskRequirement[]>
}

const hasText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max

const isStep = (value: unknown): value is ExperimentStep =>
  isRecord(value) && hasText(value.action, maxId)

function stepList(value: unknown): ExperimentStep[] | undefined {
  if (!Array.isArray(value)) return undefined
  const items: unknown[] = value
  if (!items.length || items.length > maxSteps || !items.every(isStep)) return undefined
  return items
}

// The position must name a functional product assertion, the only kind collectRiskEvidence credits.
function assertsAt(steps: ExperimentStep[], position: unknown): position is number {
  if (typeof position !== 'number' || !Number.isSafeInteger(position)) return false
  if (position < 1 || position > steps.length) return false
  const plan: ExperimentPlan = { steps }
  return checksBehavior(plan, position)
}

function parseRequirement(value: unknown): TaskRequirement | undefined {
  if (!isRecord(value)) return undefined
  const { parent, child, source, position } = value
  const steps = stepList(value.steps)
  if (!hasText(parent, maxId) || !hasText(child, maxId) || !hasText(source, maxSource))
    return undefined
  if (!steps || !assertsAt(steps, position)) return undefined
  return { parent, child, source, position, steps }
}

function parseAll(value: unknown, known: ReadonlySet<string>): TaskRequirement[] | GraphFailure {
  if (!Array.isArray(value) || value.length > maxRequirements) return 'malformed-requirements'
  const items: unknown[] = value
  const parsed: TaskRequirement[] = []
  const pairs = new Set<string>()
  for (const item of items) {
    const requirement = parseRequirement(item)
    if (!requirement) return 'malformed-requirements'
    const { parent, child } = requirement
    if (!known.has(parent) || !known.has(child)) return 'unknown-risk'
    const pair = JSON.stringify([parent, child])
    if (pairs.has(pair)) return 'duplicate-requirement'
    pairs.add(pair)
    parsed.push(requirement)
  }
  return parsed
}

function append<T>(map: Map<string, T[]>, key: string, value: T) {
  const items = map.get(key) ?? []
  items.push(value)
  map.set(key, items)
}

// Kahn's algorithm: iterative, linear in edges, and reports any cycle, including self-loops.
function topologicalOrder(requirements: TaskRequirement[]): RequirementGraph | undefined {
  const incoming = new Map<string, TaskRequirement[]>()
  const outgoing = new Map<string, string[]>()
  const pending = new Map<string, number>()
  for (const requirement of requirements) {
    const { parent, child } = requirement
    if (!pending.has(parent)) pending.set(parent, 0)
    pending.set(child, (pending.get(child) ?? 0) + 1)
    append(incoming, child, requirement)
    append(outgoing, parent, child)
  }
  const order = [...pending].filter(([, count]) => count === 0).map(([node]) => node)
  for (let index = 0; index < order.length; index++) {
    for (const child of outgoing.get(order[index] ?? '') ?? []) {
      const count = (pending.get(child) ?? 0) - 1
      pending.set(child, count)
      if (count === 0) order.push(child)
    }
  }
  return order.length === pending.size ? { order, incoming } : undefined
}

/**
 * Validate untrusted mission requirements against the known risk IDs.
 * Any malformed entry, unknown or duplicate pair, or cycle rejects the whole graph.
 */
export function requirementGraph(
  value: unknown,
  known: ReadonlySet<string>,
): RequirementGraph | GraphFailure {
  const parsed = parseAll(value, known)
  if (typeof parsed === 'string') return parsed
  return topologicalOrder(parsed) ?? 'requirement-cycle'
}
