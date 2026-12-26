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
import type { AttemptSummary, AttemptView } from '../missions/model.js'
import { modeName } from './mission-mode.js'
import { baseName, effortNames, isOpen, missionHref } from './mission-shared.js'

function subtitle(attempt: AttemptView) {
  const { team, version, base, number, kind } = attempt
  const again = number > 1 ? [`Tentativa ${number}`] : []
  return [
    'Zoho simulado',
    modeName(attempt),
    effortNames[team.effort],
    `Versão ${version}`,
    baseName(base),
    ...again,
    ...(kind === 'retest' ? ['Reteste'] : []),
  ].join(' · ')
}

/** Links above the title, title and context of one investigation. */
export function frame(attempt: AttemptView, title: string, actionsHtml = '') {
  const origin = attempt.origin
    ? crumbLink(missionHref(attempt.origin), 'Investigação original', 'history')
    : ''
  return (
    trail(
      backLink(href('missions'), 'Investigações'),
      crumbLink(
        href('ticket', { id: attempt.ticket }),
        `Chamado ${attempt.ticketNumber}`,
        'clipboard-list',
      ),
      origin,
    ) + pageTitle({ title, subtitle: subtitle(attempt), actionsHtml })
  )
}

/** A page about one step of the investigation, with the way back to it. */
export function stepPage(
  attempt: AttemptSummary,
  { title, subtitle }: { title: string; subtitle: string },
  bodyHtml: string,
) {
  const links = trail(
    backLink(missionHref(attempt.id), 'Investigação'),
    crumbLink(
      href('ticket', { id: attempt.ticket }),
      `Chamado ${attempt.ticketNumber}`,
      'clipboard-list',
    ),
  )
  return `<div class="v2-reader">${links}${pageTitle({ title, subtitle })}<div class="v2-stream">${bodyHtml}</div></div>`
}

function question(attempt: AttemptView) {
  if (!attempt.questionOpen || !isOpen(attempt)) return ''
  return notice('warn', 'Só o cenário que depende da resposta espera. Os outros continuam.', {
    lead: attempt.question?.spec.title ?? 'Há uma dúvida sobre a regra.',
    icon: 'ask',
    actionHtml: v2Link({
      href: href('mission-question', { id: attempt.id }),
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
export const notices = (attempt: AttemptView) =>
  `<div class="v2-notices">${question(attempt)}${reasonNotice(attempt)}</div>`
