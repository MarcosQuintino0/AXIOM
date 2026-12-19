import { type Attribution, type MissionRecord, type StageRecord, stages } from './types.js'

const divergent = new Set(['fail', 'technical-failure'])
const judged = new Set(['judge-material', 'judge-decision'])

/** Exclude preparation and merge every other agent's stages for one attempt, in canonical order. */
function trace(records: MissionRecord[]): StageRecord[] {
  return records
    .filter((entry) => entry.role !== 'preparation')
    .flatMap((entry) => entry.stages)
    .sort((left, right) => stages.indexOf(left.stage) - stages.indexOf(right.stage))
}

function reasons(steps: StageRecord[], first: StageRecord, index: number): string[] {
  const found: string[] = []
  const before = steps.slice(0, index)
  const seen = new Set(before.map((step) => step.stage))
  const missing = stages.slice(0, stages.indexOf(first.stage)).some((name) => !seen.has(name))
  if (missing || before.some((step) => step.result === 'not-measured'))
    found.push('earlier-stage-unobserved')
  if (first.proof === null) found.push('missing-proof')
  if (first.result === 'technical-failure') found.push('technical-failure')
  if (judged.has(first.stage)) found.push('judge-only-divergence')
  return found
}

/**
 * Mark the first observable divergence and every later stage it may have affected.
 * The cause is reported as uncertain whenever an earlier stage was not observed or the
 * divergence lacks a proof reference.
 */
export function attribute(records: MissionRecord[]): Attribution {
  const steps = trace(records)
  const index = steps.findIndex((step) => divergent.has(step.result))
  const first = steps[index]
  if (!first) {
    const pending = steps.some((step) => step.result === 'not-measured')
    return { first: null, affected: [], uncertain: pending ? ['earlier-stage-unobserved'] : [] }
  }
  const affected = [...new Set(steps.slice(index + 1).map((step) => step.stage))].filter(
    (name) => name !== first.stage,
  )
  return { first: first.stage, affected, uncertain: reasons(steps, first, index) }
}
