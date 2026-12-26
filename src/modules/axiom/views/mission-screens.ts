/** Screens of the investigation centre of Mercado Demo, by the `view` of the address. */
import type { FailureLab } from '../failure-lab/lab.js'
import type { MissionReads } from '../missions/model.js'
import { missionDelivery } from './delivery.js'
import { missionGuide, missionQuestion, missionRaise } from './mission-asks.js'
import { scenarioPage } from './mission-evidence.js'
import { failureOpen, missionFailure } from './mission-failure.js'
import { missionActivities, missionHome } from './mission-home.js'
import { missionKnowledge, missionRule } from './mission-knowledge.js'
import { comparePlans } from './mission-plan.js'
import { missionReport } from './mission-publish.js'
import { missionQueue } from './mission-queue.js'
import { readableAttempt } from './mission-records.js'
import { missionRetest } from './mission-retest.js'
import { runPage } from './mission-run.js'
import {
  isActive,
  isOpen,
  type MissionProps,
  type MissionView,
  unavailable,
} from './mission-shared.js'
import { missionTeam, missionTicket } from './mission-ticket.js'
import { resultPage } from './mission-verdict.js'
import { missionProof } from './proof.js'

export type { MissionView } from './mission-shared.js'

/** One page for the whole investigation. Older addresses with another tab open it too. */
function mission(props: MissionProps) {
  const { params } = props
  const current = props.desk.attempt(props.id)
  if (!current) return unavailable('Investigação indisponível', 'missions', 'Investigações')
  const attempt = isOpen(current)
    ? current
    : readableAttempt(current, props.space.options.desk?.proofs)
  if (params.get('tab') === 'evidence') return scenarioPage(props, attempt)
  const first = attempt.plans[0]
  const last = attempt.plans.at(-1)
  if (params.get('compare') === '1' && first && last && first !== last)
    return comparePlans(attempt, first, last)
  return isOpen(attempt) ? runPage(props, attempt) : resultPage(props, attempt)
}

export const missionScreens: ReadonlyMap<string, MissionView> = new Map([
  ['home', missionHome],
  ['activities', missionActivities],
  ['ticket', missionTicket],
  ['mission-team', missionTeam],
  ['missions', missionQueue],
  ['mission', mission],
  ['failure', missionFailure],
  ['mission-proof', missionProof],
  ['mission-delivery', missionDelivery],
  ['mission-guide', missionGuide],
  ['mission-question', missionQuestion],
  ['mission-raise', missionRaise],
  // The result belongs to the investigation. These addresses existed before that.
  ['mission-verdict', mission],
  ['reports', missionQueue],
  ['mission-report', missionReport],
  ['mission-retest', missionRetest],
  ['knowledge', missionKnowledge],
  ['rule', missionRule],
])

const lists = new Set(['home', 'activities', 'missions', 'reports'])

/** Whether the screen changes without the person and must refresh alone. */
export function missionLive(
  desk: MissionReads,
  view: string,
  params: URLSearchParams,
  failures?: Pick<FailureLab, 'busy' | 'investigation'>,
): boolean {
  if (lists.has(view)) return desk.busy() || !!failures?.busy()
  const id = params.get('id') ?? ''
  if (view === 'failure') {
    const investigation = failures?.investigation(id)
    return !!investigation && failureOpen(investigation)
  }
  if (view !== 'mission' && view !== 'mission-verdict') return false
  const attempt = desk.attempt(id)
  return !!attempt && isActive(attempt)
}
