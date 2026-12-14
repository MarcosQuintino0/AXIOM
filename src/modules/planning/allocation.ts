import type { BudgetRemaining, Risk, RunRecord } from '../../contracts/planning.js'
import { requireThat as check } from '../../core/shared/assertions.js'
import { explicitRiskLinks } from './risk-evidence.js'

const score = { high: 3, medium: 2, low: 1 }

function linkedByRun(runs: RunRecord[]) {
  return new Map(
    runs.map((run) => {
      const links = explicitRiskLinks(run)
      return [
        run.id,
        new Set(
          links.length || run.riskChecks
            ? links.map((link) => link.risk)
            : run.risks?.length === 1
              ? run.risks
              : [],
        ),
      ]
    }),
  )
}

/** Identify the risk IDs with at least one failed behavioral assertion. */
function divergedRisks(runs: RunRecord[]) {
  return new Set(
    runs.flatMap((run) =>
      (run.riskEvidence ?? []).filter((item) => item.outcome === 'failed').map((item) => item.risk),
    ),
  )
}

/** Associate attempts and evidence with their own risk and distinguish repeated failures. */
export function summarizeRisks(risks: Risk[], runs: RunRecord[]) {
  const linkedRisks = linkedByRun(runs)
  const diverged = divergedRisks(runs)
  const cases = risks.map((candidate) => {
    const attempts = runs.filter((run) => run.risks?.includes(candidate.id))
    const linkedRuns = attempts
      .filter((run) => linkedRisks.get(run.id)?.has(candidate.id))
      .map((run) => run.id)
    const observed = attempts.filter((run) => ['failed', 'passed'].includes(run.status))
    const evidence = attempts.flatMap((run) =>
      (run.riskEvidence ?? [])
        .filter((item) => item.risk === candidate.id)
        .map(({ risk: _risk, ...item }) => ({ run: run.id, ...item })),
    )
    const failed = evidence.filter((item) => item.outcome === 'failed')
    let status: 'open' | 'observed' | 'blocked' | 'divergence' | 'repeated' | 'checked' = 'open'
    if (failed.length)
      status =
        failed.length > 1 && new Set(failed.map((item) => item.failureKey)).size === 1
          ? 'repeated'
          : 'divergence'
    else if (evidence.length) status = 'checked'
    else if (attempts.length) status = observed.length ? 'observed' : 'blocked'
    const triggered = candidate.after.filter((id) => diverged.has(id))
    const weight = score[candidate.priority] * 10 + (triggered.length ? 20 : 0)
    const action = {
      open: 'Variar uma condição e conferir uma regra independente',
      observed: 'Adicionar uma asserção verificável',
      blocked: 'Corrigir a preparação ou procurar outra via autorizada',
      divergence: 'Isolar a divergência e refutar a alternativa',
      repeated: 'Encaminhar as evidências para revisão',
      checked: 'Registrar os limites da amostra',
    }[status]
    return {
      ...candidate,
      status,
      action,
      triggered,
      weight,
      runs: attempts.map((run) => run.id),
      linkedRuns,
      evidence,
    }
  })
  return { cases, diverged }
}

type ScheduledRisk = ReturnType<typeof summarizeRisks>['cases'][number]

/** Resolve ties by evidence count and then original planning order. */
export function pendingRisks(cases: ScheduledRisk[]) {
  return cases
    .filter(
      (candidate) =>
        !['checked', 'repeated'].includes(candidate.status) && candidate.linkedRuns.length < 3,
    )
    .sort((a, b) => b.weight - a.weight || a.linkedRuns.length - b.linkedRuns.length)
}

function createLanes(laneCount: number, left: BudgetRemaining) {
  return Array.from({ length: laneCount }, (_, i) => {
    const quota = (v: number) => Math.floor(v / laneCount) + (i < v % laneCount ? 1 : 0)
    const areas: string[] = [],
      risks: string[] = []
    return {
      role: i ? 'specialist-' + i : 'lead',
      areas,
      risks,
      runs: quota(left.runs),
      steps: quota(left.steps),
      tokens: left.tokens == null ? null : quota(left.tokens),
    }
  })
}

/** Assign pending work by area while sharing the remaining run, step and token budgets. */
export function assignLanes(pending: ScheduledRisk[], left: BudgetRemaining, limit: number) {
  const groups = [
    ...new Set(
      pending
        .filter((candidate) => candidate.priority === 'high' || candidate.triggered.length)
        .map((candidate) => candidate.area),
    ),
  ]
  if (!groups.length && pending[0]) groups.push(pending[0].area)
  check(Number.isSafeInteger(limit) && limit > 0 && limit <= 16, 'Limite de agentes inválido')
  const laneCount = left.stop
    ? 0
    : Math.min(
        limit,
        groups.length,
        Math.max(1, Math.floor(left.runs / 3)),
        Math.max(1, Math.floor(left.steps / 12)),
      )
  const lanes = createLanes(laneCount, left)
  if (laneCount)
    for (const candidate of pending) {
      const index = groups.indexOf(candidate.area)
      const lane = lanes[index < 0 ? 0 : index % laneCount]
      if (!lane) continue
      lane.risks.push(candidate.id)
      if (!lane.areas.includes(candidate.area)) lane.areas.push(candidate.area)
    }
  return lanes
}
