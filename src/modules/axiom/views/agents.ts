import {
  badge,
  entry,
  esc,
  href,
  linkButton,
  pageHeader,
  panel,
  split,
  stack,
  table,
} from '../design/components.js'
import { when } from '../format.js'
import { authorizedOrigin } from '../probes.js'
import type { Workspace } from '../workspace.js'
import type { Props } from './props.js'
import { sheet } from './tests-parts.js'

const clients: Record<string, string> = {
  local: 'Verificações locais',
  claude: 'Claude Code',
  codex: 'Codex',
}

/** The local checks need an address that the panel is allowed to read. */
function local(base: string) {
  try {
    return authorizedOrigin(base) && 'ready'
  } catch {
    return 'Endereço inválido'
  }
}

function executors({ options, profile }: Workspace) {
  const lab = options.demo ? 'o laboratório' : 'o serviço local'
  const assistant = (name: string) => [
    name,
    'Sugere riscos. A sugestão não decide o parecer.',
    'Título, descrição, critérios e alterações do chamado',
    badge('source', options.allowAssistant ? 'enabled' : 'disabled'),
  ]
  const rowsHtml = [
    [
      'Verificações locais',
      `Consulta ${lab} e compara os valores.`,
      'Nada sai do computador',
      badge('source', local(profile.base)),
    ],
    assistant('Claude Code'),
    assistant('Codex'),
  ].map((cells) => cells.map((cell, position) => (position === 3 ? cell : esc(cell))))
  const columns = [
    { label: 'Executor' },
    { label: 'O que faz', optional: true },
    { label: 'O que recebe', optional: true },
    { label: 'Situação' },
  ]
  return sheet(table({ label: 'Executores', columns, rowsHtml }))
}

type Run = ReturnType<Workspace['journal']['recent']>[number]

const record = (space: Workspace, run: Run) =>
  entry({
    href: href('flow', { id: run.id }),
    title: run.title,
    detail: `Chamado ${run.item} · ${clients[run.client] ?? run.client} · ${when(run.time)}`,
    asideHtml: badge('run', space.status(run.id, run.state)),
  })

/** The run in progress, or how to start one and what ran last. */
function current(space: Workspace) {
  const records = space.journal.recent()
  const active = records.find((run) => run.id === space.active?.id)
  if (active)
    return stack(
      record(space, active),
      `<div>${linkButton({ href: href('flow', { id: active.id }), label: 'Acompanhar execução', kind: 'primary' })}</div>`,
    )
  const [last] = records
  return stack(
    '<p>Nenhuma agora. Escolha um chamado para começar.</p>',
    `<div>${linkButton({ href: href('activities'), label: 'Ver minhas atividades', kind: 'primary' })}</div>`,
    last && '<h3>Última execução</h3>' + record(space, last),
  )
}

const limits = [
  'Alterar o código do produto.',
  'Mudar o valor esperado de um teste.',
  'Publicar comentários no Zoho.',
]

/** Agentes. */
export function agents({ space }: Props) {
  const off = space.options.allowAssistant ? '' : ' IA desativada neste painel.'
  return (
    pageHeader({
      title: 'Agentes',
      subtitle: 'Quem pode executar o fluxo. Uma execução por vez.' + off,
    }) +
    executors(space) +
    split(
      panel('Execução em curso', current(space)),
      panel(
        'O que nenhum agente pode fazer',
        `<ul>${limits.map((text) => `<li>${text}</li>`).join('')}</ul>`,
      ),
    )
  )
}
