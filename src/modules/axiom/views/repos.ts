import { empty, href, linkButton, notice, pageHeader, textLink } from '../design/components.js'
import { automations } from '../health.js'
import type { Product } from '../products.js'
import type { Props } from './props.js'
import { repoNew } from './repo-new.js'
import { typed } from './setup-parts.js'
import { performanceLab, profileTable, repositoryTable } from './setup-repos.js'
import { syncForm } from './shared.js'
import { noProjects, sheet } from './tests-parts.js'

const addLink = () =>
  linkButton({ href: href('repo-new'), label: 'Adicionar repositório', kind: 'primary' })

const afterList = () =>
  performanceLab() +
  `<div>${textLink({ href: href('knowledge'), label: 'Abrir Knowledge Core', icon: 'arrow' })}</div>`

/** A missing role stays visible even though both share one table. */
function missingRole({ repositories }: Product) {
  if (!repositories.length) return ''
  const has = (role: string) => repositories.some((item) => item.role === role)
  if (!has('product')) return notice('idle', 'Falta um repositório com o código do produto.')
  return has('tests') ? '' : notice('idle', 'Falta um repositório de testes.')
}

/** A registered product is managed here; its history does not change. */
function registered(props: Props, product: Product) {
  const body = product.repositories.length
    ? repositoryTable(props.space, product.repositories)
    : empty({ title: 'Nenhum repositório neste produto.', icon: 'branch', actionHtml: addLink() })
  return (
    pageHeader({
      title: 'Repositórios',
      subtitle:
        'Agentes só podem ler os originais. Commit e push são proibidos mesmo com o Git liberado.',
      actionsHtml: syncForm(props) + addLink(),
    }) +
    sheet(body) +
    missingRole(product) +
    afterList()
  )
}

/** The demo and the local profile are only shown: their projects come from outside the panel. */
function readOnly(props: Props) {
  const projects = automations(props.space).map((item) => item.project)
  return (
    pageHeader({
      title: 'Repositórios',
      subtitle: `De onde vêm as automações de ${props.space.profile.product}. Só leitura.`,
      actionsHtml: syncForm(props),
    }) +
    (projects.length ? sheet(profileTable(props.space, projects)) : noProjects()) +
    afterList()
  )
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
