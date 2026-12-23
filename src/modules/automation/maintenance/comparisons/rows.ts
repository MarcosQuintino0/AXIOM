import { attemptKey } from '../../diagnostics/identity.js'
import type { Requirement } from '../model.js'
import { compareText } from '../view.js'
import type { CaseIndex, Group } from './inventory.js'
import type { ComparisonOutcome, ComparisonRelation, ComparisonRow } from './model.js'

function attemptsOf(index: CaseIndex | undefined) {
  if (!index) return { planned: 0, executed: 0 }
  const ran = new Set(
    index.entries
      .filter(({ terminal }) => terminal.kind !== 'skipped')
      .map(({ attempt }) => attemptKey(attempt)),
  )
  const executed = [...index.planned].filter((key) => ran.has(key)).length
  return { planned: index.planned.size, executed }
}

/** A planned attempt that the run never reported counts as zero comparisons. */
function multiplicity(index: CaseIndex, group: Group) {
  const reported = new Set(index.entries.map(({ attempt }) => attemptKey(attempt)))
  const absent = [...index.planned].some((key) => !reported.has(key))
  let minimum = absent ? 0 : Infinity
  let maximum = 0
  for (const entry of index.entries) {
    const total = group.tallies.get(entry)?.total ?? 0
    minimum = Math.min(minimum, total)
    maximum = Math.max(maximum, total)
  }
  return { minimum: Number.isFinite(minimum) ? minimum : 0, maximum }
}

function outcomesOf(group: Group | undefined): Record<ComparisonOutcome, number> {
  const tallies = [...(group?.tallies.values() ?? [])]
  const count = (outcome: ComparisonOutcome) =>
    tallies.filter((tally) => tally.outcomes.has(outcome)).length
  return {
    match: count('match'),
    mismatch: count('mismatch'),
    'entity-mismatch': count('entity-mismatch'),
  }
}

function exceedsTimes(group: Group) {
  return [...group.tallies.values()].some((tally) =>
    [...tally.linked.values()].some(({ matches, asked }) => matches > asked),
  )
}

function relationOf(group: Group): ComparisonRelation {
  if (!group.requirements.size) return 'without-requirement'
  return group.unlinked || exceedsTimes(group) ? 'partially-declared' : 'declared'
}

/** The capture does not record the step of a reading, so only the requirements can tell it. */
function stepOf(requirements: Requirement[]): Pick<ComparisonRow, 'step' | 'stepReason'> {
  const [first, ...others] = new Set(requirements.map(({ step }) => step))
  if (!first) return { step: null, stepReason: 'no-linked-requirement' }
  if (others.length) return { step: null, stepReason: 'requirements-disagree' }
  return { step: first, stepReason: null }
}

/**
 * Describe one label of one case. `group` comes from the current run; a row that only the baseline
 * has receives its label from `fallback`.
 */
export function buildRow(
  index: CaseIndex | undefined,
  group: Group | undefined,
  fallback: Group,
): ComparisonRow {
  const requirements = [...(group?.requirements.values() ?? [])]
  return {
    ...fallback.label,
    case: fallback.case,
    attempts: attemptsOf(index),
    comparisons: index && group ? multiplicity(index, group) : { minimum: 0, maximum: 0 },
    attemptsWithOutcome: outcomesOf(group),
    expectationsVaried: (group?.expectations.size ?? 0) > 1,
    requirements: requirements.map(({ id }) => id).sort(compareText),
    ...stepOf(requirements),
    relation: group ? relationOf(group) : null,
    baseline: null,
  }
}
