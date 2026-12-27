/** Side of a ticket: what an investigator would receive and what is still missing to run one. */
import { esc, href, lucide, mark, v2Link } from '../design/components.js'
import { block } from '../design/v2-detail.js'
import type { Workspace } from '../workspace.js'
import type { QueueTicket, TicketDetails } from '../zoho/board-model.js'
import { countsOf, gapsOf } from '../zoho/ticket-context.js'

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

const line = (ready: boolean, text: string) =>
  `<li class="tone-${ready ? 'pass' : 'warn'}">${lucide(ready ? 'circle-check' : 'circle-help', 17)}<span>${esc(text)}</span></li>`

/** Says exactly what exists. No model is called and no result is made up here. */
export function preparation(
  { product }: Workspace,
  { id }: QueueTicket,
  details: TicketDetails | undefined,
) {
  const suites = product?.repositories.filter((item) => item.role === 'tests' && item.folder) ?? []
  const complete = details && !gapsOf(details).length
  const lines = [
    line(
      Boolean(complete),
      details
        ? complete
          ? 'Contexto do chamado preparado'
          : 'Contexto preparado, com lacunas'
        : 'Contexto ainda não lido',
    ),
    line(
      Boolean(product?.base),
      product?.base ? 'Laboratório local cadastrado' : 'Sem laboratório local cadastrado',
    ),
    line(
      suites.length > 0,
      suites.length ? 'Repositório de testes com pasta local' : 'Sem testes com pasta local',
    ),
  ]
  const download = details
    ? v2Link({
        href: href('ticket-context', { id }),
        label: 'Baixar contexto',
        icon: 'arrow-down-to-line',
        kind: 'outline',
      })
    : ''
  return block(
    { id: 'investigar', icon: 'scan-search', title: 'Investigar' },
    `<ul class="v2-qa-ready">${lines.join('')}</ul>`,
    '<p>A AXIOM prepara o contexto deste chamado, mas ainda não executa a investigação de chamados reais por esta tela. Nenhum teste foi feito.</p>',
    '<p class="v2-fine">O arquivo fica neste computador e traz os textos completos do Zoho. Nada foi enviado a um modelo.</p>',
    download,
  )
}
