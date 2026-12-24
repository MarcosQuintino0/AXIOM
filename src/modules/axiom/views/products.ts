import { entry, href, linkButton, notice, pageHeader, panel, row } from '../design/components.js'
import { plural } from '../format.js'
import { automations } from '../health.js'
import type { Workspace } from '../workspace.js'
import type { Props } from './props.js'
import { mark } from './setup-parts.js'

interface Item {
  name: string
  address: string
  demo: boolean
  space: Workspace
}

const kind = ({ demo, space }: Item) => {
  if (demo) return 'Dados de exemplo'
  return space.product ? 'Produto de laboratório' : 'Perfil local'
}

function repositories({ product, profile }: Workspace) {
  const total = product ? product.repositories.length : profile.sources.projects.length
  return plural(total, 'repositório', 'repositórios')
}

/** A ticket source that failed is not the same as having no tickets. */
function openTickets(space: Workspace) {
  const closed = new Set(space.arrivals().flatMap((item) => (item.closed ? [item.id] : [])))
  const { tickets, gaps } = space.snapshot
  const open = tickets.filter((ticket) => !closed.has(ticket.id)).length
  if (!open && gaps.some((gap) => gap.startsWith('Zoho'))) return 'chamados sem leitura'
  return plural(open, 'chamado aberto', 'chamados abertos')
}

/** Never green: no failure read is not proof that everything passed. */
function health(space: Workspace) {
  const items = automations(space)
  const failing = items.filter((item) => item.failures > 0).length
  if (failing)
    return mark('fail', 'x', plural(failing, 'automação com falha', 'automações com falha'))
  if (!items.length) return mark('idle', 'dash', 'Sem automações')
  if (items.some((item) => !item.latest)) return mark('warn', 'warn', 'Falta leitura')
  return mark('idle', 'dash', 'Nenhuma falha lida')
}

const line = (current: Workspace) => (item: Item) =>
  entry({
    href: item.address,
    title: item.name,
    detail: `${kind(item)} · ${repositories(item.space)} · ${openTickets(item.space)}`,
    asideHtml: row(item.space === current && mark('idle', 'check', 'Em uso'), health(item.space)),
  })

/** Produtos. */
export function products({ space, center }: Props) {
  const items = center?.entries() ?? [
    { name: space.profile.product, address: './', demo: space.options.demo, space },
  ]
  return (
    pageHeader({
      title: 'Produtos',
      subtitle: 'Cada produto tem repositórios, chamados e histórico separados',
      actionsHtml: linkButton({
        href: href('product-new'),
        label: 'Cadastrar produto',
        kind: 'primary',
      }),
    }) +
    panel('Seus produtos', `<div>${items.map(line(space)).join('')}</div>`) +
    notice('idle', 'Os produtos nunca compartilham chamados, pipelines nem histórico.', {
      icon: 'lock',
    })
  )
}
