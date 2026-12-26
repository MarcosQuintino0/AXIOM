/** Execution tab: phases, what is happening now, the team and the guidance. */
import {
  badge,
  esc,
  figures,
  href,
  panel,
  phaseList,
  segments,
  split,
  stack,
  textLink,
  twoLines,
} from '../design/components.js'
import { plural, when } from '../format.js'
import { type AttemptView, type Phase, phases, type Role } from '../missions/model.js'
import { usesRealClient } from '../missions/team.js'
import { frame } from './mission-frame.js'
import {
  act,
  agentDetail,
  agentName,
  duration,
  effortNames,
  isOpen,
  type MissionProps,
  phaseNames,
} from './mission-shared.js'
import { stepPanel } from './mission-step.js'

const reviewNames = {
  none: 'Sem revisor',
  pending: 'Revisão pendente',
  confirmed: 'Confirmada pelo revisor',
  diverged: 'O revisor discordou',
} as const

/** How the independent review stands, in words. */
export const reviewText = ({ review }: { review: keyof typeof reviewNames }) => reviewNames[review]

const reviewed = ({ team }: AttemptView) => team.roles.some((role) => role.kind === 'reviewer')

function phaseState(attempt: AttemptView, phase: Phase) {
  if (isOpen(attempt) && phase === attempt.phase) return 'now' as const
  return attempt.done.includes(phase) ? ('done' as const) : ('next' as const)
}

function phaseItems(attempt: AttemptView, selected: Phase | undefined) {
  return phases
    .filter((phase) => phase !== 'review' || reviewed(attempt) || attempt.done.includes(phase))
    .map((phase) => {
      const state = phaseState(attempt, phase)
      return {
        label: phaseNames[phase],
        state,
        href: state === 'done' ? href('mission', { id: attempt.id, step: phase }) : undefined,
        selected: phase === selected,
      }
    })
}

function now(attempt: AttemptView) {
  const { total, passed, failed, unknown } = attempt.counts
  const done = passed + failed + unknown
  const words = `${done} de ${plural(total, 'cenário concluído', 'cenários concluídos')}`
  const analysis = attempt.cases.filter((item) => item.status === 'analysis').length
  const results = attempt.cases.some((item) => item.results.length)
  return panel(
    'Agora',
    stack(
      `<h3>${esc(attempt.events.at(-1)?.text ?? 'Aguardando o primeiro registro')}</h3>`,
      segments(done, total, words),
      `<p>${esc(words)}${analysis ? ` · ${plural(analysis, 'falha em análise', 'falhas em análise')}` : ''}</p>`,
      figures([
        {
          name: 'Tempo usado',
          value: `${duration(attempt.usedMs)} de ${attempt.team.limitMinutes} min`,
        },
        {
          name: 'Custo',
          value: usesRealClient(attempt.team) ? 'Custo indisponível' : 'Custo zero na simulação',
        },
        { name: 'Revisão', value: reviewText(attempt) },
      ]),
      results
        ? `<div>${textLink({ href: href('mission', { id: attempt.id, tab: 'evidence' }), label: 'Ver evidência', icon: 'arrow' })}</div>`
        : '',
    ),
    `<small>${effortNames[attempt.team.effort]}</small>`,
  )
}

function agent(attempt: AttemptView, role: Role) {
  const numbered = attempt.team.roles.filter((item) => item.kind === role.kind).length > 1
  const advice = attempt.advice.filter(
    (item) => item.role.kind === role.kind && item.role.number === role.number,
  )
  const suggestions = advice
    .map(
      (item) =>
        `<div class="row"><b>Sugestão</b>${badge('advice', item.state)}<small>${esc(phaseNames[item.phase])}</small></div>${item.text ? `<p class="recorded">${esc(item.text)}</p>` : ''}`,
    )
    .join('')
  return `<div class="stack">${twoLines(esc(agentName(role, numbered)), agentDetail(role.client, role.kind))}${suggestions}</div>`
}

const team = (attempt: AttemptView) =>
  panel('Equipe', attempt.team.roles.map((role) => agent(attempt, role)).join('<hr>'))

function guidance(attempt: AttemptView) {
  if (!attempt.guidance.length) return ''
  const items = attempt.guidance.map((item) => {
    const received = item.received
      ? `Recebida ${when(item.received)}${item.phase ? `, em ${phaseNames[item.phase]}` : ''}`
      : 'Ainda não recebida'
    return `<div class="stack"><p class="recorded">${esc(item.text)}</p><small>Enviada ${esc(when(item.sent))} · ${esc(received)}</small></div>`
  })
  return panel('Orientações', items.join('<hr>'))
}

function drop(props: MissionProps, attempt: AttemptView) {
  if (attempt.status !== 'running') return ''
  const button = act(props, {
    op: 'mission-drop',
    id: attempt.id,
    label: 'Simular queda do executor',
    kind: 'quiet',
  })
  return `<div class="row">${button}<small>Ensaia a perda da sessão: a AXIOM confere o que já aconteceu antes de continuar.</small></div>`
}

/** Execução: the phases on one side and the selected one, or the current work, on the other. */
export function runTab(props: MissionProps, attempt: AttemptView) {
  const selected = attempt.done.find((phase) => phase === props.params.get('step'))
  const list = panel(
    'Etapas',
    phaseList(phaseItems(attempt, selected)),
    `<small>${duration(attempt.usedMs)}</small>`,
  )
  const main = selected ? stepPanel(props, attempt, selected) : now(attempt)
  return (
    frame(props, attempt, attempt.title) +
    split(main + team(attempt) + guidance(attempt), list) +
    drop(props, attempt)
  )
}
