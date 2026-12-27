/** One ticket of the QA queue in a whole page, with everything that was read about it. */
import {
  backLink,
  blank,
  crumbLink,
  esc,
  href,
  mark,
  notice,
  pageTitle,
  trail,
  v2Link,
} from '../design/components.js'
import { block, disclosure } from '../design/v2-detail.js'
import { plural, when } from '../format.js'
import type {
  Attachment,
  Comment,
  ItemRecord,
  QueueTicket,
  TicketDetails,
} from '../zoho/board-model.js'
import { isNonconformity, looksEnded } from '../zoho/board-model.js'
import type { DetailView } from '../zoho/qa-queue.js'
import type { Props } from './props.js'
import { codeLink, owner, titleTags, typeTag } from './qa-parts.js'
import { rereadTicket } from './qa-queue.js'
import { investigatorContext, preparation } from './qa-ticket-context.js'
import { sourceLink } from './ticket-source.js'
import { zohoGallery } from './zoho-gallery.js'

const longText = 900

/** A long text starts with its beginning. Opening it shows the whole text in its place. */
function longLiteral(id: string, text: string) {
  const literal = (content: string) => `<p class="v2-literal">${esc(content)}</p>`
  if (text.length <= longText) return literal(text)
  const start = text.slice(0, longText - 200).replace(/\s+\S*$/, '')
  return `<div class="v2-qa-long">${disclosure({ id, label: 'Descrição completa', kind: 'more' }, literal(text))}<div class="v2-qa-start">${literal(`${start}…`)}</div></div>`
}

function description({ id, description: text, images }: ItemRecord) {
  const inside = images.length
    ? `<p class="v2-fine">${plural(images.length, 'imagem', 'imagens')} no texto.</p>`
    : ''
  if (!text) return '<p>Sem descrição no Zoho.</p>' + inside
  return longLiteral(`descricao-${id}`, text) + inside
}

function comments(items: readonly Comment[]) {
  if (!items.length) return '<p>Nenhum comentário na leitura do histórico.</p>'
  const one = ({ author, date, text }: Comment) =>
    `<li><div><strong>${esc(author)}</strong><small>${date ? `<time datetime="${esc(date)}">${esc(when(date))}</time>` : 'Data não informada'}</small></div><p class="v2-literal">${esc(text)}</p></li>`
  return `<ul class="v2-qa-comments">${items.map(one).join('')}</ul>`
}

function files(items: readonly Attachment[]) {
  const one = ({ name, image, size }: Attachment) =>
    `<li><strong>${esc(name)}</strong><small>${image ? 'Imagem' : 'Arquivo'}${size && ` · ${esc(size)}`}</small></li>`
  return `<ul class="v2-qa-files">${items.map(one).join('')}</ul>`
}

/** Files grouped by the item that holds them. */
function attachments(details: TicketDetails) {
  const groups = [details, ...details.children].filter((item) => item.attachments.length)
  if (!groups.length) return '<p>Nenhum anexo na leitura.</p>'
  const lists = groups.map(
    (item) =>
      `<h3>${item === details ? 'Deste chamado' : `Do subitem ${esc(item.code)}`}</h3>${files(item.attachments)}`,
  )
  return `${lists.join('')}<p class="v2-fine">Para ver outros formatos e arquivos dos subitens, abra o item no Zoho.</p>`
}

function childSummary(child: ItemRecord) {
  const state = looksEnded(child)
    ? mark('idle', 'circle-check', child.status.name)
    : mark(isNonconformity(child) ? 'fail' : 'warn', 'circle-dot', child.status.name)
  return `<summary><span class="v2-qa-child"><strong>${esc(child.code)} · ${esc(child.title)}</strong><span class="v2-qa-tags">${titleTags(child, true)}${typeTag(child)}</span><small>${plural(child.comments.length, 'comentário', 'comentários')} · ${plural(child.attachments.length, 'anexo', 'anexos')}</small></span>${state}</summary>`
}

function childItem(child: ItemRecord) {
  const gaps = child.gaps.map((gap) => notice('warn', gap)).join('')
  return `<details id="subitem-${esc(child.id)}" class="v2-qa-sub">${childSummary(child)}<div class="stack"><div class="v2-row">${codeLink(child)}${owner(child)}</div>${gaps}${description(child)}<h4>Comentários</h4>${comments(child.comments)}</div></details>`
}

/** Open nonconformities first, then the closed ones, then the other subitems. */
function orderedChildren(children: readonly ItemRecord[]) {
  const rank = (child: ItemRecord) => {
    if (!isNonconformity(child)) return looksEnded(child) ? 3 : 2
    return looksEnded(child) ? 1 : 0
  }
  return children.toSorted((a, b) => rank(a) - rank(b) || a.number - b.number)
}

function subitems({ children }: TicketDetails) {
  if (!children.length) return '<p>Nenhum subitem na leitura do histórico.</p>'
  const ordered = orderedChildren(children)
  const group = (title: string, items: ItemRecord[]) =>
    items.length ? `<h3>${title} (${items.length})</h3>${items.map(childItem).join('')}` : ''
  return (
    group('Não conformidades', ordered.filter(isNonconformity)) +
    group(
      'Outros subitens',
      ordered.filter((child) => !isNonconformity(child)),
    )
  )
}

