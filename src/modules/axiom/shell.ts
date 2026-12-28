import type { Notice } from './center.js'
import { mark, wordmark } from './design/brand.js'
import { notice } from './design/feedback.js'
import { esc, href } from './design/html.js'
import { lucide, type LucideName } from './design/lucide.js'
import { styles } from './design/styles.js'
import { v2Form } from './design/v2.js'
import { when } from './format.js'
import { script, themeScript } from './script.js'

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
  /** Investigations that wait for the person. */
  waiting: number
  message?: Notice | undefined
  /** Address of the simulated investigations. Without it the menu opens the recorded ones. */
  missions?: string | undefined
  product: string
  demo: boolean
  updated: string
  /** Menu entry to mark as current. */
  current: string
  /** Address of the page above, for a page that does not bring its own way back. */
  above?: { view: string; label: string } | undefined
  live: boolean
  /** Whether the top line shows the reading of the pipelines. */
  reading?: boolean
  /** Change in the coverage map that waits for the person. */
  alertHtml?: string
  nonce: string
  contentHtml: string
}

const titles: ReadonlyMap<string, string> = new Map([
  ['home', 'Painel'],
  ['missions', 'Investigações'],
  ['release-notes', 'Release Notes'],
  ['knowledge', 'Biblioteca'],
  ['repos', 'Repositórios'],
  ['settings', 'Configurações'],
])

function item(props: ShellProps, view: string, symbol: LucideName, address = href(view)) {
  const current = props.current === view ? ' aria-current="page"' : ''
  const count =
    view === 'missions' && props.waiting
      ? `<span class="count">${props.waiting}<span class="sr"> esperando você</span></span>`
      : ''
  return `<a href="${esc(address)}"${current}>${lucide(symbol, 19)}${titles.get(view)}${count}</a>`
}

function navigation(props: ShellProps) {
  const entries = [
    item(props, 'home', 'layout-dashboard'),
    item(props, 'missions', 'scan-search', props.missions ?? href('reports')),
    item(props, 'release-notes', 'scroll-text'),
    item(props, 'knowledge', 'library-big'),
    item(props, 'repos', 'git-branch'),
  ]
  return `<nav aria-label="Principal">${entries.join('')}</nav><div class="rail-foot">${item(props, 'settings', 'settings')}</div>`
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => [...word][0] ?? '')
    .join('')
    .toUpperCase()

/** Products never share a screen: each link goes to the address of one product. */
function switcher(props: ShellProps) {
  const entry = ({ name, address, current }: ProductLink) =>
    `<li><a href="${esc(address)}"${current ? ' aria-current="true"' : ''}>${esc(name)}</a></li>`
  const add = `<li><a href="${esc(href('product-new'))}">Cadastrar produto</a></li>`
  return `<details class="switcher"><summary><span class="avatar" aria-hidden="true">${esc(initials(props.product))}</span><span><strong>${esc(props.product)}</strong><small>Produto atual</small></span></summary><ul>${props.products.map(entry).join('')}${add}</ul></details>`
}

const rail = (props: ShellProps) =>
  `<aside id="side" class="rail"><a href="./" class="brand" aria-label="AXIOM, ir ao Painel">${mark(29)}${wordmark(17)}</a>${switcher(props)}${navigation(props)}</aside>`

/** When the pipelines were last read, and the way to read them again. */
function reading(props: ShellProps) {
  if (props.current !== 'home' || props.reading === false) return ''
  const lead = props.stale ? 'Leitura antiga' : 'Última leitura'
  const refresh = v2Form({
    csrf: props.nonce,
    op: 'sync',
    id: '',
    label: 'Atualizar',
    icon: 'refresh-cw',
    kind: 'link',
  })
  return `<span class="read${props.stale ? ' stale' : ''}">${lead}: ${when(props.updated)}</span>${refresh}`
}

/** The section only becomes the title of the page when the content does not bring one. */
function topbar(props: ShellProps) {
  const name = titles.get(props.current) ?? 'Painel'
  const title = /<h1[\s>]/.test(props.contentHtml) ? `<p>${name}</p>` : `<h1>${name}</h1>`
  const env = props.demo ? '<span class="env">Demonstração</span>' : ''
  return `<header class="topbar"><div><button type="button" id="menu" class="icon-btn" aria-label="Menu" aria-expanded="false" aria-controls="side">${lucide('menu')}</button>${title}${env}</div><div>${props.alertHtml ?? ''}${reading(props)}<button type="button" id="theme" class="icon-btn" aria-label="Tema claro" title="Tema claro">${lucide('sun')}${lucide('moon')}</button></div></header>`
}

function above({ above: page }: ShellProps) {
  if (!page) return ''
  return `<nav class="v2-above" aria-label="Página anterior"><a class="v2-link v2-back" href="${esc(href(page.view))}">${lucide('arrow-left', 16)}${esc(page.label)}</a></nav>`
}

/** The page frame shared by every screen: menu, top line, content and scripts. */
export function shell(props: ShellProps) {
  const nonce = esc(props.nonce)
  const message = props.message ? notice(props.message.tone, props.message.text) : ''
  return `<!doctype html><html lang="pt-BR" data-palette="azul"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AXIOM · ${esc(props.product)}</title><link rel="icon" type="image/svg+xml" href="/favicon.svg"><style>${styles}</style><script nonce="${nonce}">${themeScript}</script></head>
<body><a class="skip" href="#content">Ir para o conteúdo</a>${rail(props)}<div id="shade"></div><div class="app">${topbar(props)}<main id="content" tabindex="-1" data-live="${props.live}">${message}${above(props)}${props.contentHtml}</main></div><script nonce="${nonce}">${script}</script></body></html>`
}
