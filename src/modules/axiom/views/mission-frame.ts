/** Header, controls, notices and tabs shared by the tabs of one investigation. */
import {
  badge,
  contextHeader,
  esc,
  href,
  linkButton,
  notice,
  tabs,
  textLink,
} from '../design/components.js'
import type { AttemptView } from '../missions/model.js'
import { act, baseName, isActive, isOpen, type MissionProps, ticketLink } from './mission-shared.js'

export type Tab = 'run' | 'impact' | 'plan' | 'evidence' | 'log'
const tabNames: [Tab, string][] = [
  ['run', 'Execução'],
  ['impact', 'Impacto'],
  ['plan', 'Plano de testes'],
  ['evidence', 'Evidências'],
  ['log', 'Atividade técnica'],
]

/** The tab of the address. Anything unknown opens the execution. */
export const tabOf = (params: URLSearchParams): Tab =>
  tabNames.find(([name]) => name === params.get('tab'))?.[0] ?? 'run'

const verdictLink = (attempt: AttemptView) =>
  linkButton({
    href: href('mission-verdict', { id: attempt.id }),
    label: 'Ver parecer',
    kind: 'primary',
  })

function controls(props: MissionProps, attempt: AttemptView) {
  if (!isOpen(attempt)) return attempt.status === 'ended' ? verdictLink(attempt) : ''
  const { id, wish } = attempt
  const paused = attempt.status === 'paused'
  const pause =
    isActive(attempt) && !wish ? act(props, { op: 'mission-pause', id, label: 'Pausar' }) : ''
  const resume = paused
    ? act(props, { op: 'mission-resume', id, label: 'Retomar investigação', kind: 'primary' })
    : ''
  const cancel =
    wish === 'cancel'
      ? ''
      : act(props, { op: 'mission-cancel', id, label: 'Cancelar investigação', kind: 'danger' })
  const guide = linkButton({
    href: href('mission-guide', { id }),
    label: 'Orientar agente',
    kind: paused ? 'secondary' : 'primary',
  })
  return pause + resume + cancel + guide
}

const answer = (attempt: AttemptView) =>
  attempt.questionOpen && isOpen(attempt)
    ? notice('warn', 'Só o cenário que depende da resposta espera. Os outros continuam.', {
        lead: attempt.question?.spec.title ?? 'Há uma dúvida sobre a regra.',
        icon: 'ask',
        actionHtml: textLink({
          href: href('mission-question', { id: attempt.id }),
          label: 'Ver dúvida',
          icon: 'arrow',
        }),
      })
    : ''

function queueNotice({ status, waitingFor, base }: AttemptView) {
  if (status !== 'queued') return ''
  const why =
    waitingFor === 'base'
      ? `Outra investigação está gravando no ${baseName(base)}.`
      : 'As sessões simultâneas estão ocupadas.'
  return notice('idle', why, { lead: 'Na fila.', icon: 'clock' })
}

function stateNotice(attempt: AttemptView) {
  if (attempt.wish === 'pause')
    return notice('warn', 'A operação atual termina e é registrada antes de parar.', {
      lead: 'Pausa pedida.',
      icon: 'pause',
    })
  if (attempt.wish === 'cancel')
    return notice('warn', 'A operação atual termina antes de cancelar.', {
      lead: 'Cancelamento pedido.',
    })
  if (attempt.status === 'recovering')
    return notice(
      'warn',
      'A AXIOM confere o que já aconteceu no laboratório antes de repetir qualquer operação.',
      { lead: 'Recuperando a execução.', icon: 'sync' },
    )
  if (attempt.status === 'paused')
    return notice('warn', 'O que foi registrado fica preservado e não será repetido.', {
      lead: 'Investigação em pausa.',
      icon: 'pause',
    })
  return queueNotice(attempt)
}

const reasons: Record<string, [string, string]> = {
  'environment-changed': [
    'O ambiente mudou.',
    'A versão foi instalada de novo no laboratório. A tentativa terminou sem conclusão completa.',
  ],
  'time-limit': ['Tempo limite atingido.', 'O que não foi verificado fica sem conclusão.'],
  cancelled: ['Investigação cancelada.', 'O que não foi verificado fica sem conclusão.'],
  error: ['A execução falhou.', 'Isso não é um resultado sobre o produto.'],
}

/** Why the attempt ended without a complete conclusion, when it did. */
export function reasonNotice({ reason }: AttemptView) {
  const found = reasons[reason]
  return found ? notice('warn', found[1], { lead: found[0] }) : ''
}

/** Title, context, controls, tabs and the notices that matter on every tab. */
export function frame(props: MissionProps, attempt: AttemptView, title: string, extra = '') {
  const current = tabOf(props.params)
  const items = tabNames.map(([name, label]) => ({
    label,
    href: href('mission', name === 'run' ? { id: attempt.id } : { id: attempt.id, tab: name }),
    current: name === current,
  }))
  const header = contextHeader({
    title,
    partsHtml: [
      ticketLink(attempt),
      esc(attempt.version),
      esc(baseName(attempt.base)),
      `Tentativa ${attempt.number}${attempt.kind === 'retest' ? ' · Reteste' : ''}`,
    ],
    actionsHtml: extra + controls(props, attempt),
  })
  const bar = `<div class="tabs-bar">${tabs('Partes da investigação', items)}${badge('mission', attempt.status)}</div>`
  return header + bar + answer(attempt) + stateNotice(attempt) + reasonNotice(attempt)
}
