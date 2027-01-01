/** The whole ticket as one text, in the order that a person would read it. */
import type { ItemRecord, TicketDetails } from './board-model.js'
import { gapsOf } from './ticket-context.js'

const listed = (title: string, items: readonly string[]) =>
  items.length ? `${title}:\n${items.map((item) => `- ${item}`).join('\n')}` : ''

const comments = ({ comments: items }: ItemRecord) =>
  listed(
    'Comentários, do mais antigo ao mais novo',
    items
      .toSorted((a, b) => a.date.localeCompare(b.date))
      .map(({ author, date, text }) => `${author}${date && `, ${date.slice(0, 10)}`}: ${text}`),
  )

const files = ({ attachments, images }: ItemRecord) =>
  listed('Anexos e imagens, que não foram abertos', [
    ...attachments.map(({ name }) => name),
    ...images,
  ])

function itemText(item: ItemRecord, mark: string) {
  const { code, title, type, status, description } = item
  return [
    `${mark} ${code} · ${title}`,
    `Tipo: ${type || 'não informado'}. Situação: ${status.name}.`,
    description || 'Sem descrição.',
    comments(item),
    files(item),
  ]
}

/** Title, description, comments and subitems, with what could not be read. */
export function ticketText(details: TicketDetails) {
  const versions = details.confirmedReleases ?? []
  return [
    ...itemText(details, '#'),
    versions.length ? `Liberação: ${versions.join(', ')}.` : '',
    ...details.children.flatMap((child) => itemText(child, '## Subitem')),
    listed('O que não foi possível ler deste chamado', gapsOf(details)),
  ]
    .filter(Boolean)
    .join('\n\n')
}
