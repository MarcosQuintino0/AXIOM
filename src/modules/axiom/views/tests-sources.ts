/** What each source proved in the last reading, and how to solve what it did not. */
import { badge, code, type Fact, facts, panel, stack } from '../design/components.js'
import { checks } from '../evidence.js'
import { when } from '../format.js'
import { automations } from '../health.js'
import { authorizedOrigin } from '../probes.js'
import type { Workspace } from '../workspace.js'
import { readable } from './flow-record.js'

const solutions: readonly (readonly [RegExp, string])[] = [
  [
    /GITLAB_TOKEN/,
    'Defina a variável de ambiente GITLAB_TOKEN com um token de leitura e reinicie a AXIOM.',
  ],
  [
    /token de acesso/,
    'Defina o token do Zoho nas variáveis de ambiente, com acesso de leitura, e reinicie a AXIOM.',
  ],
  [/HTTP 40[134]\b/, 'Confira o acesso do token a este projeto e sincronize de novo.'],
  [/HTTP 429/, 'Aguarde alguns minutos e sincronize de novo.'],
  [/limite de \d+ excedido/, 'Reduza a lista no perfil local e reinicie a AXIOM.'],
  [
    /integração desativada|configuração incompleta|é inválido/,
    'Corrija a configuração no perfil local e reinicie a AXIOM.',
  ],
  [/nenhum pipeline/, 'Rode um pipeline no projeto e sincronize de novo.'],
]

/** A next step for a gap written by `sources.ts`. */
export function solution(gap: string) {
  return (
    solutions.find(([pattern]) => pattern.test(gap))?.[1] ??
    'Confira a rede e o acesso ao serviço e sincronize de novo.'
  )
}

function source(title: string, status: string, about: string, items: Fact[]) {
  return panel(title, stack(`<p>${about}</p>`, facts(items)), badge('source', status))
}

/** Demo data is only read; a connection is claimed when a live service answered. */
function reading(read: number, total: number, demo: boolean) {
  if (!read) return 'none'
  if (read < total) return 'partial'
  return demo ? 'read' : 'connected'
}

const origin = (demo: boolean): Fact[] =>
  demo ? [{ name: 'Origem', value: 'Exemplo sintético, sem conexão' }] : []
const readOnly: Fact = { name: 'Permissão', value: 'Somente leitura' }

function zoho({ profile, snapshot, options }: Workspace) {
  const { ids } = profile.sources
  const read = snapshot.tickets.filter((ticket) => ids.includes(ticket.id)).length
  return source(
    'Zoho Sprints',
    reading(read, ids.length, options.demo),
    'Título, descrição e critérios dos chamados do escopo.',
    [
      { name: 'Chamados lidos', value: `${read} de ${ids.length}` },
      readOnly,
      ...origin(options.demo),
    ],
  )
}

function gitlab(space: Workspace) {
  const items = automations(space)
  const read = items.filter((item) => item.latest).length
  const { demo } = space.options
  return source('GitLab', reading(read, items.length, demo), 'Até 10 pipelines por projeto.', [
    { name: 'Projetos lidos', value: `${read} de ${items.length}` },
    readOnly,
    ...origin(demo),
  ])
}

function address(base: string): Fact {
  try {
    return { name: 'Endereço', valueHtml: code(new URL(authorizedOrigin(base)).host) }
  } catch {
    return { name: 'Endereço', value: 'Inválido no perfil local' }
  }
}

/** An inconclusive run without observations never contacted the service. */
function contacted({ journal }: Workspace, id: string, state: string) {
  if (state !== 'unknown') return ['passed', 'failed', 'error'].includes(state)
  const record = readable(journal, id)
  return !record || checks(record) !== undefined
}

/** Only the newest check, with a result obtained after the last reading, proves an answer. */
function laboratory(space: Workspace) {
  const { profile, options, journal, updated } = space
  const last = journal
    .recent()
    .find((run) => run.time >= updated && contacted(space, run.id, run.state))
  const proof = last && ['passed', 'failed'].includes(last.state) ? last : undefined
  const none = last ? 'Sem resultado conclusivo' : 'Nenhuma desde a última leitura'
  return source(
    'Laboratório',
    proof ? 'responding' : 'Não testado',
    'Serviço local onde as verificações são feitas.',
    [
      address(profile.base),
      { name: 'Dados', value: options.demo ? 'Sintéticos' : 'Definidos pelo perfil local' },
      {
        name: 'Última verificação concluída',
        value: proof ? when(proof.time) : none,
      },
    ],
  )
}

function assistants({ options }: Workspace) {
  const on = options.allowAssistant
  return source(
    'Assistentes de IA',
    on ? 'enabled' : 'disabled',
    'Claude Code e Codex, com o seu próprio acesso neste computador.',
    [
      { name: 'Uso', value: on ? 'Escolhido a cada execução' : 'Somente verificações locais' },
      { name: 'Tokens de integração', value: 'Nunca repassados' },
    ],
  )
}

/** One panel per source, with what its last reading proved. */
export function sourcePanels(space: Workspace) {
  return `<div class="sources">${zoho(space)}${gitlab(space)}${laboratory(space)}${assistants(space)}</div>`
}
