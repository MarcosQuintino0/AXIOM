import type { Notice } from './center.js'
import { mark, wordmark } from './design/brand.js'
import { notice } from './design/feedback.js'
import { esc, href } from './design/html.js'
import { icon, type IconName } from './design/icons.js'
import { styles } from './design/styles.js'
import { when } from './format.js'
import { script, themeScript } from './script.js'

type Page = readonly [view: string, label: string, symbol: IconName]

const groups: readonly (readonly [string, readonly Page[]])[] = [
  [
    'Trabalho',
    [
      ['home', 'Panorama', 'grid'],
      ['activities', 'Chamados', 'list'],
      ['missions', 'Investigações', 'jobs'],
      ['reports', 'Pareceres', 'doc'],
      ['knowledge', 'Knowledge Core', 'layers'],
    ],
  ],
  [
    'Testes',
    [
      ['suites', 'Automações', 'term'],
      ['runs', 'Execuções', 'clock'],
    ],
  ],
  [
    'Configurar',
    [
      ['products', 'Produtos', 'grid'],
      ['repos', 'Repositórios', 'branch'],
      ['connections', 'Conexões', 'plug'],
    ],
  ],
]

interface ProductLink {
  name: string
  address: string
  current: boolean
}

export interface ShellProps {
  /** Every product of this computer, for the switcher. */
  products: ProductLink[]
  /** The last reading is old enough to deserve a warning. */
  stale: boolean
  /** Tickets that nobody has analysed yet. */
  waiting: number
  message?: Notice | undefined
  /** Address of the simulated investigations. Without it the menu has no such entry. */
  missions?: string | undefined
  product: string
  demo: boolean
  updated: string
  /** Menu entry to mark as current. */
  current: string
  /** Name of a page inside the current menu entry. It never comes from the address. */
  leaf?: string | undefined
  live: boolean
  nonce: string
  contentHtml: string
}

function navigation({ current, waiting, missions }: ShellProps) {
  const address = (view: string) => (view === 'missions' ? missions : href(view))
  const count = (view: string) =>
    view === 'activities' && waiting
      ? `<span class="count">${waiting}<span class="sr"> para analisar</span></span>`
      : ''
  const item = ([view, label, symbol]: Page) => {
    const target = address(view)
    if (!target) return ''
    return `<a href="${esc(target)}"${view === current ? ' aria-current="page"' : ''}>${icon(symbol)}${label}${count(view)}</a>`
  }
  const group = ([name, pages]: (typeof groups)[number]) =>
    `<div class="group"><p>${name}</p>${pages.map(item).join('')}</div>`
  return `<nav aria-label="Principal">${groups.map(group).join('')}</nav>`
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => [...word][0] ?? '')
    .join('')
    .toUpperCase()

/** Products never share a screen: each link goes to the address of one product. */
function switcher(props: ShellProps, profile: string) {
  const item = ({ name, address, current }: ProductLink) =>
    `<li><a href="${esc(address)}"${current ? ' aria-current="true"' : ''}>${esc(name)}</a></li>`
  const add = `<li><a href="${esc(href('product-new'))}">Cadastrar produto</a></li>`
  return `<details class="switcher"><summary><span class="avatar" aria-hidden="true">${esc(initials(props.product))}</span><span><strong>${esc(props.product)}</strong><small>${profile}</small></span></summary><ul>${props.products.map(item).join('')}${add}</ul></details>`
}

function rail(props: ShellProps, profile: string) {
  return `<aside id="side" class="rail"><a href="./" class="brand" aria-label="AXIOM, ir ao Panorama">${mark(30)}${wordmark(17)}</a>${switcher(props, profile)}${navigation(props)}</aside>`
}

/** Where the page is: product, menu entry and inner page. The Panorama is the product itself. */
function crumbs({ product, current, leaf }: ShellProps) {
  const top = `<a href="./" class="top-product">${esc(product)}</a>`
  const entry = groups.flatMap(([, pages]) => pages).find(([view]) => view === current)
  if (!entry || current === 'home') return top
  const [view, label] = entry
  const here = `<span aria-current="page">${esc(leaf ?? label)}</span>`
  const above = leaf ? [top, `<a href="${esc(href(view))}">${esc(label)}</a>`] : [top]
  const path = [...above, here].join('<span aria-hidden="true">/</span>')
  return `<nav class="crumbs" aria-label="Caminho">${path}</nav>`
}

function topbar(props: ShellProps, profile: string) {
  return `<div class="topbar"><button type="button" id="menu" class="btn btn-quiet" aria-label="Menu" aria-expanded="false" aria-controls="side">${icon('menu')}</button><a href="./" class="top-brand" aria-label="AXIOM, ir ao Panorama">${mark(24)}${wordmark(14)}</a>${crumbs(props)}<span class="env">${profile}</span><span class="read${props.stale ? ' stale' : ''}">${props.stale ? 'Leitura antiga' : 'Última leitura'}: ${when(props.updated)}</span><button type="button" id="theme" class="btn btn-quiet">${icon('sun')}${icon('moon')}<span>Tema claro</span></button></div>`
}

/** The page frame shared by every screen: menu, top line, content and scripts. */
export function shell(props: ShellProps) {
  const profile = props.demo ? 'Laboratório sintético' : 'Produto de laboratório'
  const nonce = esc(props.nonce)
  return `<!doctype html><html lang="pt-BR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AXIOM · ${esc(props.product)}</title><link rel="icon" type="image/svg+xml" href="/favicon.svg"><style>${styles}</style><script nonce="${nonce}">${themeScript}</script></head>
<body><a class="skip" href="#content">Ir para o conteúdo</a><div class="app">${rail(props, profile)}${topbar(props, profile)}<main id="content" tabindex="-1" data-live="${props.live}">${props.message ? notice(props.message.tone, props.message.text) : ''}${props.contentHtml}</main></div><script nonce="${nonce}">${script}</script></body></html>`
}
