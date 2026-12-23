import { combinationId } from './combinations.js'
import type {
  AccessChanges,
  AccessDecision,
  AccessMatrix,
  AccessOperation,
  DecisionChange,
  DecisionValue,
} from './model.js'

/** Group decisions by combination, keeping repeated ones together. */
export function decisionsById(decisions: readonly AccessDecision[]) {
  const groups = new Map<string, AccessDecision[]>()
  for (const item of decisions) {
    const id = combinationId(item)
    groups.set(id, [...(groups.get(id) ?? []), item])
  }
  return groups
}

function values(items: readonly AccessDecision[]): DecisionValue[] {
  return [...new Set(items.map((item) => item.decision))].sort()
}

function signature(items: readonly AccessDecision[]) {
  return JSON.stringify(items.map((item) => JSON.stringify(item)).sort())
}

/** A refusal that may now be accepted must be looked at by a person. */
function opensAccess(before: DecisionValue[], after: DecisionValue[]) {
  const alreadyOpen = before.includes('allow') && after.includes('deny')
  return before.includes('deny') && after.includes('allow') && !alreadyOpen
}

function modified(id: string, before: AccessDecision[], after: AccessDecision[]): DecisionChange {
  const change = { before: values(before), after: values(after) }
  return { id, ...change, needsReview: opensAccess(change.before, change.after) }
}

function scopeChanges(previous: AccessMatrix, current: AccessMatrix) {
  const signatureOf = (operation: AccessOperation) =>
    JSON.stringify([
      operation.endpoint,
      operation.effect,
      operation.credentials,
      operation.csrf,
      operation.cookieAttributes,
    ])
  const before = new Map(previous.operations.map((op) => [op.id, signatureOf(op)]))
  return new Set(
    current.operations.filter((op) => before.get(op.id) !== signatureOf(op)).map((op) => op.id),
  )
}

/** List decisions added, removed or changed since the preserved previous matrix. */
export function compareDecisions(previous: AccessMatrix, current: AccessMatrix): AccessChanges {
  const changed = scopeChanges(previous, current)
  const before = decisionsById(previous.decisions)
  const after = decisionsById(current.decisions)
  const changes: AccessChanges = {
    previousRevision: previous.revision,
    added: [],
    removed: [],
    changed: [],
  }
  for (const id of [...new Set([...before.keys(), ...after.keys()])].sort()) {
    const old = before.get(id)
    const now = after.get(id)
    if (!old) changes.added.push({ id, after: values(now ?? []), needsReview: false })
    else if (!now) changes.removed.push({ id, before: values(old), needsReview: true })
    else if (now.some((item) => changed.has(item.operation)))
      changes.changed.push({ ...modified(id, old, now), needsReview: true })
    else if (signature(old) !== signature(now)) changes.changed.push(modified(id, old, now))
  }
  return changes
}
