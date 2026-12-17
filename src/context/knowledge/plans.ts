import { requireThat as check } from '../../core/shared/assertions.js'
import { digest } from '../../core/shared/hash.js'
import { storeLocation } from './paths.js'
import {
  ensurePlanTable,
  findPlan,
  hasPlanTable,
  insertPlan,
  isDigest,
  plansFor,
  receiptOf,
} from './plan-store.js'
import { latest } from './snapshots.js'
import { type ProductStore, withStore } from './store.js'
import type { KnowledgeRecord, KnowledgeScope, KnowledgeView } from './types.js'
import { identifier, object, parseScope, text } from './validation.js'
import { authorizedView } from './view.js'

/** One approved criterion decision of one exact delivery, as seen by one named session. */
export interface PlanTarget {
  deliveryHash: string
  session: string
  missionHash: string
  criterion: string
  revision: string
  item: string
  decision: string
  ruleDigest: string
  decisionDigest: string
  knowledgeRevision: number
}

/** An operator-granted handoff of one planned risk from a producer session. */
export interface PlanEvent extends PlanTarget {
  actor: string
  risk: string
  riskDigest: string
}

/** The stable receipt of a recorded handoff. */
export interface PlanReceipt {
  key: string
  receipt: string
  recordedAt: string
}

/** A recorded handoff listed for the current decision, without any private detail. */
export interface PlanEntry extends PlanReceipt {
  risk: string
  riskDigest: string
}

const targetKeys = [
  'deliveryHash',
  'session',
  'missionHash',
  'criterion',
  'revision',
  'item',
  'decision',
  'ruleDigest',
  'decisionDigest',
  'knowledgeRevision',
]

function digestField(raw: Record<string, unknown>, name: string) {
  const value = raw[name]
  check(isDigest(value), 'Invalid plan digest')
  return value
}

function idField(raw: Record<string, unknown>, name: string) {
  const value = raw[name]
  check(identifier(value), 'Invalid plan identifier')
  return value
}

function targetFields(raw: Record<string, unknown>): PlanTarget {
  const { knowledgeRevision } = raw
  check(
    typeof knowledgeRevision === 'number' &&
      Number.isSafeInteger(knowledgeRevision) &&
      knowledgeRevision > 0,
    'Invalid knowledge revision',
  )
  return {
    deliveryHash: digestField(raw, 'deliveryHash'),
    session: text(raw.session, 500),
    missionHash: digestField(raw, 'missionHash'),
    criterion: text(raw.criterion, 500),
    revision: text(raw.revision, 500),
    item: idField(raw, 'item'),
    decision: idField(raw, 'decision'),
    ruleDigest: digestField(raw, 'ruleDigest'),
    decisionDigest: digestField(raw, 'decisionDigest'),
    knowledgeRevision,
  }
}

function parseTarget(value: unknown) {
  return targetFields(object(value, targetKeys))
}

function parseEvent(value: unknown): PlanEvent {
  const raw = object(value, [...targetKeys, 'actor', 'risk', 'riskDigest'])
  return {
    ...targetFields(raw),
    actor: idField(raw, 'actor'),
    risk: idField(raw, 'risk'),
    riskDigest: digestField(raw, 'riskDigest'),
  }
}

function hashOf(parts: unknown[]) {
  return digest(JSON.stringify(parts))
}

function deliveryParts(owner: string, version: string, target: PlanTarget) {
  const { deliveryHash, session, missionHash, criterion, revision } = target
  return [owner, version, deliveryHash, session, missionHash, criterion, revision]
}

/** Stable identity of one risk handoff, independent of the knowledge head. */
function planKey(owner: string, version: string, target: PlanTarget, risk: string) {
  return hashOf(['qa-plan-key', 1, ...deliveryParts(owner, version, target), risk])
}

