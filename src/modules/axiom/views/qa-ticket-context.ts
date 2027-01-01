/** Side of a ticket: what an investigator receives, the button and the investigations made. */
import { esc, href, mark, v2Link } from '../design/components.js'
import { block, line } from '../design/v2-detail.js'
import { when } from '../format.js'
import type { TicketDetails } from '../zoho/board-model.js'
import { countsOf, gapsOf } from '../zoho/ticket-context.js'
import { guardedForm, isOngoing, missingList, recordMark, runHref } from './investigate-parts.js'
import type { Props } from './props.js'

/** Quantities of the ticket beside those of its subitems, so that nobody adds them by mistake. */
export function investigatorContext(details: TicketDetails) {
  const { ticket, children } = countsOf(details)
  const row = (name: string, own: number, below: number) =>
    `<tr><th scope="row">${name}</th><td>${own}</td><td>${below}</td></tr>`
  const table = `<table class="v2-qa-counts"><thead><tr><td></td><th scope="col">Chamado</th><th scope="col">Subitens</th></tr></thead><tbody>${row('Comentários', ticket.comments, children.comments)}${row('Imagens', ticket.images, children.images)}${row('Anexos', ticket.attachments, children.attachments)}</tbody></table>`
  const open = children.openNonconformities
  const nonconformities = children.nonconformities
    ? `<p>${mark(open ? 'fail' : 'idle', open ? 'triangle-alert' : 'circle-check', `NC abertas: ${open} de ${children.nonconformities}`)}</p><p class="v2-fine">Aberta ou não pelo nome da situação no Zoho.</p>`
    : ''
  const gaps = gapsOf(details)
  const always = 'O histórico do Zoho pode trazer comentários parciais e omitir subitens.'
  const list = [...gaps, always].map((gap) => `<li>${esc(gap)}</li>`).join('')
  return block(
    { id: 'contexto', icon: 'notebook-text', title: 'Contexto do investigador' },
    table,
    `<p class="v2-fine">${children.total} ${children.total === 1 ? 'subitem lido' : 'subitens lidos'}.</p>`,
    nonconformities,
    `<h3>Lacunas</h3><ul>${list}</ul>`,
  )
}

const newestOf = ({ space, id }: Props) =>
  (space.investigations?.list() ?? []).filter(({ ticket }) => ticket?.id === id)

/** One click starts the investigation. While one works, the same place opens it. */
export function investigateAction(props: Props) {
  const { space, key, id } = props
  const { investigations } = space
  if (!investigations) return ''
  const working = newestOf(props).find(isOngoing)
  if (working)
    return v2Link({
      href: runHref(working.id),
      label: 'Ver andamento',
      icon: 'scan-search',
      kind: 'primary',
      compact: true,
    })
  return guardedForm(investigations.missing(), {
    csrf: key,
    op: 'investigate-ticket',
    id,
    label: 'Investigar',
    icon: 'scan-search',
    kind: 'primary',
    compact: true,
  })
}

/** What goes to the investigator, or what is still missing to have one. */
function readiness(missing: readonly string[], details: TicketDetails | undefined) {
  if (missing.length) return missingList(missing)
  const gaps = details && gapsOf(details).length
  const reading = details
    ? gaps
      ? 'O chamado foi lido com lacunas, que vão junto no pedido.'
      : 'Tudo o que foi lido do chamado vai no pedido.'
    : 'O chamado ainda não foi lido. A AXIOM lê antes de começar.'
  return `<p>${esc(reading)}</p><p>A AXIOM lê o código, sobe o sistema em uma cópia descartável, testa e escreve o parecer com as provas. Nada é alterado no produto nem no Zoho.</p>`
}

/** Side of the ticket about the investigation: its conditions and the ones already made. */
export function preparation(props: Props, details: TicketDetails | undefined) {
  const { space, id } = props
  const { investigations } = space
  if (!investigations) return ''
  const download = details
    ? v2Link({
        href: href('ticket-context', { id }),
        label: 'Baixar contexto',
        icon: 'arrow-down-to-line',
        kind: 'outline',
      })
    : ''
  const made = newestOf(props)
  const earlier = made.length
    ? `<h3>Investigações deste chamado</h3>${made.map((record) => line({ title: when(record.askedAt), lines: [], markHtml: recordMark(record), href: runHref(record.id) })).join('')}`
    : ''
  return block(
    { id: 'investigar', icon: 'scan-search', title: 'Investigar' },
    earlier,
    readiness(investigations.missing(), details),
    '<p class="v2-fine">Ao investigar, o texto do chamado e o código lido vão para o Claude, na sua conta. As imagens do chamado não vão.</p>',
    download,
  )
}