/** The connection does not read releases, so an old name is never shown as the current version. */
function releases({ releases: count, pastVersion }: TicketDetails) {
  const now =
    count === undefined
      ? 'Não informada pelo Zoho'
      : count
        ? `${plural(count, 'liberação associada', 'liberações associadas')}, sem o nome`
        : 'Nenhuma liberação associada'
  const past = pastVersion
    ? `. No histórico: ${pastVersion.name}${pastVersion.date ? ` (${when(pastVersion.date)})` : ''}, que pode não ser a atual`
    : ''
  return now + past
}

function facts(
  ticket: QueueTicket,
  details: TicketDetails | undefined,
  versions: readonly string[],
) {
  const version = versions.join(', ') || (details ? releases(details) : 'Ainda não lida')
  const fact = (name: string, html: string) => `<div><dt>${name}</dt><dd>${html}</dd></div>`
  return `<dl class="v2-qa-facts">${fact('Coluna', esc(ticket.status.name))}${fact('Tipo de item', typeTag(ticket))}${fact('Liberação', esc(version))}${fact('Responsável', owner(ticket))}</dl>`
}

function content(details: TicketDetails, galleryHtml: string) {
  const total = (count: number) => `<span class="v2-count">${count}</span>`
  const all = [details, ...details.children].reduce((sum, it) => sum + it.attachments.length, 0)
  return (
    block(
      { id: 'descricao', icon: 'clipboard-list', title: 'Descrição' },
      description(details) + galleryHtml,
    ) +
    block(
      {
        id: 'subitens',
        icon: 'list-tree',
        title: 'Subitens',
        asideHtml: total(details.children.length),
      },
      subitems(details),
    ) +
    block(
      {
        id: 'comentarios',
        icon: 'messages-square',
        title: 'Comentários do chamado',
        asideHtml: total(details.comments.length),
      },
      comments(details.comments),
    ) +
    block(
      { id: 'anexos', icon: 'paperclip', title: 'Imagens e anexos', asideHtml: total(all) },
      attachments(details),
    )
  )
}

function pending(busy: boolean, problem: string | undefined) {
  if (busy)
    return blank({
      icon: 'loader-circle',
      title: 'Lendo o chamado no Zoho',
      text: 'Descrição, comentários e subitens aparecem aqui assim que a leitura terminar.',
    })
  return blank({
    icon: 'triangle-alert',
    title: 'Chamado sem leitura completa',
    text: problem ?? 'Use Atualizar chamado para ler a descrição e os comentários.',
  })
}

const originOf = (url: string) =>
  sourceLink(url ? { url, origins: ['https://sprints.zoho.com'] } : undefined)

/** Way back, marks, title and what the person must know before reading. */
function heading(
  { key, id }: Props,
  { product, listed }: { product: string; listed: boolean },
  view: DetailView,
  ticket: QueueTicket,
) {
  const { details, problem } = view
  const top = trail(
    backLink(href('home') + '#fila-qa', 'Fila de QA'),
    crumbLink(href('mission-note', { id }), 'Criar Release Note', 'scroll-text'),
    listed ? rereadTicket(key, product, id) : '',
  )
  const title = pageTitle({
    title: ticket.title,
    subtitle: details ? `Lido: ${when(details.readAt)}` : 'Leitura em andamento',
    actionsHtml: `<div class="v2-row">${originOf(ticket.url)}${v2Link({ href: '#investigar', label: 'Investigar', icon: 'scan-search', kind: 'primary', compact: true })}</div>`,
  })
  const gone = listed
    ? ''
    : notice('warn', 'Este chamado saiu da fila. O conteúdo abaixo é da última leitura.')
  const failed = details && problem ? notice('warn', problem, { lead: 'Sem atualização.' }) : ''
  const marks = `<div class="v2-row v2-qa-head">${codeLink(ticket)}${titleTags(ticket, Boolean(ticket.parent))}</div>`
  return top + marks + title + gone + failed
}

/** Undefined when the ticket does not belong to the queue of this product. */
export function qaTicket(props: Props): string | undefined {
  const { space, id } = props
  const { queue, product } = space
  if (!queue || !product) return undefined
  const view = queue.detail(id)
  const { details, problem, busy } = view
  const listed = queue.ticket(id)
  const ticket = details ?? listed
  if (!ticket) return undefined
  const versions = details?.confirmedReleases ?? []
  const main = details ? content(details, zohoGallery(props)) : pending(busy, problem)
  return `<div class="v2-qa-page">${heading(props, { product: product.id, listed: listed !== undefined }, view, ticket)}${facts(ticket, details, versions)}<div class="v2-qa-cols"><div class="v2-stream">${main}</div><aside class="v2-stream" aria-label="Contexto do investigador">${details ? investigatorContext(details) : ''}${preparation(space, ticket, details)}</aside></div></div>`
}
