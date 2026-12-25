import type { KnowledgeItem } from './types.js'

type Node = Pick<KnowledgeItem, 'kind' | 'derivedFrom' | 'review'>

/**
 * Direct parents that a review judges. An explicit target leaves the other parents as grounds.
 * Without it, every parent is judged. A target that is not a parent judges nothing, so callers
 * must treat the empty result of a refutation as ambiguous.
 */
export function judgedParents({ derivedFrom = [], review }: Node): readonly string[] {
  const target = review?.target
  return target === undefined ? derivedFrom : derivedFrom.filter((id) => id === target)
}

/** Parents that a record relies on. A refutation relies on its grounds, never on what it rejects. */
export function upheldParents(item: Node): readonly string[] {
  const { kind, derivedFrom = [], review } = item
  if (kind !== 'decision' || review?.verdict !== 'refuted') return derivedFrom
  const judged = new Set(judgedParents(item))
  return derivedFrom.filter((id) => !judged.has(id))
}

/** Refuting a confirmation reaches what it confirmed. Refuting any other record stops there. */
export function overturnedParents(item: Node): readonly string[] {
  const transfers = item.kind === 'decision' && item.review?.verdict !== 'refuted'
  return transfers ? judgedParents(item) : []
}
