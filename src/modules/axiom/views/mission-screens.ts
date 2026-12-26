/** Screens of the investigation centre of Mercado Demo, by the `view` of the address. */
import type { MissionReads } from '../missions/model.js'
import { missionGuide, missionQuestion, missionRaise } from './mission-asks.js'
import { evidenceTab } from './mission-evidence.js'
import { tabOf } from './mission-frame.js'
import { missionActivities, missionHome } from './mission-home.js'
import { missionKnowledge, missionRule } from './mission-knowledge.js'
import { impactTab, logTab, planTab } from './mission-plan.js'
import { missionNote, missionReport } from './mission-publish.js'
import { missionQueue, missionReports } from './mission-queue.js'
import { missionRetest } from './mission-retest.js'
import { runTab } from './mission-run.js'
import { isActive, type MissionProps, type MissionView, unavailable } from './mission-shared.js'
import { missionTeam, missionTicket } from './mission-ticket.js'
import { missionVerdict } from './mission-verdict.js'

export type { MissionProps, MissionView } from './mission-shared.js'

const tabViews = {
  run: runTab,
  impact: impactTab,
  plan: planTab,
  evidence: evidenceTab,
  log: logTab,
}

function mission(props: MissionProps) {
  const attempt = props.desk.attempt(props.id)
  if (!attempt) return unavailable('Investigação indisponível', 'missions', 'Investigações')
  return tabViews[tabOf(props.params)](props, attempt)
}

export const missionScreens: ReadonlyMap<string, MissionView> = new Map([
  ['home', missionHome],
  ['activities', missionActivities],
  ['ticket', missionTicket],
  ['mission-team', missionTeam],
  ['missions', missionQueue],
  ['mission', mission],
  ['mission-guide', missionGuide],
  ['mission-question', missionQuestion],
  ['mission-raise', missionRaise],
  ['mission-verdict', missionVerdict],
  ['reports', missionReports],
  ['mission-report', missionReport],
  ['mission-retest', missionRetest],
  ['mission-note', missionNote],
  ['knowledge', missionKnowledge],
  ['rule', missionRule],
])

const lists = new Set(['home', 'activities', 'missions'])

/** the attempt/queue screens which must refresh alone */
export function missionLive(desk: MissionReads, view: string, params: URLSearchParams): boolean {
  if (lists.has(view)) return desk.busy()
  if (view !== 'mission') return false
  const attempt = desk.attempt(params.get('id') ?? '')
  return !!attempt && isActive(attempt)
}
