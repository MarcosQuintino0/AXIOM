/** Investigações (the queue) and Pareceres (what already ended). */
import {
  badge,
  empty,
  esc,
  href,
  linkButton,
  pageHeader,
  rowArrow,
  table,
} from '../design/components.js'
import { plural, when } from '../format.js'
import type { AttemptStatus, AttemptSummary } from '../missions/model.js'
import {
  baseName,
  clientNames,
  isActive,
  type MissionProps,
  resultMark,
  situation,
} from './mission-shared.js'

const statusWords: [AttemptStatus, string, string][] = [
  ['running', 'executando', 'executando'],
  ['recovering', 'em recuperação', 'em recuperação'],
  ['queued', 'na fila', 'na fila'],
  ['paused', 'em pausa', 'em pausa'],
  ['ended', 'encerrada', 'encerradas'],
  ['cancelled', 'cancelada', 'canceladas'],
  ['error', 'com erro', 'com erro'],
]

function counts(attempts: AttemptSummary[]) {
  return statusWords
    .map(([status, one, many]) => {
      const total = attempts.filter((item) => item.status === status).length
      return total ? `${total} ${total === 1 ? one : many}` : ''
    })
    .filter(Boolean)
    .join(' · ')
}

const link = (view: string, attempt: AttemptSummary, label: string) =>
  `<a href="${esc(href(view, { id: attempt.id }))}">${esc(label)}</a>`

function waiting({ waitingFor, base }: AttemptSummary) {
  if (waitingFor === 'base') return `Aguarda o ${baseName(base)}`
  return 'Aguarda vaga'
}

/** The next thing the person can do or why nothing happens yet. */
function nextStep(attempt: AttemptSummary) {
  if (attempt.questionOpen && attempt.status !== 'ended')
    return link('mission-question', attempt, 'Responder dúvida')
  if (attempt.status === 'queued') return esc(waiting(attempt))
  if (attempt.status === 'ended') return link('mission-verdict', attempt, 'Ver parecer')
  return link('mission', attempt, 'Ver atividade')
}

const executor = ({ team }: AttemptSummary) =>
  clientNames[team.roles.find((role) => role.kind === 'executor')?.client ?? 'simulated']

const identity = (view: string, attempt: AttemptSummary) =>
  link(view, attempt, `#${attempt.ticketNumber} ${attempt.title}`)

function queueCells(attempt: AttemptSummary) {
  return [
    identity('mission', attempt),
    esc(executor(attempt)),
    badge('mission', attempt.status),
    resultMark(attempt),
    nextStep(attempt),
    rowArrow(),
  ]
}

function queueTable(attempts: AttemptSummary[]) {
  const columns = [
    { label: 'Chamado' },
    { label: 'Executor', optional: true },
    { label: 'Andamento' },
    { label: 'Resultado de QA' },
    { label: 'Próximo passo', optional: true },
    { label: 'Abrir', quiet: true },
  ]
  const rowsHtml = attempts.map(queueCells)
  return `<section class="panel">${table({ label: 'Investigações', columns, rowsHtml })}</section>`
}

const none = (title: string) =>
  empty({
    title,
    text: 'Comece por um chamado.',
    actionHtml: linkButton({ href: href('activities'), label: 'Ver chamados', kind: 'primary' }),
  })

/** Investigações: progress and QA result are separate facts. */
export function missionQueue({ desk }: MissionProps) {
  const attempts = desk.attempts()
  if (!attempts.length)
    return pageHeader({ title: 'Investigações' }) + none('Nenhuma investigação ainda')
  const first = attempts.find(isActive) ?? attempts[0]
  const open = first
    ? linkButton({
        href: href('mission', { id: first.id }),
        label: `Abrir #${first.ticketNumber}`,
        kind: 'primary',
      })
    : ''
  return (
    pageHeader({ title: 'Investigações', subtitle: counts(attempts), actionsHtml: open }) +
    queueTable(attempts) +
    '<p>O andamento da execução é independente do resultado de QA.</p>'
  )
}

function reportCells(attempt: AttemptSummary) {
  return [
    identity('mission-verdict', attempt),
    `${attempt.number}${attempt.kind === 'retest' ? ' · Reteste' : ''}`,
    esc(attempt.version),
    situation(attempt),
    esc(attempt.ended ? when(attempt.ended) : 'Sem horário'),
    rowArrow(),
  ]
}

/** Pareceres: the attempts that are over and how each one ended. */
export function missionReports({ desk }: MissionProps) {
  const over = desk
    .attempts()
    .filter((item) => ['ended', 'cancelled', 'error'].includes(item.status))
  if (!over.length) return pageHeader({ title: 'Pareceres' }) + none('Nenhum parecer ainda')
  const columns = [
    { label: 'Chamado' },
    { label: 'Tentativa', optional: true },
    { label: 'Versão', optional: true },
    { label: 'Resultado' },
    { label: 'Encerrada em', optional: true },
    { label: 'Abrir', quiet: true },
  ]
  return (
    pageHeader({
      title: 'Pareceres',
      subtitle: plural(over.length, 'investigação encerrada', 'investigações encerradas'),
    }) +
    `<section class="panel">${table({ label: 'Pareceres', columns, rowsHtml: over.map(reportCells) })}</section>`
  )
}
