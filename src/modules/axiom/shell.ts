import { mark, wordmark } from './design/brand.js'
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
      ['activities', 'Minhas atividades', 'list'],
      ['investigations', 'Investigações', 'search'],
      ['reports', 'Relatórios', 'doc'],
    ],
  ],
  [
    'Testes',
    [
      ['suites', 'Automações', 'layers'],
      ['runs', 'Execuções', 'clock'],
      ['repos', 'Repositórios', 'branch'],
    ],
  ],
  [
    'Sistema',
    [
      ['agents', 'Agentes', 'term'],
      ['connections', 'Integrações', 'plug'],
    ],
  ],
]

export interface ShellProps {
  product: string
  demo: boolean
  updated: string
  /** Menu entry to mark as current. */
  current: string
  live: boolean
  nonce: string
  contentHtml: string
}

function navigation(current: string) {
  const item = ([view, label, symbol]: Page) =>
    `<a href="${esc(href(view))}"${view === current ? ' aria-current="page"' : ''}>${icon(symbol)}${label}</a>`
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

function rail(props: ShellProps, profile: string) {
  return `<aside id="side" class="rail"><a href="/" class="brand" aria-label="AXIOM, ir ao Panorama">${mark(30)}${wordmark(17)}</a><div class="product"><span class="avatar" aria-hidden="true">${esc(initials(props.product))}</span><div><strong>${esc(props.product)}</strong><small>${profile}</small></div></div>${navigation(props.current)}</aside>`
}

function topbar(props: ShellProps, profile: string) {
  return `<div class="topbar"><button type="button" id="menu" class="btn btn-quiet" aria-label="Menu" aria-expanded="false" aria-controls="side">${icon('menu')}</button><a href="/" class="top-brand" aria-label="AXIOM, ir ao Panorama">${mark(24)}${wordmark(14)}</a><a href="/" class="top-product">${esc(props.product)}</a><span class="env">${profile}</span><span class="read">Última leitura: ${when(props.updated)}</span><button type="button" id="theme" class="btn btn-quiet">${icon('sun')}${icon('moon')}<span>Tema claro</span></button></div>`
}

/** The page frame shared by every screen: menu, top line, content and scripts. */
export function shell(props: ShellProps) {
  const profile = props.demo ? 'Laboratório sintético' : 'Perfil local'
  const nonce = esc(props.nonce)
  return `<!doctype html><html lang="pt-BR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AXIOM · ${esc(props.product)}</title><link rel="icon" type="image/svg+xml" href="/favicon.svg"><style>${styles}</style><script nonce="${nonce}">${themeScript}</script></head>
<body><a class="skip" href="#content">Ir para o conteúdo</a><div class="app">${rail(props, profile)}${topbar(props, profile)}<main id="content" tabindex="-1" data-live="${props.live}">${props.contentHtml}</main></div><script nonce="${nonce}">${script}</script></body></html>`
}
