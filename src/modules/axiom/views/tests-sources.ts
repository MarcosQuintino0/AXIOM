/** What each source proved in the last reading, and how to solve what it did not. */
import { badge, code, type Fact, facts, panel, stack } from '../design/components.js'
import { checks } from '../evidence.js'
import { when } from '../format.js'
import { automations } from '../health.js'
import { authorizedOrigin } from '../probes.js'
import type { Workspace } from '../workspace.js'
import { readable } from './flow-record.js'
import { mark } from './setup-parts.js'

const solutions: readonly (readonly [RegExp, string])[] = [
  [
    /não respondeu ou não está instalado/,
    'Instale o GitHub CLI (gh), rode gh auth login no terminal e sincronize de novo.',
  ],
  [/GitHub CLI não está conectado/, 'Rode gh auth login no terminal e sincronize de novo.'],
  [
    /^GitHub, .*(HTTP 404|acesso recusado)/,
    'Confira o nome do repositório e o acesso da sua conta (gh auth status) e sincronize de novo.',
  ],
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

/** A registered product only has simulated tickets. That is a choice, not a failure. */
const zohoOff = () =>
  panel(
    'Zoho Sprints',
    stack(
      '<p>Os chamados deste produto são simulados.</p>',
      facts([{ name: 'Chamados', value: 'Simulados' }]),
    ),
    mark('idle', 'dash', 'Desligado'),
  )

function zoho({ profile, snapshot, options, product }: Workspace) {
  if (product) return zohoOff()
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

/** Which projects each service holds, and which of them answered. */
function projects(space: Workspace, host: 'github' | 'gitlab') {
  const github = space.profile.sources.github ?? []
  const items = automations(space).filter(
    (item) => github.includes(item.project) === (host === 'github'),
  )
  const read = items.filter((item) => item.latest).length
  const code = (space.product?.repositories ?? []).filter(
    (item) => item.host === host && item.role === 'product',
  ).length
  return { total: items.length, read, code }
}

const services = {
  github: {
    title: 'GitHub',
    about:
      'Lido pelo GitHub CLI (gh) já conectado neste computador. A AXIOM não vê nem guarda o token.',
    label: 'Repositórios de testes lidos',
  },
  gitlab: { title: 'GitLab', about: 'Até 10 pipelines por projeto.', label: 'Projetos lidos' },
}

function service(space: Workspace, host: 'github' | 'gitlab') {
  const { total, read, code } = projects(space, host)
  const { demo } = space.options
  const { title, about, label } = services[host]
  const codeFact = code ? [{ name: 'Repositórios de código', value: String(code) }] : []
  return source(title, reading(read, total, demo), about, [
    { name: label, value: `${read} de ${total}` },
    ...codeFact,
    readOnly,
    ...origin(demo),
  ])
}

/** A service appears when the product uses it. A profile without projects keeps GitLab. */
function hostPanels(space: Workspace) {
  const used = (host: 'github' | 'gitlab') => {
    const { total, code } = projects(space, host)
    return total + code > 0
  }
  const github = used('github')
  const gitlab = used('gitlab') || (!space.product && !github)
  return (github ? service(space, 'github') : '') + (gitlab ? service(space, 'gitlab') : '')
}

function address(base: string): Fact {
  if (!base) return { name: 'Endereço', value: 'Não informado' }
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
      { name: 'Dados', value: options.demo ? 'Sintéticos' : 'Do seu laboratório' },
      {
        name: 'Última verificação concluída',
        value: proof ? when(proof.time) : none,
      },
    ],
  )
}

/** One panel per source, with what its last reading proved. */
export function sourcePanels(space: Workspace) {
  return `<div class="sources">${zoho(space)}${hostPanels(space)}${laboratory(space)}</div>`
}
