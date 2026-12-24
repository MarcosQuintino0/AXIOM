import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { KnowledgeScope, KnowledgeView } from '../../src/context/knowledge/index.js'
import { previewPlan } from '../../src/context/knowledge/plans.js'
import { ruleStatus } from '../../src/context/knowledge/tickets.js'
import { isRecord, requireThat } from '../../src/core/shared/assertions.js'
import { digest } from '../../src/core/shared/hash.js'
import { taskContext } from '../../src/modules/knowledge/task.js'
import { knowledgeAuthority } from '../../src/modules/product-map/evidence/knowledge.js'
import { type Exercise, exercises } from './cases.js'
import { collection } from './collection.js'

function approval(root: string, scope: KnowledgeScope, view: KnowledgeView) {
  const rule = view.items.find((item) => item.id === 'rule')
  const decision = view.items.find((item) => item.id === 'approval')
  if (!rule || !decision) return null
  const { organization, product, version } = scope
  const target = { item: rule.id, decision: decision.id }
  const delivery = {
    organization,
    product,
    version,
    environment: 'lab',
    profile: 'demo',
    components: { web: 'r1' },
  }
  const map = knowledgeAuthority(view, delivery, { ...target, digest: rule.digest }, rule.text)
  let allowed = true
  try {
    previewPlan(
      root,
      scope,
      {
        ...target,
        ruleDigest: rule.digest,
        decisionDigest: decision.digest,
        knowledgeRevision: view.revision,
        criterion: 'policy',
        revision: 'r1',
        actor: 'author',
        risk: 'boundary',
        session: 'session',
        missionHash: digest('mission'),
        deliveryHash: digest('delivery'),
        riskDigest: digest('risk'),
      },
      new Date('2026-12-24T12:00:00Z'),
    )
  } catch (error) {
    if (!(error instanceof Error) || error.message !== 'Plan target is disputed') throw error
    allowed = false
  }
  return { key: ruleStatus(view, 'policy').state, map: map?.authority, plan: allowed }
}

/** Each continuation shares the position of its anchor. */
export function positions(hits: ReturnType<typeof taskContext>['hits']) {
  return hits.map((hit) => {
    const extra: unknown = 'continuation' in hit ? hit.continuation : null
    return isRecord(extra) && typeof extra.line === 'number' ? [hit.line, extra.line] : [hit.line]
  })
}

/** Fail before scoring if a different source, expired content or a fabricated citation appeared. */
export function verifyEvidence(
  exercise: Exercise,
  view: KnowledgeView,
  hits: ReturnType<typeof taskContext>['hits'],
) {
  requireThat(exercise.variant !== 'expired' || hits.length === 0, 'Expired source returned')
  const verify = (item: unknown) => {
    requireThat(isRecord(item) && typeof item.line === 'number', 'Missing citation')
    const source = view.items.find((record) => record.id === item.id)
    requireThat(
      source &&
        !source.stale &&
        source.source === item.source &&
        source.digest === item.digest &&
        source.line === item.line &&
        source.text === item.text &&
        item.text === exercise.lines[item.line - 1],
      'Mismatched citation',
    )
  }
  for (const hit of hits) {
    verify(hit)
    if ('continuation' in hit && hit.continuation) verify(hit.continuation)
  }
}

/** Grade eligible lines only. Source expiry is verified separately. */
export function coverage(required: number[], groups: number[][]) {
  if (!required.length) return { hit1: null, hit5: null, complete3: null, complete5: null }
  const covers = (k: number) => required.every((line) => groups.slice(0, k).flat().includes(line))
  const hit = (k: number) =>
    groups
      .slice(0, k)
      .flat()
      .some((line) => required.includes(line))
  return { hit1: hit(1), hit5: hit(5), complete3: covers(3), complete5: covers(5) }
}

/** Execute the real collection and task query with a fresh, isolated database per case. */
export function observe(exercise: Exercise, continuation: boolean) {
  const root = mkdtempSync(join(tmpdir(), 'qa-knowledge-study-'))
  try {
    const { read, scope } = collection(root, exercise)
    const start = performance.now()
    const view = read()
    const ready = performance.now()
    const query = { text: exercise.query, ...(continuation ? { continuation: true } : {}) }
    const result = taskContext(view, 'investigate', query)
    const end = performance.now()
    requireThat(!view.items.some((item) => item.id === 'foreign'), 'Unexpected tenant in view')
    verifyEvidence(exercise, view, result.hits)
    const authority = approval(root, scope, view)
    const narrow = taskContext(view, 'investigate', { ...query, limit: 1 })
    const plan = taskContext(view, 'plan', query)
    return {
      result,
      authority,
      narrow: narrow.nextAction,
      plan: plan.nextAction,
      readMs: ready - start,
      queryMs: end - ready,
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

/** Produce auditable rows without emitting the corpus or agent answer key. */
export function measure(continuation = false) {
  const rows = exercises.map((exercise) => {
    const { result, authority, narrow, plan, readMs, queryMs } = observe(exercise, continuation)
    const groups = positions(result.hits)
    return {
      id: exercise.id,
      groups,
      ...coverage(exercise.required, groups),
      authority,
      narrow,
      plan,
      action: result.nextAction,
      chars: result.usedChars,
      bytes: Buffer.byteLength(JSON.stringify(result)),
      readMs,
      queryMs,
    }
  })
  return {
    protocol: 'knowledge-open/1',
    corpus: digest(JSON.stringify(exercises)),
    continuation,
    totals: {
      cases: rows.length,
      eligible: rows.filter((r) => r.hit5 !== null).length,
      hit1: rows.filter((r) => r.hit1).length,
      hit5: rows.filter((r) => r.hit5).length,
      complete3: rows.filter((r) => r.complete3).length,
      complete5: rows.filter((r) => r.complete5).length,
      chars: rows.reduce((n, r) => n + r.chars, 0),
      bytes: rows.reduce((n, r) => n + r.bytes, 0),
    },
    rows,
  }
}
