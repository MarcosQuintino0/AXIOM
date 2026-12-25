import type { OrdemDePublicacao } from '../../../contracts/screen-finding.js'
import type { ReportModel } from './model.js'
import type { ScreenFinding, ScreenReport } from './screen-model.js'
import { screenTitle } from './screen-words.js'
import type { Problems } from './shape.js'
import { type Block, bullets, title } from './ticket-blocks.js'

export interface Relation {
  /** ID of the other ticket. */
  achado: string
  titulo: string
  /** When the other one is published, seen from the ticket that shows the link. */
  ordem: OrdemDePublicacao
}

const inverse: Record<OrdemDePublicacao, OrdemDePublicacao> = {
  antes: 'depois',
  depois: 'antes',
  qualquer: 'qualquer',
}

const screenTickets = (telas: ScreenReport) => telas.achados.filter((item) => item.chamado)

/** Title of every finding that has a ticket, by ID. */
function ticketTitles(model: ReportModel, telas: ScreenReport): Map<string, string> {
  return new Map([
    ...model.achados
      .filter((item) => item.chamado)
      .map((item): [string, string] => [item.achado.id, item.achado.titulo]),
    ...screenTickets(telas).map((item): [string, string] => [
      item.achado.id,
      screenTitle(item.achado.acao, item.evidence.comparison),
    ]),
  ])
}

/** A link in a ticket must lead to another ticket. */
export function checkRelated(model: ReportModel, telas: ScreenReport, problems: Problems): void {
  const titles = ticketTitles(model, telas)
  for (const { achado } of screenTickets(telas))
    for (const { achado: other } of achado.relacionados ?? [])
      if (other === achado.id || !titles.has(other))
        problems.add(achado.id, `"relacionados" cita "${other}", que não tem outro chamado`)
}

function linksOf({ achado }: ScreenFinding, id: string): [string, OrdemDePublicacao][] {
  return (achado.relacionados ?? []).flatMap((item): [string, OrdemDePublicacao][] => {
    if (achado.id === id) return [[item.achado, item.ordem]]
    return item.achado === id ? [[achado.id, inverse[item.ordem]]] : []
  })
}

/** Tickets linked to this one, declared by it or by the other side. */
export function relationsOf(model: ReportModel, id: string): Relation[] {
  const { telas } = model
  if (!telas) return []
  const titles = ticketTitles(model, telas)
  const found = new Map(screenTickets(telas).flatMap((finding) => linksOf(finding, id)))
  return [...found].map(([achado, ordem]) => ({ achado, ordem, titulo: titles.get(achado) ?? '' }))
}

const sentences: Record<OrdemDePublicacao, string> = {
  antes: 'publique esse antes deste.',
  depois: 'publique esse depois deste.',
  qualquer: 'podem ser publicados em qualquer ordem.',
}

/** Section of a ticket that links the other side; empty without related tickets. */
export function relatedBlocks(relations: readonly Relation[]): Block[] {
  if (!relations.length) return []
  return [
    title(2, 'Chamados relacionados'),
    bullets(
      relations.map(({ achado, titulo, ordem }) => [
        { tipo: 'link', texto: achado, arquivo: `${achado}.md` },
        ` ${titulo}: ${sentences[ordem]}`,
      ]),
    ),
  ]
}
