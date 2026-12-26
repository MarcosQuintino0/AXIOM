/** Top of one investigation and the notices that change how to read it. */
import {
  backLink,
  crumbLink,
  href,
  notice,
  pageTitle,
  trail,
  v2Link,
} from '../design/components.js'
import { listAddress, placedHref, placeOf, withPlace } from '../list-place.js'
import type { AttemptSummary, AttemptView, TicketSource } from '../missions/model.js'
import { arrivalName, attemptsNav } from './mission-attempts.js'
import { modeName } from './mission-mode.js'
import { baseName, effortNames, isOpen, missionHref, type MissionProps } from './mission-shared.js'
import { noteLink, ticketLink } from './ticket-source.js'

function subtitle(
  attempt: AttemptView,
  source: TicketSource | undefined,
  all: AttemptSummary[] = [],
) {
  const { team, version, base, number, kind } = attempt
  const arrival = arrivalName(attempt, all)
  return [
    `${kind === 'retest' ? 'Reteste' : 'Investigação'} do chamado ${attempt.ticketNumber}`,
    `Versão ${version}`,
    baseName(base),
    ...(arrival ? [arrival] : []),
    ...(arrival || number > 1 ? [`Tentativa ${number}`] : []),
    source ? 'Zoho' : 'Zoho simulado',
    modeName(attempt),
    effortNames[team.effort],
  ].join(' · ')
}

/**
 * Links above the title, title and context of one investigation. With the props of the page it
 * also keeps the filters of the list, reads the source of the ticket and lists its attempts.
 */
export function frame(
  attempt: AttemptView,
  title: string,
  actionsHtml = '',
  props?: Pick<MissionProps, 'desk' | 'params'>,
) {
  const place = placeOf(props?.params ?? new URLSearchParams())
  const source = props?.desk.ticket(attempt.ticket)?.source
  const about = subtitle(attempt, source, props?.desk.attempts())
  const origin = attempt.origin
    ? crumbLink(withPlace(missionHref(attempt.origin), place), 'Investigação original', 'history')
    : ''
  const actions = `<div class="v2-row">${ticketLink(attempt.ticket, source)}${noteLink(attempt.ticket)}${actionsHtml}</div>`
  return (
    trail(backLink(listAddress('tickets', place), 'Investigações'), origin) +
    pageTitle({ title, subtitle: about, actionsHtml: actions }) +
    (props ? attemptsNav(props.desk.attempts(), attempt, place) : '')
  )
}

/** A page about one step of the investigation. The way back to it keeps the filters of the list. */
export function stepPage(
  { params }: Pick<MissionProps, 'params'>,
  attempt: AttemptSummary,
  { title, subtitle }: { title: string; subtitle: string },
  bodyHtml: string,
) {
  const links = trail(
    backLink(withPlace(missionHref(attempt.id), placeOf(params)), 'Investigação'),
    crumbLink(
      href('ticket', { id: attempt.ticket }),
      `Chamado ${attempt.ticketNumber}`,
      'clipboard-list',
    ),
  )
  return `<div class="v2-reader">${links}${pageTitle({ title, subtitle })}<div class="v2-stream">${bodyHtml}</div></div>`
}

function question(attempt: AttemptView, params: URLSearchParams) {
  if (!attempt.questionOpen || !isOpen(attempt)) return ''
  return notice('warn', 'Só o cenário que depende da resposta espera. Os outros continuam.', {
    lead: attempt.question?.spec.title ?? 'Há uma dúvida sobre a regra.',
    icon: 'ask',
    actionHtml: v2Link({
      href: placedHref(params, 'mission-question', { id: attempt.id }),
      label: 'Responder dúvida',
      kind: 'link',
    }),
  })
}

const reasons: Record<AttemptView['reason'], [string, string] | undefined> = {
  '': undefined,
  'environment-changed': [
    'O ambiente mudou.',
    'A versão foi instalada de novo no laboratório. A tentativa terminou sem conclusão completa.',
  ],
  'time-limit': ['Tempo limite atingido.', 'O que não foi verificado fica sem conclusão.'],
  cancelled: ['Investigação cancelada.', 'O que não foi verificado fica sem conclusão.'],
  error: ['A execução falhou.', 'Isso não é um resultado sobre o produto.'],
  'agent-failed': [
    'Um agente não entregou uma resposta válida.',
    'As provas registradas continuam disponíveis. Isso não é um resultado sobre o produto.',
  ],
  budget: [
    'O limite de custo foi atingido.',
    'As provas registradas continuam disponíveis. O que não foi verificado fica sem conclusão.',
  ],
}

/** Why the attempt ended without a complete conclusion, when it did. */
function reasonNotice({ reason }: AttemptView) {
  const found = reasons[reason]
  return found ? notice('warn', found[1], { lead: found[0] }) : ''
}

/** Everything that needs attention before the reading of the page. */
export const notices = (attempt: AttemptView, params = new URLSearchParams()) =>
  `<div class="v2-notices">${question(attempt, params)}${reasonNotice(attempt)}</div>`
