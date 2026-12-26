/** Repositórios: what the product is made of, and what agents may do with each one. */
import {
  blank,
  esc,
  href,
  icon,
  lucide,
  type LucideName,
  notice,
  sectionTitle,
  sheet,
  v2Link,
} from '../design/components.js'
import type { Guard } from '../guard.js'
import { automations } from '../health.js'
import type { Product, Repository, Role } from '../products.js'
import type { Workspace } from '../workspace.js'
import type { Props } from './props.js'
import { repoNew } from './repo-new.js'
import { mark, typed } from './setup-parts.js'
import { hosts, performanceLab, profileHost, roles } from './setup-repos.js'

const addLink = () =>
  v2Link({
    href: href('repo-new'),
    label: 'Vincular repositório',
    icon: 'plus',
    kind: 'primary',
  })

/** The role decides the icon. The name of a repository proves nothing about its content. */
const symbols: Record<Role, LucideName> = { product: 'code-xml', tests: 'flask-conical' }

/** Real state of the lock in the clone. What was not read is never shown as blocked. */
function lockState({ folder }: Repository, guard: Guard | string | undefined) {
  if (!folder) return mark('idle', 'dash', 'Sem pasta local')
  if (typeof guard !== 'object') {
    const reason = guard ? `<small>${esc(guard)}</small>` : ''
    return mark('warn', 'warn', 'Trava sem leitura') + reason
  }
  const state = (label: string, value: Guard[keyof Guard]) =>
    value === 'blocked'
      ? mark('idle', 'lock', `${label} bloqueado`)
      : mark('warn', 'warn', `${label} permitido`)
  return state('Commit', guard.commit) + state('Push', guard.push)
}

interface Listed {
  name: string
  role: Role
  host: Repository['host']
  lockHtml: string
}

const row = ({ name, role, host, lockHtml }: Listed) =>
  `<a class="v2-entry" href="${esc(href('permissions', { name }))}">${lucide(symbols[role], 20)}<span class="v2-entry-text"><strong>${esc(name)}</strong><small>${roles[role]} · ${hosts[host]}</small></span><span class="v2-row v2-lock">${lockHtml}</span><span class="v2-pill">${lucide('lock-keyhole', 15)}Somente leitura</span>${lucide('chevron-right', 16)}</a>`

const list = (items: Listed[]) => sheet(items.map(row))

const rule = () =>
  `<p class="v2-fine">Agentes só podem ler os originais. Commit e push são proibidos mesmo com o Git liberado.</p>`

/** A missing role stays visible even though both share one list. */
function missingRole({ repositories }: Product) {
  if (!repositories.length) return ''
  const has = (role: string) => repositories.some((item) => item.role === role)
  if (!has('product')) return notice('idle', 'Falta um repositório com o código do produto.')
  return has('tests') ? '' : notice('idle', 'Falta um repositório de testes.')
}

const page = (title: string, count: number, actionHtml: string, bodyHtml: string) =>
  `<div class="v2-wide stack">${sectionTitle(title, count, actionHtml)}${bodyHtml}${rule()}${performanceLab()}</div>`

/** A registered product is managed here; its history does not change. */
function registered({ space }: Props, product: Product) {
  const ordered = product.repositories.toSorted(
    (a, b) => Number(a.role === 'tests') - Number(b.role === 'tests'),
  )
  const body = ordered.length
    ? list(
        ordered.map((item) => ({
          ...item,
          lockHtml: lockState(item, space.guards.get(item.name)),
        })),
      )
    : blank({
        icon: 'git-branch',
        title: 'Nenhum repositório neste produto.',
        text: 'Vincule o código do produto e os testes automatizados.',
      })
  return page(
    `Repositórios de ${product.name}`,
    ordered.length,
    addLink(),
    body + missingRole(product),
  )
}

/** Repositories named by the versions of the fictional product. None of them exists. */
function fictional(space: Workspace) {
  const catalog = space.options.desk?.catalog
  if (!catalog) return ''
  const versions = new Set([...catalog.tickets.map((item) => item.version), catalog.fixedVersion])
  const commits = [...versions].flatMap((version) => catalog.manifest(version).commits)
  const names = [...new Set(commits.map((commit) => commit.repository))]
  const entry = (name: string) => {
    const own = commits.filter((commit) => commit.repository === name).length
    return `<div class="v2-entry">${lucide('code-xml', 20)}<span class="v2-entry-text"><strong>${esc(name)}</strong><small>Fictício · ${own} commits nas versões do laboratório</small></span><span class="v2-pill">${lucide('lock-keyhole', 15)}Somente leitura</span></div>`
  }
  const suites = automations(space).map(
    ({ project }) =>
      `<a class="v2-entry" href="${esc(href('suite', { project }))}">${lucide('flask-conical', 20)}<span class="v2-entry-text"><strong>${esc(project)}</strong><small>Testes de tela do laboratório deste computador</small></span>${lucide('chevron-right', 16)}</a>`,
  )
  const note = notice(
    'idle',
    'Este produto não tem repositório real para vincular. Cadastre um produto para usar os seus.',
    { icon: 'flask' },
  )
  const add = v2Link({ href: href('product-new'), label: 'Cadastrar produto', icon: 'plus' })
  const rows = [...names.map(entry), ...suites]
  return page('Repositórios do Mercado Demo', rows.length, add, sheet(rows) + note)
}

/** The demo and the local profile are only shown: their projects come from outside the panel. */
function readOnly({ space }: Props) {
  if (space.options.desk) return fictional(space)
  const projects = automations(space).map((item) => item.project)
  const lockHtml = `<small>${icon('dash', 15)} Sem clone: não há trava para ler</small>`
  const listed = (name: string): Listed => ({
    name,
    role: 'tests',
    host: profileHost(space, name),
    lockHtml,
  })
  const body = projects.length
    ? list(projects.map(listed))
    : blank({
        icon: 'git-branch',
        title: 'Nenhuma automação configurada.',
        text: 'Inclua os projetos no perfil local e reinicie a AXIOM.',
        actionHtml: v2Link({ href: href('connections'), label: 'Ver conexões' }),
      })
  return page(`Repositórios de ${space.profile.product}`, projects.length, '', body)
}

/** Older addresses and a refused save both come to this view and expect the form. */
const wantsForm = (props: Props, { repositories }: Product) =>
  !!typed(props, 'repo-connect') ||
  repositories.some((item) => item.name === props.params.get('edit'))

/** Repositórios. */
export function repos(props: Props) {
  const { product } = props.space
  if (!product) return readOnly(props)
  return wantsForm(props, product) ? repoNew(props) : registered(props, product)
}
