import { type Segment, statusOf, summary } from '../design/components.js'
import { plural } from '../format.js'
import type { Automation } from '../health.js'
import type { Workspace } from '../workspace.js'
import type { TicketRow } from './work-tickets.js'

type Words = readonly [one: string, many: string]

const pipelineWords: Record<string, Words> = {
  success: ['passou', 'passaram'],
  failed: ['falhou', 'falharam'],
}
const runWords: Record<string, Words> = {
  passed: ['aprovado', 'aprovados'],
  failed: ['reprovado', 'reprovados'],
  unknown: ['inconclusivo', 'inconclusivos'],
  pending: ['pendente', 'pendentes'],
  interrupted: ['interrompido', 'interrompidos'],
  error: ['com erro', 'com erro'],
  cancelled: ['cancelado', 'cancelados'],
}

/** Count statuses that read the same, with the word agreeing with the count. */
function segments(domain: 'pipeline' | 'run', statuses: string[]): Segment[] {
  const table = domain === 'run' ? runWords : pipelineWords
  const found = new Map<string, Segment & { words: Words }>()
  for (const status of statuses) {
    const { label, tone } = statusOf(domain, status)
    const lower = label.toLowerCase()
    const words = table[status] ?? [lower, lower]
    const entry = found.get(words[0]) ?? { tone, count: 0, label: '', words }
    entry.count++
    entry.label = entry.count === 1 ? words[0] : words[1]
    found.set(words[0], entry)
  }
  return [...found.values()]
}

function ticketTitle(space: Workspace, read: number) {
  const configured = space.profile.sources.ids.length
  if (read < configured) return `${read} de ${configured} chamados lidos`
  return `${plural(read, 'chamado', 'chamados')} no escopo`
}

/** Automations and tickets by situation, with counts. */
export function overview(space: Workspace, rows: TicketRow[], items: Automation[]) {
  const automationTitle = `${plural(items.length, 'automação', 'automações')}, última execução`
  const automationSegments = segments(
    'pipeline',
    items.map((item) => item.status),
  )
  const ticketSegments = segments(
    'run',
    rows.map((row) => row.status),
  )
  return `<div class="panel work-summaries">${summary(automationTitle, automationSegments)}${summary(ticketTitle(space, rows.length), ticketSegments)}</div>`
}
