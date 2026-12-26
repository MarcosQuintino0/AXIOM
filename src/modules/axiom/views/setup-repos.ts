/** The list of repositories: one comparable row for each, with the real lock of its clone. */
import { automationKind } from '../automation.js'
import {
  asset,
  code,
  esc,
  href,
  icon,
  type IconName,
  rowArrow,
  table,
  textLink,
  tile,
  type Tone,
} from '../design/components.js'
import type { Guard } from '../guard.js'
import type { Repository, Role } from '../products.js'
import type { Workspace } from '../workspace.js'
import { mark } from './setup-parts.js'

export const hosts = { github: 'GitHub', gitlab: 'GitLab' } as const
export const roles: Record<Role, string> = { product: 'Código do produto', tests: 'Testes' }

/** The role decides between code and tests. The name only suggests backend or frontend. */
function kindTile(name: string, role: Role) {
  const suggested = automationKind(name).icon
  const product: IconName = suggested === 'web' || suggested === 'api' ? suggested : 'branch'
  const symbol: IconName = role === 'tests' ? 'term' : product
  const tones: Partial<Record<IconName, Tone>> = { term: 'warn', web: 'pass', api: 'run' }
  return tile(symbol, tones[symbol] ?? 'idle')
}

const lockMark = (label: string, state: Guard[keyof Guard]) =>
  `<span><small>${label}</small>${
    state === 'blocked' ? mark('idle', 'lock', 'Bloqueado') : mark('warn', 'warn', 'Permitido')
  }</span>`

/** An unread lock is never shown as blocked. */
function lockState({ folder }: Repository, guard: Guard | string | undefined) {
  if (!folder) return mark('idle', 'dash', 'Sem pasta local')
  if (typeof guard !== 'object') {
    const reason = guard ? `<small>${esc(guard)}</small>` : ''
    return mark('warn', 'warn', 'Sem leitura') + reason
  }
  return `<span class="repo-lock">${lockMark('Commit', guard.commit)}${lockMark('Push', guard.push)}</span>`
}

const columns = [
  { label: 'Repositório' },
  { label: 'Edição pelos agentes', optional: true },
  { label: 'Commit e push pelos agentes', optional: true },
  { label: 'Trava no Git' },
  { label: 'Abrir', quiet: true },
]

interface Listed {
  name: string
  role: Role
  host: Repository['host']
  lockHtml: string
}

function cells({ name, role, host, lockHtml }: Listed) {
  const link = `<a href="${esc(href('permissions', { name }))}">${esc(name).replace('/', '/<wbr>')}</a>`
  return [
    asset(kindTile(name, role), link, `${roles[role]} · ${hosts[host]}`),
    mark('idle', 'lock', 'Somente leitura'),
    mark('idle', 'lock', 'Proibidos'),
    lockHtml,
    rowArrow(),
  ]
}

const list = (items: Listed[]) =>
  table({ label: 'Repositórios', columns, rowsHtml: items.map(cells) })

/** Product code before tests, each with the lock read from its clone. */
export function repositoryTable(space: Workspace, repositories: Repository[]) {
  const ordered = repositories.toSorted(
    (a, b) => Number(a.role === 'tests') - Number(b.role === 'tests'),
  )
  return list(
    ordered.map((repository) => ({
      ...repository,
      lockHtml: lockState(repository, space.guards.get(repository.name)),
    })),
  )
}

/** Service of a project that comes from the profile. */
export const profileHost = (space: Workspace, project: string): Repository['host'] =>
  space.profile.sources.github?.includes(project) ? 'github' : 'gitlab'

/** Projects that come from the profile. There is no clone, so there is no lock to read. */
export function profileTable(space: Workspace, projects: string[]) {
  const lockHtml = mark('idle', 'dash', 'Sem clone') + '<small>Não há trava para ler.</small>'
  const listed = (name: string): Listed => ({
    name,
    role: 'tests',
    host: profileHost(space, name),
    lockHtml,
  })
  return list(projects.map(listed))
}

const steps: readonly (readonly [IconName, string])[] = [
  ['branch', 'Original só para leitura'],
  ['flask', 'Cópia sem commit ou push'],
  ['doc', 'Relatório com alterações'],
]

/** The only exception to read-only access, and the way to what it still requires. */
export function performanceLab() {
  const step = ([symbol, text]: (typeof steps)[number], position: number) =>
    `<li>${position ? icon('arrow', 15) : ''}${icon(symbol)}<span>${esc(text)}</span></li>`
  return `<section class="panel"><div class="repo-lab">${tile('perf', 'run')}<div><h2>Laboratório de performance</h2><p>Apenas a análise de performance pode editar uma cópia temporária.</p></div>${textLink({ href: href('isolation'), label: 'Ver isolamento', icon: 'arrow' })}</div><ol class="repo-flow">${steps.map(step).join('')}</ol></section>`
}

/** Text of a folder as it was typed, or what is missing. */
export const folderValue = (folder: string) => (folder ? code(folder) : 'Sem pasta local')
