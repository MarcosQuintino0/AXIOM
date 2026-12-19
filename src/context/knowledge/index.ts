import { requireThat as check } from '../../core/shared/assertions.js'
import { manualSources, refresh } from './merge.js'
import { verifyDecisions } from './review.js'
import { commitSnapshot, latest, revoke, snapshots } from './snapshots.js'
import { type ProductStore, withStore } from './store.js'
import type { KnowledgeBatch, KnowledgeScope, KnowledgeView } from './types.js'
import { parseBatch, parseScope } from './validation.js'
import { authorizedView } from './view.js'

export { readKnowledgeExport, readKnowledgeScope } from './paths.js'
export type {
  KnowledgeBatch,
  KnowledgeConflict,
  KnowledgeDecision,
  KnowledgeGap,
  KnowledgeItem,
  KnowledgeKind,
  KnowledgeRecord,
  KnowledgeReview,
  KnowledgeScope,
  KnowledgeView,
} from './types.js'
export { parseScope } from './validation.js'

function current(store: ProductStore, scope: KnowledgeScope) {
  const head = latest(store, scope.version)
  const snapshot =
    head && head.asOf > scope.asOf ? snapshots(store, scope.version, scope.asOf).at(-1) : head
  return authorizedView(scope, snapshot, store.revoked)
}

/** Read only the requested product, version, effective day and explicit source grant. */
export function readKnowledge(root: string, scope: KnowledgeScope): KnowledgeView {
  const grant = parseScope(scope)
  return (
    withStore(root, grant, false, (store) => current(store, grant)) ??
    authorizedView(grant, undefined, new Set())
  )
}

/** Evaluate former revisions on their recorded dates under today's explicit grant and revocations. */
export function knowledgeHistory(root: string, scope: KnowledgeScope): KnowledgeView[] {
  const grant = parseScope(scope)
  return (
    withStore(root, grant, false, (store) =>
      snapshots(store, grant.version, grant.asOf).map((snapshot) =>
        authorizedView({ ...grant, asOf: snapshot.asOf }, snapshot, store.revoked),
      ),
    ) ?? []
  )
}

type ParsedBatch = ReturnType<typeof parseBatch>

function apply(store: ProductStore, grant: KnowledgeScope, changes: ParsedBatch) {
  revoke(store, changes.revoked)
  const edited = [
    ...changes.items.map((item) => item.source),
    ...changes.removed,
    ...changes.unavailable,
  ]
  if (!edited.length) return current(store, grant)
  check(
    edited.every((source) => !store.revoked.has(source)),
    'Revoked source cannot be restored by synchronization',
  )
  const prior = latest(store, grant.version)
  const next = refresh(grant, prior, changes)
  verifyDecisions(changes.items, { grant, prior, next, revoked: store.revoked })
  const saved = commitSnapshot(store, next, prior)
  return authorizedView(grant, saved, store.revoked)
}

function expectRevision(
  store: ProductStore,
  grant: KnowledgeScope,
  changes: ParsedBatch,
  expected: number,
) {
  const prior = latest(store, grant.version)
  const manual = manualSources(prior?.items ?? [])
  check(
    changes.items.every((item) => !manual.has(item.source)),
    'Cannot replace a manual source',
  )
  check((prior?.revision ?? 0) === expected, 'Knowledge revision changed. Preview again.')
}

/** Refresh complete sources or record explicit status transitions under a single product lock. */
export function ingestKnowledge(
  root: string,
  scope: KnowledgeScope,
  batch: KnowledgeBatch,
  expectedRevision?: number,
): KnowledgeView {
  const grant = parseScope(scope)
  const changes = parseBatch(grant, batch)
  const view = withStore(root, grant, true, (store) => {
    if (expectedRevision !== undefined) expectRevision(store, grant, changes, expectedRevision)
    return apply(store, grant, changes)
  })
  check(view, 'Unable to open the product store')
  return view
}

/**
 * Read the current view and write the batch planned from it in one write transaction,
 * so a concurrent writer cannot land between the read and the write.
 */
export function amendKnowledge(
  root: string,
  scope: KnowledgeScope,
  plan: (before: KnowledgeView) => KnowledgeBatch,
): { before: KnowledgeView; view: KnowledgeView } {
  const grant = parseScope(scope)
  const result = withStore(root, grant, true, (store) => {
    const before = current(store, grant)
    const changes = parseBatch(grant, plan(before))
    const touched = new Set([...changes.items.map((item) => item.source), ...changes.unavailable])
    const visible = new Set(before.items.map((item) => item.id))
    const prior = latest(store, grant.version)
    check(
      !prior?.items.some((item) => touched.has(item.source) && !visible.has(item.id)),
      'Cannot amend a source with hidden records',
    )
    const view = apply(store, grant, changes)
    return { before, view }
  })
  check(result, 'Unable to open the product store')
  return result
}