/** Index of the handoffs bound to the current rule and decision contents. */
function targetHash(owner: string, version: string, target: PlanTarget) {
  const { item, decision, ruleDigest, decisionDigest } = target
  const parts = deliveryParts(owner, version, target)
  return hashOf(['qa-plan-target', 1, ...parts, item, decision, ruleDigest, decisionDigest])
}

function payloadHash(event: PlanEvent) {
  const { actor, riskDigest, item, decision, ruleDigest, decisionDigest } = event
  const content = [item, decision, ruleDigest, decisionDigest]
  return hashOf(['qa-plan-payload', 1, actor, riskDigest, ...content])
}

function currentView(store: ProductStore, grant: KnowledgeScope) {
  const head = latest(store, grant.version)
  check(!head || head.asOf <= grant.asOf, 'Historical scope cannot hand off plans')
  return authorizedView(grant, head, store.revoked)
}

function isCurrent(
  record: KnowledgeRecord | undefined,
  kind: 'rule' | 'decision',
  hash: string,
): record is KnowledgeRecord {
  return record?.kind === kind && !record.stale && record.digest === hash
}

function confirms(records: Map<string, KnowledgeRecord>, decision: KnowledgeRecord, rule: string) {
  const { review, derivedFrom } = decision
  if (review?.verdict !== 'confirmed' || !derivedFrom?.includes(rule)) return false
  return review.references.every(({ id, digest: hash }) => {
    const cited = records.get(id)
    return cited !== undefined && cited.digest === hash && !cited.stale
  })
}

function disputed(view: KnowledgeView, rule: KnowledgeRecord, decision: KnowledgeRecord) {
  const cited = decision.review?.references.map(({ id }) => id) ?? []
  const affected = new Set([rule.id, decision.id, ...cited])
  if (view.conflicts.some(({ ids }) => ids.some((id) => affected.has(id)))) return true
  return view.items.some(
    (item) =>
      item.kind === 'decision' &&
      !item.stale &&
      item.review?.verdict === 'refuted' &&
      item.review.references.some(({ id, digest: hash }) => id === rule.id && hash === rule.digest),
  )
}

/** Fail closed unless the target is the exact, current, confirmed and undisputed decision. */
function requireApproval(view: KnowledgeView, target: PlanTarget) {
  check(view.revision > 0, 'Knowledge store is not initialized')
  check(view.revision === target.knowledgeRevision, 'Knowledge revision changed. Query again.')
  const records = new Map(view.items.map((item) => [item.id, item]))
  const rule = records.get(target.item)
  const decision = records.get(target.decision)
  check(
    isCurrent(rule, 'rule', target.ruleDigest) &&
      isCurrent(decision, 'decision', target.decisionDigest),
    'Plan target is not a current approved decision',
  )
  const cited = decision.review?.references.some(
    ({ id, digest: hash }) => id === rule.id && hash === rule.digest,
  )
  check(cited && confirms(records, decision, rule.id), 'Decision does not confirm the rule')
  check(!disputed(view, rule, decision), 'Plan target is disputed')
}

function utcDay(now: Date) {
  check(Number.isFinite(now.getTime()), 'Invalid clock')
  return now.toISOString().slice(0, 10)
}

interface Pending {
  owner: string
  grant: KnowledgeScope
  event: PlanEvent
  key: string
  target: string
  payload: string
}

function pending(owner: string, grant: KnowledgeScope, event: PlanEvent): Pending {
  return {
    owner,
    grant,
    event,
    key: planKey(owner, grant.version, event, event.risk),
    target: targetHash(owner, grant.version, event),
    payload: payloadHash(event),
  }
}

/** A preview pins the grant, the knowledge revision and the calendar day. */
function previewToken(plan: Pending, revision: number, now: Date) {
  const { owner, grant, key, target, payload } = plan
  return hashOf(['qa-plan-preview', 1, owner, grant, revision, utcDay(now), key, target, payload])
}

