/** Add one repository to a registered product, or change a saved one. */
import {
  choices,
  empty,
  form,
  href,
  icon,
  linkButton,
  pageHeader,
  panel,
  split,
  stack,
  textField,
} from '../design/components.js'
import type { Product, Repository } from '../products.js'
import type { Props } from './props.js'
import { hidden, typed } from './setup-parts.js'
import { roles } from './setup-repos.js'

const hostChoices = [
  { value: 'github', title: 'GitHub', text: 'Lido pelo GitHub CLI deste computador.' },
  { value: 'gitlab', title: 'GitLab', text: 'Lido com a variável GITLAB_TOKEN.' },
]
const roleChoices = [
  { value: 'product', title: roles.product, text: 'O que será testado.' },
  { value: 'tests', title: roles.tests, text: 'A AXIOM lê as execuções deste repositório.' },
]

/** The name and the service identify a saved repository, so editing keeps both. */
function identity(existing: Repository | undefined, value: (name: keyof Repository) => string) {
  if (existing) return hidden('name', existing.name) + hidden('host', existing.host)
  return (
    choices({
      name: 'host',
      legend: 'Serviço',
      options: hostChoices,
      selected: value('host') || 'github',
    }) +
    textField({
      name: 'name',
      label: 'Repositório',
      value: value('name'),
      help: 'Como dono/nome ou o endereço completo.',
      required: true,
      mono: true,
    })
  )
}

function fields(existing: Repository | undefined, values: URLSearchParams | undefined) {
  const value = (name: keyof Repository) => values?.get(name) ?? existing?.[name] ?? ''
  return (
    identity(existing, value) +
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

function data(props: Props, existing: Repository | undefined) {
  const cancel = linkButton({ href: href('repos'), label: 'Cancelar' })
  const body = form({
    csrf: props.key,
    id: '',
    op: 'repo-connect',
    label: existing ? 'Salvar repositório' : 'Adicionar repositório',
    kind: 'primary',
    bodyHtml: fields(existing, typed(props, 'repo-connect')) + cancel,
  })
  return panel('Dados do repositório', `<div class="repo-form">${body}</div>`)
}

const protections = () =>
  panel(
    'Proteções do produto',
    stack(
      icon('lock', 28),
      '<h3>O original é somente leitura para os agentes.</h3>',
      '<p>Commit e push são proibidos para os agentes. Só a análise de performance pode mudar uma cópia temporária, e essa edição continua negada até comprovar o isolamento.</p>',
      '<p>São regras da AXIOM, não travas técnicas. O acesso não é conferido antes de salvar.</p>',
    ),
  )

function unavailable() {
  return (
    pageHeader({ title: 'Adicionar repositório' }) +
    panel(
      'Produto só de leitura',
      empty({
        title: 'Nada para mudar.',
        text: 'Cadastre um produto para adicionar repositórios.',
        icon: 'branch',
        actionHtml: linkButton({ href: href('repos'), label: 'Ver repositórios' }),
      }),
    )
  )
}

function screen(props: Props, product: Product) {
  const existing = product.repositories.find((item) => item.name === props.params.get('edit'))
  return (
    pageHeader({
      title: existing ? 'Alterar ' + existing.name : 'Adicionar repositório',
      subtitle: `Vincule um repositório ao ${product.name} para consultar o código ou os testes.`,
    }) + split(data(props, existing), protections())
  )
}

/** Adicionar repositório. */
export function repoNew(props: Props) {
  const { product } = props.space
  return product ? screen(props, product) : unavailable()
}
