import type { Reading } from '../../api/capture/runner/api-capture-model.js'
import { subjectKey } from '../../diagnostics/identity.js'
import type { AttemptEvidence, EvidenceRun, MaintenanceFinding, Requirement } from '../model.js'
import { readingsFor } from '../proof.js'

interface Count {
  label: string
  total: number
}

function labelKey({ criterion, subject, entity }: Reading) {
  return JSON.stringify([criterion, subjectKey(subject), entity?.alias ?? null])
}

function attemptCounts({ attempt, readings }: AttemptEvidence, declared: Requirement[]) {
  const own = declared.filter((item) => item.case === attempt.caseId)
  const counts = new Map<string, Count>()
  for (const reading of readings) {
    if (reading.outcome !== 'match') continue
    if (own.some((item) => readingsFor(item, [reading]).length)) continue
    const { criterion, subject } = reading
    const label = criterion + ' ' + subject.target + '.' + subject.field
    const key = labelKey(reading)
    counts.set(key, { label, total: (counts.get(key)?.total ?? 0) + 1 })
  }
  return counts
}

/** Keep what every passed attempt of one case confirmed, so that retries do not add up. */
function caseCounts(attempts: AttemptEvidence[], declared: Requirement[]) {
  const [first = new Map<string, Count>(), ...others] = attempts.map((item) =>
    attemptCounts(item, declared),
  )
  return [...first].map(([key, { label, total }]) => {
    const least = Math.min(total, ...others.map((counts) => counts.get(key)?.total ?? 0))
    return [key, { label, total: least }] as const
  })
}

function runCounts(run: EvidenceRun, declared: Requirement[]) {
  const passed = run.attempts.filter(({ terminal }) => terminal.kind === 'passed')
  const cases = new Set(passed.map(({ attempt }) => attempt.caseId))
  const counts = new Map<string, Count>()
  for (const id of cases) {
    const attempts = passed.filter(({ attempt }) => attempt.caseId === id)
    for (const [key, { label, total }] of caseCounts(attempts, declared))
      counts.set(key, { label, total: (counts.get(key)?.total ?? 0) + total })
  }
  return counts
}

/**
 * Report comparisons that no requirement declares and that the current run confirms fewer times
 * than the baseline run. The message carries labels only.
 */
export function undeclaredReductions(
  baseline: EvidenceRun,
  current: EvidenceRun,
  declared: Requirement[],
): MaintenanceFinding[] {
  const now = runCounts(current, declared)
  const reduced = [...runCounts(baseline, declared)]
    .filter(([key, { total }]) => total > (now.get(key)?.total ?? 0))
    .map(([, { label }]) => label)
  return [...new Set(reduced)].map((label) => ({
    severity: 'review',
    code: 'undeclared-proof-reduced',
    message: 'Há menos comparações sem requisito do que na referência: ' + label,
  }))
}