/** Return the identical stored handoff, or reject a different payload under the same key. */
function existing(store: ProductStore, plan: Pending) {
  if (!hasPlanTable(store.db)) return undefined
  const prior = findPlan(store.db, store.owner, plan.key)
  if (!prior) return undefined
  check(
    prior.payload === plan.payload &&
      prior.target === plan.target &&
      prior.risk === plan.event.risk &&
      prior.riskDigest === plan.event.riskDigest,
    'Plan conflicts with a recorded handoff',
  )
  return prior
}

function approvedPlan(store: ProductStore, grant: KnowledgeScope, event: PlanEvent) {
  const view = currentView(store, grant)
  requireApproval(view, event)
  return { plan: pending(store.owner, grant, event), revision: view.revision }
}

/**
 * Validate one handoff against the current approved decision without writing anything.
 * Returns the token that `recordPlan` requires on the same day and knowledge revision.
 */
export function previewPlan(
  root: string,
  scope: KnowledgeScope,
  event: PlanEvent,
  now: Date = new Date(),
): string {
  const grant = parseScope(scope)
  const parsed = parseEvent(event)
  const token = withStore(root, grant, false, (store) => {
    const { plan, revision } = approvedPlan(store, grant, parsed)
    existing(store, plan)
    return previewToken(plan, revision, now)
  })
  check(token, 'Knowledge store is not initialized')
  return token
}

function commit(store: ProductStore, plan: Pending, now: Date): PlanReceipt {
  ensurePlanTable(store.db)
  const prior = existing(store, plan)
  if (prior) return { key: prior.key, receipt: prior.receipt, recordedAt: prior.recordedAt }
  const { key, target, payload, event } = plan
  const row = {
    key,
    target,
    rule: event.ruleDigest,
    decision: event.decisionDigest,
    risk: event.risk,
    riskDigest: event.riskDigest,
    payload,
    receipt: receiptOf(key, payload),
    recordedAt: now.toISOString(),
  }
  insertPlan(store.db, store.owner, row)
  return { key, receipt: row.receipt, recordedAt: row.recordedAt }
}

/**
 * Record one previewed handoff after revalidating the token and the approved view in the
 * same product transaction. An identical handoff returns its original receipt.
 */
export function recordPlan(
  root: string,
  scope: KnowledgeScope,
  event: PlanEvent,
  {
    token,
    now = new Date(),
    verifySource,
  }: { token: string; now?: Date; verifySource?: () => void },
): PlanReceipt {
  const grant = parseScope(scope)
  const parsed = parseEvent(event)
  check(isDigest(token), 'Invalid plan token')
  check(storeLocation(root, grant, false).exists, 'Knowledge store is not initialized')
  const receipt = withStore(root, grant, true, (store) => {
    const { plan, revision } = approvedPlan(store, grant, parsed)
    check(previewToken(plan, revision, now) === token, 'Plan preview changed. Preview again.')
    const saved = commit(store, plan, now)
    verifySource?.()
    return saved
  })
  check(receipt, 'Knowledge store is not initialized')
  return receipt
}

/** List the handoffs of the current approved decision for one exact target, read-only. */
export function readPlans(root: string, scope: KnowledgeScope, target: PlanTarget): PlanEntry[] {
  const grant = parseScope(scope)
  const parsed = parseTarget(target)
  const entries = withStore(root, grant, false, (store) => {
    requireApproval(currentView(store, grant), parsed)
    if (!hasPlanTable(store.db)) return []
    const { owner } = store
    return plansFor(store.db, owner, targetHash(owner, grant.version, parsed)).map((row) => {
      check(
        row.key === planKey(owner, grant.version, parsed, row.risk) &&
          row.rule === parsed.ruleDigest &&
          row.decision === parsed.decisionDigest,
        'Inconsistent plan record',
      )
      const { key, receipt, recordedAt, risk, riskDigest } = row
      return { key, receipt, recordedAt, risk, riskDigest }
    })
  })
  check(entries, 'Knowledge store is not initialized')
  // The key includes the risk, so each risk appears at most once per target.
  return entries.sort((left, right) => (left.risk < right.risk ? -1 : 1))
}
