import { compareText } from '../view.js'
import { cohortKey } from './cost-input.js'
import type {
  BenchmarkRequest,
  CohortReport,
  CohortRequest,
  LaboratoryReport,
  Purpose,
  QualificationView,
} from './model.js'

type State = CohortReport['status']
type Candidate = CohortReport['candidates'][number]

interface Entry {
  cohort: CohortRequest
  declared: boolean
  candidates: Candidate[]
}

function stateOf(purpose: Purpose, views: QualificationView[], profile: string): State {
  if (purpose === 'diagnostic') return 'pending'
  return views.find(({ candidate }) => candidate === profile)?.status ?? 'pending'
}

/** Candidate profiles of one laboratory, each under its product, runner and workers. */
function observed(lab: LaboratoryReport, purpose: Purpose) {
  const { runner, product } = lab
  if (!runner) return []
  return lab.performance.profiles
    .filter(({ id }) => id !== lab.reference)
    .map(({ id, workers }) => ({
      cohort: { product, runner, workers },
      candidate: {
        laboratory: lab.id,
        profile: id,
        status: stateOf(purpose, lab.qualification, id),
      },
    }))
}

/** One approved candidate is enough for a laboratory. One rejected laboratory rejects. */
function judge(candidates: Candidate[]): State {
  const byLab = new Map<string, State[]>()
  for (const { laboratory, status } of candidates)
    byLab.set(laboratory, [...(byLab.get(laboratory) ?? []), status])
  const states = [...byLab.values()].map((found): State => {
    if (found.includes('evidence-sufficient')) return 'evidence-sufficient'
    return found.every((state) => state === 'rejected') ? 'rejected' : 'pending'
  })
  if (states.includes('rejected')) return 'rejected'
  const complete = states.length > 0 && states.every((state) => state === 'evidence-sufficient')
  return complete ? 'evidence-sufficient' : 'pending'
}

function view(entry: Entry, purpose: Purpose): CohortReport {
  const status = judge(entry.candidates)
  const reasons: string[] = []
  if (!entry.candidates.length) reasons.push('cohort-without-measurements')
  else if (purpose === 'diagnostic') reasons.push('diagnostic-does-not-qualify')
  else if (status !== 'evidence-sufficient') reasons.push('cohort-' + status)
  return {
    ...entry.cohort,
    declared: entry.declared,
    status,
    reasons,
    candidates: entry.candidates,
  }
}

/**
 * Evaluate every declared and observed cohort on its own. Returns undefined when the request
 * has no cohort identity, which keeps the older report format.
 */
export function assessCohorts(
  request: BenchmarkRequest,
  laboratories: LaboratoryReport[],
): CohortReport[] | undefined {
  const entries = new Map<string, Entry>()
  for (const cohort of request.cohorts ?? [])
    entries.set(cohortKey(cohort), { cohort, declared: true, candidates: [] })
  for (const { cohort, candidate } of laboratories.flatMap((lab) =>
    observed(lab, request.purpose),
  )) {
    const key = cohortKey(cohort)
    const entry = entries.get(key) ?? { cohort, declared: false, candidates: [] }
    entry.candidates.push(candidate)
    entries.set(key, entry)
  }
  if (!entries.size) return undefined
  return [...entries]
    .sort(([left], [right]) => compareText(left, right))
    .map(([, entry]) => view(entry, request.purpose))
}
