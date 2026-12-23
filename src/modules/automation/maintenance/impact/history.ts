import type {
  EvidenceRun,
  MaintenanceContext,
  MaintenanceFinding,
  ProofState,
  Requirement,
} from '../model.js'
import { assessRequirement } from '../proof.js'
import type { ProtectedHistory } from '../reports.js'
import { compareText } from '../view.js'
import { removedProtections } from './protection.js'

type Alert = NonNullable<ProtectedHistory['alert']>

const ALERTS = {
  'lost-proof': {
    severity: 'blocker',
    code: 'protected-regression-lost',
    message: 'A regressão protegida já foi comprovada e a última execução não a comprova',
  },
  'in-doubt': {
    severity: 'review',
    code: 'protected-regression-in-doubt',
    message: 'A prova da regressão protegida ficou duvidosa ou falhou na última execução',
  },
  'never-proven': {
    severity: 'review',
    code: 'protected-regression-never-proven',
    message: 'Nenhuma execução informada comprova a regressão protegida',
  },
} as const satisfies Record<Alert, Pick<MaintenanceFinding, 'severity' | 'code' | 'message'>>

/** Include the current run last even if it was omitted or listed earlier. */
function runs({ request, evidence, current }: MaintenanceContext) {
  const earlier = request.history
    .flatMap((id) => evidence.get(id) ?? [])
    .filter(({ id }) => id !== current?.id)
  return current ? [...earlier, current] : earlier
}

/** A current run of another delivery or test revision is a doubt: neither proof nor loss. */
function stateOf(requirement: Requirement, run: EvidenceRun, current: boolean): ProofState {
  if (current && run.freshness === 'other-revision') return 'doubtful'
  return assessRequirement(requirement, run).state
}

function alertOf(states: ProofState[]): ProtectedHistory['alert'] {
  const latest = states.at(-1)
  if (!latest) return null
  if (!states.includes('proven')) return 'never-proven'
  if (latest === 'proven') return null
  return latest === 'missing' || latest === 'not-executed' ? 'lost-proof' : 'in-doubt'
}

function historyOf(context: MaintenanceContext, requirement: Requirement, protects: string) {
  const entries = runs(context).map((run) => ({
    evidence: run.id,
    delivery: run.batch.delivery,
    testRevision: run.batch.scope.testRevision,
    state: stateOf(requirement, run, run.id === context.current?.id),
  }))
  const states = entries.map(({ state }) => state)
  // A current run that cannot be credited must not soften a loss that the history already shows.
  const stale = context.current?.freshness === 'other-revision'
  const lost = stale && alertOf(states.slice(0, -1)) === 'lost-proof'
  const alert = lost ? 'lost-proof' : alertOf(states)
  return { requirement: requirement.id, protects, rule: requirement.rule, entries, alert }
}

/** Follow every protected regression through the declared runs, oldest first. */
export function protectedHistory(context: MaintenanceContext) {
  const history = context.requirements.requirements
    .flatMap((item) => (item.protects ? [historyOf(context, item, item.protects)] : []))
    .sort((left, right) => compareText(left.requirement, right.requirement))
  const alerts = history.flatMap(({ alert, requirement, rule }): MaintenanceFinding[] =>
    alert ? [{ ...ALERTS[alert], rule, requirement }] : [],
  )
  return { history, findings: [...alerts, ...removedProtections(context)] }
}
