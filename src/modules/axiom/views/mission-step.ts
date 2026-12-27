/** History of one investigation: the team, the guidance and every recorded event. */
import { esc } from '../design/components.js'
import { disclosure, records } from '../design/v2-detail.js'
import { when } from '../format.js'
import type { AttemptView } from '../missions/model.js'
import { usesRealClient } from '../missions/team.js'
import { spent } from './mission-agents.js'
import {
  act,
  agentName,
  clock,
  duration,
  effortNames,
  isReal,
  type MissionProps,
  phaseNames,
} from './mission-shared.js'

/** Name, effort, active time and cost, from the records of the attempt. */
function summary(attempt: AttemptView) {
  const { roles, effort } = attempt.team
  const team = roles.map((role) => agentName(role, role.kind === 'executor')).join(', ')
  const simulationCost = usesRealClient(attempt.team) ? 'custo desconhecido' : 'sem custo'
  const cost = isReal(attempt)
    ? spent(
        (attempt.turns ?? []).reduce((total, turn) => total + turn.durationMs, 0),
        attempt.spentUsd,
      )
    : simulationCost
  return `<p class="v2-quiet">${esc(effortNames[effort])} · ${esc(team)}</p><p class="v2-quiet">Tempo ativo ${duration(attempt.usedMs)} · Agentes: ${esc(cost)}</p>`
}

/** Messages of the person and the phase in which the agents received each one. */
export function guidanceList(attempt: AttemptView) {
  if (!attempt.guidance.length) return ''
  const items = attempt.guidance.map(({ text, sent, received, phase }) => {
    const state = received
      ? `Recebida ${when(received)}${phase ? `, em ${phaseNames[phase]}` : ''}`
      : 'Entra na próxima etapa segura'
    return `<li><span class="v2-literal">${esc(text)}</span><small>Enviada ${esc(when(sent))} · ${esc(state)}</small></li>`
  })
  return `<ul class="v2-sent" aria-label="Orientações enviadas">${items.join('')}</ul>`
}

/** Rehearses the loss of the session. It belongs to the simulation only. */
function rehearsal(props: MissionProps, attempt: AttemptView) {
  if (attempt.status !== 'running' || isReal(attempt)) return ''
  return act(props, {
    op: 'mission-drop',
    id: attempt.id,
    label: 'Simular queda do executor',
    kind: 'quiet',
  })
}

/** Everything that was recorded, closed until the person asks for it. */
export const historyBlock = (props: MissionProps, attempt: AttemptView) =>
  disclosure(
    { id: 'history', label: 'Histórico da investigação', kind: 'log' },
    summary(attempt) +
      records(attempt.events.map((event) => ({ ...event, time: clock(event.time) }))) +
      rehearsal(props, attempt),
  )
