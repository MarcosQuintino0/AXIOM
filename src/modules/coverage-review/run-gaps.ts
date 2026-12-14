import type { RunRecord } from '../../contracts/planning.js'
import { inspectPending, interruptedChecks } from '../../tools/browser.js'
import { type GapReporter, priority, type Schedule } from './gaps.js'
import type { CoverageSnapshot, EvidenceReader } from './snapshot.js'

type RunEvidence = ReturnType<EvidenceReader>

interface RunReview {
  runs: RunRecord[]
  cases: Schedule['cases']
  automatic: boolean
  view: CoverageSnapshot
  getEvidence: EvidenceReader
  flag: GapReporter
}

// A later replay of the same plan can reach a previously interrupted assertion.
function checkedByPlan(runs: RunRecord[], getEvidence: EvidenceReader) {
  const reachedByPlan = new Map<string, Set<number>>()
  for (const run of runs) {
    const evidence = getEvidence(run.id)
    const checked = reachedByPlan.get(evidence.signature) ?? new Set()
    for (const step of evidence.checked.keys()) checked.add(step)
    reachedByPlan.set(evidence.signature, checked)
  }

  return reachedByPlan
}

function pendingGaps(
  evidence: RunEvidence,
  previous: Set<number> | undefined,
  rank: number,
  flag: GapReporter,
) {
  const pending = evidence.unchecked.filter((step) => !previous?.has(step))
  if (pending.length) {
    const offline = inspectPending(evidence.plan, evidence.result).filter((row) =>
      pending.includes(row.step),
    )
    const hints = interruptedChecks(evidence.plan, evidence.result).filter((row) =>
      pending.includes(row.step),
    )
    const signals = [...offline.filter((row) => !row.pass), ...hints].map((row) => row.step)
    flag(
      'unreached-assertions',
      evidence.run.id,
      rank + (signals.length ? 18 : 10),
      signals.length
        ? 'Confira digest e isole a divergência em um novo plano com controle.'
        : 'Retome os passos em um plano independente que preserve as precondições.',
      { assertions: pending, ...(signals.length ? { signals } : {}) },
    )
  }
}

function executionGaps(run: RunRecord, rank: number, { view, automatic, flag }: RunReview) {
  if (['error', 'interrupted'].includes(run.status) || run.incompleteNetwork)
    flag(
      'blocked-experiment',
      run.id,
      rank + 8,
      'Identifique a etapa técnica que impediu a verificação antes de variar o comportamento do produto.',
    )
  const mappedEffect = run.probes?.some((probe) => ['passed', 'failed'].includes(probe.outcome))
  if (
    run.checked &&
    !mappedEffect &&
    !view.links.some((link) => link.run === run.id && link.checked.length)
  )
    flag(
      'unmapped-experiment',
      run.id,
      automatic ? 3 : rank + 5,
      'Consulte digest e vincule os passos pertinentes à regra e à hipótese já registradas.',
    )
}

function divergenceGap(
  run: RunRecord,
  rank: number,
  divergent: Set<string>,
  { runs, flag }: RunReview,
) {
  if (run.failureKey && !divergent.has(run.failureKey)) {
    divergent.add(run.failureKey)
    const matchingRuns = runs
      .filter((other) => other.failureKey === run.failureKey)
      .map((other) => other.id)
    if (matchingRuns.length > 1)
      flag(
        'repeated-divergence',
        run.id,
        rank + 5,
        'Confira a regra e a alternativa por uma observação independente antes de encaminhar a evidência.',
        { runs: matchingRuns },
      )
    else
      flag(
        'divergence-to-isolate',
        run.id,
        rank + 15,
        'Isole a condição mínima, tente refutar a explicação alternativa e avalie um replay seguro.',
        { runs: matchingRuns },
      )
  }
}

/** Process runs in recorded order so equally ranked gaps retain their original precedence. */
export function runGaps(review: RunReview) {
  const { runs, cases, getEvidence, flag } = review
  const divergent = new Set<string>()
  const reachedByPlan = checkedByPlan(runs, getEvidence)
  for (const run of runs) {
    const evidence = getEvidence(run.id)
    const rank = Math.max(
      10,
      ...cases
        .filter((risk) => run.risks?.includes(risk.id))
        .map((risk) => priority[risk.priority] * 10),
    )

    pendingGaps(evidence, reachedByPlan.get(evidence.signature), rank, flag)
    executionGaps(run, rank, review)
    divergenceGap(run, rank, divergent, review)
  }
}
