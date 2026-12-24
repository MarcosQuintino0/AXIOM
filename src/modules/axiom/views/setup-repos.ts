/** Repositories of one registered product: the list by role and the form. */
import {
  choices,
  code,
  empty,
  esc,
  form,
  href,
  panel,
  table,
  textField,
  textLink,
  twoLines,
} from '../design/components.js'
import type { Guard } from '../guard.js'
import type { Product, Repository, Role } from '../products.js'
import type { Workspace } from '../workspace.js'
import type { Props } from './props.js'
import { hidden, mark, typed } from './setup-parts.js'

export const hosts = { github: 'GitHub', gitlab: 'GitLab' } as const
export const roles: Record<Role, string> = { product: 'Código do produto', tests: 'Testes' }

/** An unread lock is never shown as blocked. */
export function lockState(
  repository: Repository,
  guard: Guard | string | undefined,
  key: keyof Guard,
) {
  if (!repository.folder) return mark('idle', 'dash', 'Sem pasta local')
  if (typeof guard !== 'object') return mark('warn', 'warn', 'Sem leitura')
  return guard[key] === 'blocked'
    ? mark('idle', 'lock', 'Bloqueado')
    : mark('warn', 'warn', 'Permitido')
}

const columns = [
  { label: 'Repositório' },
  { label: 'Serviço', optional: true },
  { label: 'Pasta local', optional: true },
  { label: 'Commit' },
  { label: 'Push' },
  { label: 'Cadastro', optional: true },
]

const cells = (space: Workspace) => (repository: Repository) => {
  const { name, host, folder } = repository
  const guard = space.guards.get(name)
  const link = `<a href="${esc(href('permissions', { name }))}">${esc(name)}</a>`
  return [
    typeof guard === 'string' ? twoLines(link, guard) : link,
    hosts[host],
    folder ? code(folder) : 'Sem pasta local',
    lockState(repository, guard, 'commit'),
    lockState(repository, guard, 'push'),
    textLink({ href: href('repos', { edit: name }), label: 'Alterar' }),
  ]
}

function group(space: Workspace, product: Product, role: Role) {
  const items = product.repositories.filter((item) => item.role === role)
  const body = items.length
    ? table({ label: roles[role], columns, rowsHtml: items.map(cells(space)) })
    : empty({ title: 'Nenhum repositório com este papel.', icon: 'branch' })
  return panel(roles[role], body)
}

/** Both roles, always, so that a missing one is visible. */
export const repositoryGroups = (space: Workspace, product: Product) =>
  group(space, product, 'product') + group(space, product, 'tests')

const hostChoices = [
  { value: 'github', title: 'GitHub', text: 'Lido pelo GitHub CLI deste computador.' },
  { value: 'gitlab', title: 'GitLab', text: 'Lido com a variável GITLAB_TOKEN.' },
]
const roleChoices = [
  { value: 'product', title: roles.product, text: 'O que será testado.' },
  { value: 'tests', title: roles.tests, text: 'A AXIOM lê as execuções deste repositório.' },
]

/** The name and the service identify a saved repository, so editing keeps both. */
function identity(existing: Repository | undefined, value: (name: string) => string) {
  if (existing) return hidden('name', existing.name) + hidden('host', existing.host)
  return (
    textField({
      name: 'name',
      label: 'Repositório',
      value: value('name'),
      help: 'Como dono/nome ou o endereço completo.',
      required: true,
      mono: true,
    }) +
    choices({
      name: 'host',
      legend: 'Serviço',
      options: hostChoices,
      selected: value('host') || 'github',
    })
  )
}

function fields(existing: Repository | undefined, values: URLSearchParams | undefined) {
  const value = (name: keyof Repository) => values?.get(name) ?? existing?.[name] ?? ''
  return (
    identity(existing, (name) => value(name as keyof Repository)) +
    choices({
      name: 'role',
      legend: 'Papel',
      options: roleChoices,
      selected: value('role') || 'product',
    }) +
    textField({
      name: 'folder',
      label: 'Pasta local (opcional)',
      value: value('folder'),
      help: 'Caminho completo da cópia neste computador. Com ela, a AXIOM pode travar commit e push. Em um repositório de testes, também roda os testes.',
      mono: true,
    })
  )
}

/** Add a repository, or change the one named by `edit`. */
export function repositoryForm(props: Props, product: Product) {
  const existing = product.repositories.find((item) => item.name === props.params.get('edit'))
  const body = form({
    csrf: props.key,
    id: '',
    op: 'repo-connect',
    label: existing ? 'Salvar repositório' : 'Adicionar repositório',
    kind: 'primary',
    bodyHtml: fields(existing, typed(props, 'repo-connect')),
  })
  const cancel = existing ? textLink({ href: href('repos'), label: 'Adicionar outro' }) : ''
  return panel(existing ? 'Alterar ' + existing.name : 'Adicionar repositório', body, cancel)
}
