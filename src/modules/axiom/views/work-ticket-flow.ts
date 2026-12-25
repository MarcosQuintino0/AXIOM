import type { Scope } from '../config.js'
import {
  button,
  choices,
  code,
  esc,
  facts,
  form,
  href,
  icon,
  linkButton,
  notice,
  panel,
  textLink,
} from '../design/components.js'
import type { Workspace } from '../workspace.js'
import type { Props } from './props.js'
import { target } from './work-side.js'
import { groupOf, type TicketRow } from './work-tickets.js'

const path = ['Recebido', 'Análise', 'Teste', 'Parecer', 'Concluído']
/** Stages of the flow that happen before any test runs. */
const analysisStages = 4

/** Position in the path: everything before it is done. */
function position(space: Workspace, row: TicketRow) {
  const group = groupOf(row)
  if (group === 'done') return path.length
  if (group === 'new' || row.status === 'waiting') return 1
  if (row.status === 'failed' || row.status === 'unknown') return 3
  const stages = space.journal.read(row.run?.id ?? '')?.stages.length ?? 0
  return stages < analysisStages ? 1 : 2
}

/** Where the ticket is between its arrival and its conclusion. */
export function ticketPath(space: Workspace, row: TicketRow) {
  const now = position(space, row)
  const step = (name: string, index: number) => {
    const done = index < now
    const current = index === now ? ' class="now" aria-current="step"' : ''
    const mark = done ? icon('check', 15) : String(index + 1)
    const said = done ? '<span class="sr">, concluída</span>' : ''
    return `<li${done ? ' class="done"' : current}><span><span class="step-mark">${mark}</span><span>${name}${said}</span></span></li>`
  }
  return `<section class="panel"><ol class="steps work-path" aria-label="Caminho do chamado">${path.map(step).join('')}</ol></section>`
}

const executors = [
  { value: 'local', title: 'Somente verificações locais', text: 'Sem IA. Nada sai daqui.' },
  { value: 'claude', title: 'Claude Code + verificações', text: 'Sugere riscos antes.' },
  { value: 'codex', title: 'Codex + verificações', text: 'Sugere riscos antes.' },
]

function selection(space: Workspace) {
  if (!space.options.allowAssistant)
    return '<input type="hidden" name="client" value="local"><p>Verificações locais · IA desativada</p>'
  return (
    choices({ name: 'client', legend: 'Executor', options: executors, selected: 'local' }) +
    '<div class="work-privacy">' +
    notice(
      'idle',
      'Ao escolher IA, o cliente recebe título, descrição, critérios e alterações. Use apenas dados autorizados.',
    ) +
    '</div>'
  )
}

/** The ticket of the run in progress, when there is one. */
const activeItem = (space: Workspace) =>
  space.active ? space.journal.read(space.active.id)?.item : undefined

function inProgress({ space, id, key }: Props, run: string) {
  const follow = textLink({
    href: href('flow', { id: run }),
    label: 'Acompanhar execução em curso →',
  })
  if (!space.active?.waiting || activeItem(space) !== id) return follow
  const approve = form({
    csrf: key,
    id: run,
    op: 'approve',
    label: 'Aprovar o plano e testar',
    kind: 'primary',
    icon: 'play',
    full: true,
  })
  return (
    notice('warn', 'O plano espera a sua aprovação. Nenhum teste rodou ainda.') + approve + follow
  )
}

function start(props: Props, row: TicketRow) {
  const { space, id, key } = props
  if (space.active) return inProgress(props, space.active.id)
  if (row.arrival?.closed) return '<p>Chamado encerrado. O histórico continua guardado.</p>'
  return form({
    csrf: key,
    id,
    op: 'start',
    label: 'Executar fluxo completo de QA',
    kind: 'primary',
    icon: 'play',
    full: true,
    bodyHtml:
      selection(space) + `<input type="hidden" name="snapshot" value="${esc(space.updated)}">`,
  })
}

/** Only a simulated ticket is closed here, and not while its own run goes on. */
function finish({ space, id, key }: Props, { arrival }: TicketRow) {
  if (!arrival || arrival.closed) return ''
  if (activeItem(space) === id)
    return (
      button({ label: 'Encerrar chamado', disabled: true }) +
      '<small>Espere a execução terminar.</small>'
    )
  return form({ csrf: key, id, op: 'finish-ticket', label: 'Encerrar chamado', full: true })
}

function missing({ version, tests }: Scope) {
  const warnings = [
    !version && 'Sem versão · Apenas planejamento',
    tests && !tests.length && 'Sem testes escolhidos · Nada será executado',
  ]
  return warnings.map((text) => (text ? notice('warn', text) : '')).join('')
}

function review({ space }: Props, row: TicketRow) {
  if (space.active || !row.run || groupOf(row) !== 'decision') return ''
  return linkButton({ href: href('flow', { id: row.run.id }), label: 'Ver o resultado' })
}

/** Support column: facts, warnings and the next action. */
export function flowPanel(props: Props, row: TicketRow, scope: Scope) {
  const summary = facts([
    { name: 'Versão', value: scope.version || 'Não informada' },
    { name: 'Alvo', valueHtml: code(target(props.space)) },
    { name: 'Etapas', value: '8' },
  ])
  const limit = row.arrival
    ? 'Chamado simulado. Nada é enviado ao Zoho.'
    : 'Nada é alterado no Zoho nem no código do produto.'
  return panel(
    'Fluxo de QA',
    `${summary}${missing(scope)}<div class="stack">${start(props, row)}${review(props, row)}${finish(props, row)}</div><small>${limit}</small>`,
  )
}
