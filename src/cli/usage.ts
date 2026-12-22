import { isToolUse } from '../core/session/transaction.js'
import { isRecord } from '../core/shared/assertions.js'
import type { CommandEvent, RunContext } from '../core/types.js'

const names = {
  orient: 'Abrir missão',
  read: 'Ler documento',
  lookup: 'Buscar termos',
  context: 'Pesquisar por assunto',
  'context-unknown': 'Consultar fontes (modo desconhecido)',
  run: 'Executar roteiro',
  replay: 'Reproduzir roteiro',
  close: 'Encerrar investigação',
  status: 'Consultar estado',
  digest: 'Resumir evidências',
  mission: 'Consultar missão',
  impact: 'Avaliar impacto',
  compare: 'Comparar versões',
  explore: 'Explorar cenários',
  usage: 'Registrar consumo',
  recall: 'Consultar histórico',
  other: 'Outros comandos',
}

type ToolId = keyof typeof names

function knownCommand(name: string): name is ToolId {
  return name !== 'lookup' && name !== 'context-unknown' && Object.hasOwn(names, name)
}

function operation(event: CommandEvent): ToolId {
  if (event.usage) return event.usage.tool
  if (event.command === 'context') return 'context-unknown'
  return knownCommand(event.command) ? event.command : 'other'
}

function validEvent(event: unknown): event is CommandEvent {
  if (!isRecord(event) || typeof event.command !== 'string') return false
  if (event.status !== 'ok' && event.status !== 'error') return false
  return event.usage === undefined || isToolUse(event.command, event.usage)
}

function validTime(elapsedMs: number | undefined, total: number) {
  if (elapsedMs === undefined) return true
  return (
    Number.isSafeInteger(elapsedMs) && elapsedMs >= 0 && Number.isSafeInteger(total + elapsedMs)
  )
}

function counters() {
  return { calls: 0, errors: 0, elapsedMs: 0, timedCalls: 0, mcpCalls: 0, reusedCalls: 0 }
}

type Counters = ReturnType<typeof counters>
type ToolRow = Counters & { id: ToolId; name: string }

function record(row: Counters, event: CommandEvent) {
  row.calls++
  if (event.status === 'error') row.errors++
  if (event.elapsedMs !== undefined) {
    row.timedCalls++
    row.elapsedMs += event.elapsedMs
  }
  if (event.usage) row.mcpCalls++
  if (event.usage?.reused) row.reusedCalls++
}

/** Count recorded attempts in this mission. Exclude the report itself and never echo inputs. */
export function usage({ state }: RunContext) {
  const totals = counters()
  const rows = new Map<ToolId, ToolRow>()
  let invalidEvents = 0
  for (const event of state.events) {
    if (!validEvent(event) || !validTime(event.elapsedMs, totals.elapsedMs)) {
      invalidEvents++
      continue
    }
    if (event.command === 'tool-usage') continue
    const id = operation(event)
    const row = rows.get(id) ?? { id, name: names[id], ...counters() }
    record(row, event)
    record(totals, event)
    rows.set(id, row)
  }
  const tools = [...rows.values()].sort(
    (left, right) =>
      right.elapsedMs - left.elapsedMs ||
      right.calls - left.calls ||
      left.id.localeCompare(right.id),
  )
  return { totals, tools, invalidEvents }
}
