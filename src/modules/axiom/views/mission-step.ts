/** What was recorded in one completed phase, read without stopping the work. */
import { esc, href, panel, readout, stack, table, textLink } from '../design/components.js'
import type { AttemptView, MissionEvent, Phase } from '../missions/model.js'
import { clock, type MissionProps, phaseNames } from './mission-shared.js'

/** Recorded events as a table of time, source and text. */
export function eventTable(events: MissionEvent[], label: string) {
  if (!events.length) return '<p>Nenhum registro.</p>'
  const columns = [{ label: 'Horário' }, { label: 'Origem' }, { label: 'Registro' }]
  const rowsHtml = events.map((event) => [
    esc(clock(event.time)),
    esc(event.source),
    esc(event.text),
  ])
  return table({ label, columns, rowsHtml })
}

function ticketReading({ desk }: MissionProps, attempt: AttemptView) {
  const spec = desk.ticket(attempt.ticket)?.spec
  if (!spec) return ''
  return readout([
    { name: 'Relato original', text: spec.description },
    { name: 'O que precisa ser demonstrado', text: spec.criteria.join('\n') },
    { name: 'Versão de referência', text: attempt.version },
  ])
}

/** The selected phase: the ticket text when it applies, its records and the way back. */
export function stepPanel(props: MissionProps, attempt: AttemptView, phase: Phase) {
  const events = attempt.events.filter((event) => event.phase === phase)
  const sources =
    phase === 'sources'
      ? `<div>${textLink({ href: href('knowledge', { ticket: attempt.ticketNumber }), label: 'Consultar fontes', icon: 'arrow' })}</div>`
      : ''
  return panel(
    phaseNames[phase],
    stack(
      phase === 'ticket' ? ticketReading(props, attempt) : '',
      sources,
      eventTable(events, 'Registros da etapa'),
    ),
    textLink({ href: href('mission', { id: attempt.id }), label: 'Voltar à execução' }),
  )
}
