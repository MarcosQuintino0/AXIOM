/** One investigation: what is happening while it works, then the opinion with its evidence. */
import {
  backLink,
  blank,
  crumbLink,
  esc,
  href,
  notice,
  pageTitle,
  trail,
  v2Form,
} from '../design/components.js'
import { band, block, disclosure, part, records } from '../design/v2-detail.js'
import { when } from '../format.js'
import type { Investigations } from '../investigate/desk.js'
import type { DeskRecord, ProgressLine } from '../investigate/desk-files.js'
import type { Workspace } from '../workspace.js'
import { isOngoing, stateName, titleOf } from './investigate-parts.js'
import { opinion } from './investigate-report.js'
import { clock, duration } from './mission-shared.js'
import type { Props } from './props.js'

type Reading = NonNullable<ReturnType<Investigations['read']>>

const back = () => backLink(href('investigate'), 'Investigações')

function heading({ queue }: Workspace, record: DeskRecord) {
  const { ticket, askedAt } = record
  const source =
    ticket && queue?.ticket(ticket.id)
      ? crumbLink(href('ticket', { id: ticket.id }), `Chamado ${ticket.code}`, 'clipboard-list')
      : ''
  return (
    trail(back(), source) +
    pageTitle({ title: titleOf(record), subtitle: `Pedida: ${when(askedAt)}` })
  )
}

/** Recorded lines, each one with how long after the beginning it happened. */
function progressList(lines: readonly ProgressLine[], from: string) {
  const since = (at: string) => duration(Math.max(0, Date.parse(at) - Date.parse(from)))
  return records(lines.map(({ at, text }) => ({ time: clock(at), source: since(at), text })))
}

const requestText = (record: DeskRecord) =>
  disclosure(
    { id: 'pedido', label: 'O pedido, como foi enviado', kind: 'log' },
    `<p class="v2-literal">${esc(record.request)}</p>`,
  )

const currentText = ({ record: { state }, progress }: Reading) => {
  if (state === 'waiting') return 'Esperando a investigação atual terminar'
  if (state === 'stopping') return 'Desligando o sistema que estava no ar'
  return progress.at(-1)?.text ?? 'Preparando'
}

/** What is happening now. The page follows on its own. */
function ongoing({ key }: Props, reading: Reading) {
  const { record, progress } = reading
  const { id, state } = record
  const cancel =
    state === 'stopping'
      ? ''
      : v2Form({
          csrf: key,
          op: 'investigate-cancel',
          id,
          label: 'Cancelar',
          icon: 'circle-stop',
          kind: 'outline',
        })
  const now = band({
    position: stateName(state),
    text: currentText(reading),
    working: state !== 'waiting',
    icon: state === 'waiting' ? 'clock' : 'loader-circle',
    done: 0,
    total: 0,
    actionsHtml: cancel,
  })
  const lines = block(
    { id: 'andamento', icon: 'list-checks', title: 'Andamento' },
    progressList(progress, record.startedAt ?? record.askedAt),
    '<p class="v2-quiet">Você pode sair desta página. A investigação continua enquanto a AXIOM estiver aberta.</p>',
  )
  return `${part('agora', now)}<div class="v2-stream">${part('linhas', lines)}${requestText(record)}</div>`
}

function endingOf({ state, problem }: DeskRecord) {
  if (state === 'cancelled') return notice('idle', 'Cancelada antes do parecer.', { icon: 'dash' })
  if (state === 'interrupted')
    return notice('warn', 'A AXIOM foi fechada antes do parecer.', { icon: 'pause' })
  if (state === 'failed')
    return notice('fail', problem ?? 'Motivo desconhecido.', { lead: 'Parou com erro.' })
  return notice('warn', 'O arquivo do parecer está incompleto e não pode ser mostrado.')
}

/** The request again, from the beginning. The record of this one stays as it is. */
const again = ({ key }: Props, { id }: DeskRecord, kind: 'primary' | 'outline') =>
  v2Form({
    csrf: key,
    op: 'investigate-again',
    id,
    label: 'Investigar de novo',
    icon: 'rotate-ccw',
    kind,
  })

function ended(props: Props, { record, progress, report }: Reading) {
  const lines = disclosure(
    { id: 'andamento', label: 'Andamento', kind: 'log' },
    progressList(progress, record.startedAt ?? record.askedAt),
  )
  if (report)
    return `<div class="v2-stream">${opinion(record.id, report)}${lines}${requestText(record)}<div class="v2-foot">${again(props, record, 'outline')}</div></div>`
  return `<div class="v2-notices">${endingOf(record)}</div><div class="v2-stream">${lines}${requestText(record)}<div class="v2-foot">${again(props, record, 'primary')}</div></div>`
}

/** Progress or opinion of one investigation of this product. */
export function investigationRun(props: Props) {
  const reading = props.space.investigations?.read(props.id)
  if (!reading)
    return `<div class="v2-wide">${trail(back())}${pageTitle({ title: 'Investigação não encontrada' })}${blank({ icon: 'scan-search', title: 'Ela não pertence a este produto ou a pasta foi apagada.' })}</div>`
  const body = isOngoing(reading.record) ? ongoing(props, reading) : ended(props, reading)
  return `<div class="v2-wide v2-investigate">${heading(props.space, reading.record)}${body}</div>`
}
