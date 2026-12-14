import { requireThat as check } from '../../core/shared/assertions.js'
import { fingerprint } from './merge.js'
import type {
  KnowledgeItem,
  KnowledgeRecord,
  KnowledgeReview,
  KnowledgeScope,
  Snapshot,
} from './types.js'
import { authorizedView } from './view.js'

function eligible(grant: KnowledgeScope, snapshot: Snapshot, revoked: Set<string>) {
  const view = authorizedView(grant, snapshot, revoked)
  return new Map(view.items.filter((item) => !item.stale).map((item) => [item.id, item]))
}

interface ReviewContext {
  grant: KnowledgeScope
  prior: Snapshot | undefined
  next: Snapshot
  revoked: Set<string>
}

interface Support {
  before: Map<string, KnowledgeRecord>
  after: Map<string, KnowledgeRecord>
}

/** A derived summary can keep the same text even when one of its original sources changes. */
function verifySupport(parents: string[], review: KnowledgeReview, support: Support) {
  const expected = new Map(review.references.map((entry) => [entry.id, entry.digest]))
  const required = new Set(parents)
  // Iterating the growing set visits each transitive parent exactly once.
  for (const id of required) {
    const prior = support.before.get(id)
    const current = support.after.get(id)
    check(
      prior && current && prior.digest === current.digest && expected.get(id) === prior.digest,
      'Review needs the unchanged, active, authorized citation graph',
    )
    for (const ancestor of prior.derivedFrom ?? []) required.add(ancestor)
  }
  check(required.size === expected.size, 'Unrelated review citations')
}

/** Verify decisions inside the same product transaction, before publishing any new revision. */
export function verifyDecisions(items: KnowledgeItem[], context: ReviewContext) {
  const decisions = items.filter((item) => item.kind === 'decision')
  if (!decisions.length) return
  const { grant, prior, next, revoked } = context
  check(prior, 'A decision requires previously published evidence')
  const existing = new Map(prior.items.map((item) => [item.id, fingerprint(item)]))
  const support = { before: eligible(grant, prior, revoked), after: eligible(grant, next, revoked) }
  for (const item of decisions) {
    const { review, derivedFrom } = item
    check(review && derivedFrom, 'Incomplete decision')
    if (existing.get(item.id) !== fingerprint(item)) {
      check(
        review.revision === prior.revision && review.reviewedOn === grant.asOf,
        'Review must match the current revision and date',
      )
    }
    verifySupport(derivedFrom, review, support)
  }
}
