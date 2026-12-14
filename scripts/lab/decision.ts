import { scores } from './comparison/metrics.js'
import { compareMatched, mismatch } from './comparison/pairs.js'
import { indexBatch, type IndexedBatch, type LabBatch } from './comparison/sample.js'

export type { LabBatch, LabObservation, LabTarget } from './comparison/sample.js'

const limits = { certified: false, discovery: 'not-assessed' } as const

function eligibility(batch: LabBatch, index: IndexedBatch, summary: ReturnType<typeof scores>) {
  if (index.issues.length) return 'incomplete'
  const controls = summary.bySkill.flatMap(({ goals }) =>
    index.scope === 'behavior'
      ? [goals.outputValid, goals.withinScope, goals.unsupportedCritical]
      : Object.values(goals),
  )
  if (controls.includes(false)) return 'blocked'
  if (batch.stage === 'development') return 'development-only'
  if (controls.includes(null) || summary.bySkill.some((row) => !row.behavior.total))
    return 'insufficient'
  return 'review-only'
}

function assessment(batch: LabBatch, index: IndexedBatch) {
  const { version, model, stage, protocol, sample } = batch
  const summary = scores(index)
  const complete = !index.issues.length
  return {
    ...limits,
    scope: index.scope,
    version,
    model,
    stage,
    protocol,
    sample,
    complete,
    issues: index.issues,
    ...summary,
    eligibility: eligibility(batch, index, summary),
  }
}

/** Evaluate the observed subset against the frozen sample without certifying a skill. */
export function evaluateBatch(batch: LabBatch) {
  return assessment(batch, indexBatch(batch))
}

/** Compare like-for-like observations only. A gain is descriptive, never an automatic promotion. */
export function compareBatches(baseline: LabBatch, candidate: LabBatch) {
  const left = indexBatch(baseline)
  const right = indexBatch(candidate)
  const reports = {
    ...limits,
    baseline: assessment(baseline, left),
    candidate: assessment(candidate, right),
  }
  const reason = mismatch(baseline, candidate, left, right)
  if (reason)
    return {
      ...reports,
      comparable: false,
      decision: 'inconclusive',
      changePp: null,
      reason,
      gains: [],
      losses: [],
      criticalLosses: [],
      maintained: [],
      persistentFailures: [],
      bySkill: [],
      byCapability: [],
      byKind: [],
    } as const
  return { ...reports, comparable: true, ...compareMatched(left, right) } as const
}
