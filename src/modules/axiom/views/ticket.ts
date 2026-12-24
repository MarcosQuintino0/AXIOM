import type { Scope } from '../config.js'
import {
  badge,
  choices,
  code,
  esc,
  facts,
  form,
  href,
  notice,
  pageHeader,
  panel,
  split,
  textLink,
} from '../design/components.js'
import type { Workspace } from '../workspace.js'
import type { Props } from './props.js'
import { target } from './work-side.js'
import { evidence } from './work-ticket-evidence.js'
import { type TicketRow, ticketRows } from './work-tickets.js'

const executors = [
  { value: 'local', title: 'Somente verificações locais', text: 'Sem IA. Nada sai daqui.' },
  { value: 'claude', title: 'Claude Code + verificações', text: 'Sugere riscos antes.' },
  { value: 'codex', title: 'Codex + verificações', text: 'Sugere riscos antes.' },
]

const verdicts = new Set(['passed', 'failed', 'unknown'])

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

function start({ space, id, key }: Props) {
  if (space.active)
    return textLink({
      href: href('flow', { id: space.active.id }),
      label: 'Acompanhar execução em curso →',
    })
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

function flowPanel(props: Props, scope: Scope) {
  const summary = facts([
    { name: 'Versão', value: scope.version || 'Não informada' },
    { name: 'Alvo', valueHtml: code(target(props.space)) },
    { name: 'Etapas', value: '8' },
  ])
  const warning = scope.version ? '' : notice('warn', 'Sem versão · Apenas planejamento')
  return panel(
    'Fluxo de QA',
    `${summary}${warning}<div>${start(props)}</div><small>Nada é alterado no Zoho nem no código do produto.</small>`,
  )
}

/** Situation of the current run and the way to the newest recorded one. */
function previous({ latest, run, status }: TicketRow) {
  if (!latest) return ''
  const label = run && verdicts.has(status) ? 'Último parecer' : 'Ver tentativa anterior'
  const link = textLink({ href: href('flow', { id: latest.id }), label, icon: 'arrow' })
  return (run ? badge('run', status) : '') + link
}

function unavailable() {
  return (
    pageHeader({ title: 'Chamado indisponível' }) +
    `<div>${textLink({ href: href('activities'), label: 'Voltar às atividades', icon: 'back' })}</div>`
  )
}

/** Chamado. */
export function ticket(props: Props) {
  const { space, id } = props
  const row = ticketRows(space).find((item) => item.ticket.id === id)
  if (!row?.scope) return unavailable()
  return (
    `<div>${textLink({ href: href('activities'), label: 'Minhas atividades', icon: 'back' })}</div>` +
    pageHeader({
      title: row.ticket.title,
      subtitle: `Chamado ${id} do Zoho Sprints`,
      actionsHtml: previous(row),
    }) +
    split(
      evidence(row.ticket, row.scope),
      `<div class="work-flow">${flowPanel(props, row.scope)}</div>`,
    )
  )
}
