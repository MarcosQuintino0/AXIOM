/** Biblioteca: documents, rules, tickets and code of the product, by module. */
import {
  blank,
  blockTitle,
  esc,
  href,
  icon,
  lucide,
  notice,
  sectionTitle,
  v2Link,
} from '../design/components.js'
import { plural } from '../format.js'
import { readProductKnowledge } from '../knowledge-link.js'
import type { KnowledgeModel } from '../knowledge-rules.js'
import { knowledge } from './knowledge.js'
import { reviewDate, sampleNotice, unreadBase } from './knowledge-parts.js'
import {
  deskItems,
  type LibraryItem,
  modelItems,
  noModule,
  search,
  shelves,
} from './library-items.js'
import type { MissionProps } from './mission-shared.js'
import type { Props } from './props.js'

/** One item opens in place, and its page has everything that was read about it. */
function document(item: LibraryItem, symbol: (typeof shelves)[number][2]) {
  const key = `item-${item.shelf}-${item.id}`.replaceAll(/[^\w-]/g, '_')
  const page = v2Link({
    href: item.href,
    label: 'Abrir página',
    icon: 'book-open',
    kind: 'link',
    name: `Abrir página de ${item.title}`,
  })
  return `<details class="v2-doc" id="${esc(key)}"><summary>${lucide(symbol, 19)}<span class="v2-entry-text"><strong>${esc(item.title)}</strong><small>${esc(item.detail)}</small></span>${item.markHtml}${lucide('chevron-down', 17)}</summary><p>${esc(item.text)}</p>${page}</details>`
}

function groups(items: LibraryItem[]) {
  return shelves
    .map(([shelf, title, symbol]) => {
      const own = items.filter((item) => item.shelf === shelf)
      if (!own.length) return ''
      const count = `<span class="v2-count">${own.length}</span>`
      return `<section class="v2-doc-group" aria-label="${title}">${blockTitle(symbol, title, count)}${own.map((item) => document(item, symbol)).join('')}</section>`
    })
    .join('')
}

/** Modules in the order in which they appear, with what has no module at the end. */
function modulesOf(items: LibraryItem[]) {
  const names = [...new Set(items.map((item) => item.module))]
  return names.toSorted((a, b) => Number(a === noModule) - Number(b === noModule))
}

const searchBar = (words: string) =>
  `<form class="v2-find" method="get" action="./" role="search"><input type="hidden" name="view" value="knowledge"><label class="search">${icon('search')}<span class="sr">Buscar na Biblioteca</span><input type="search" name="q" value="${esc(words)}" placeholder="Buscar regra, documento ou chamado" maxlength="100"></label><button type="submit" class="v2-btn v2-outline">Buscar</button></form>`

function found(items: LibraryItem[], words: string) {
  const matches = search(items, words)
  const clear = v2Link({ href: href('knowledge'), label: 'Limpar busca', icon: 'x', kind: 'link' })
  const title = `<div class="v2-section-title"><h2 role="status">${esc(plural(matches.length, 'resultado', 'resultados'))}</h2>${clear}</div>`
  const body = matches.length
    ? groups(matches)
    : blank({ icon: 'search', title: 'Nenhum resultado', text: 'Tente outra palavra.' })
  return `<section class="v2-surface">${title}${body}</section>`
}

function shelf(items: LibraryItem[], asked: string | null) {
  const names = modulesOf(items)
  const current = names.find((name) => name === asked) ?? names[0]
  if (current === undefined)
    return blank({ icon: 'library-big', title: 'Nenhum item nesta biblioteca' })
  const own = items.filter((item) => item.module === current)
  const link = (name: string) =>
    `<a class="v2-module" href="${esc(href('knowledge', { module: name }))}"${name === current ? ' aria-current="page"' : ''}>${lucide(name === current ? 'folder-open' : 'folder', 17)}${esc(name)}</a>`
  return `<div class="v2-library"><nav aria-label="Módulos"><strong>Módulos</strong>${names.map(link).join('')}</nav><section class="v2-shelf">${sectionTitle(current, own.length)}${groups(own)}</section></div>`
}

function library(props: Props, items: LibraryItem[]) {
  const words = (props.params.get('q') ?? '').trim().slice(0, 100)
  const body = words ? found(items, words) : shelf(items, props.params.get('module'))
  return searchBar(words) + body
}

/** What the base covers, and the plain lists with every state and date. */
function foot({ params, space }: Props, model: KnowledgeModel) {
  const base = `Base na revisão ${model.revision}, versão ${model.version}, consultada com a data ${reviewDate(model.asOf)}. Os agentes só usam regras aprovadas como resultado esperado.`
  const lists = params.has('q')
    ? ''
    : v2Link({
        href: href('knowledge', { tab: 'rules' }),
        label: 'Ver todas as regras em lista',
        icon: 'list',
        kind: 'link',
      })
  const link = space.product
    ? v2Link({
        href: href('repo-new'),
        label: 'Vincular repositório',
        icon: 'link',
        kind: 'link',
      })
    : ''
  const map = space.coverage?.map
    ? v2Link({
        ...{ href: href('coverage-library'), label: 'Regras do mapa de cobertura' },
        ...{ icon: 'list-tree', kind: 'link' },
      })
    : ''
  return `<p class="v2-fine">${esc(base)}</p><div class="v2-row">${lists}${map}${link}</div>`
}

/** Biblioteca of a product. The plain lists keep their own addresses. */
export function productLibrary(props: Props) {
  if (props.params.has('tab') || props.params.has('source')) return knowledge(props)
  const reading = readProductKnowledge(props.space, props.center?.registry.list())
  if (reading.state !== 'ready') return unreadBase(reading.state)
  const { model } = reading
  if (!model.revision) return knowledge(props)
  return `<div class="v2-wide stack">${sampleNotice(model)}${library(props, modelItems(model))}${foot(props, model)}</div>`
}

/** Biblioteca of the fictional product, read from its catalog. */
export function deskLibrary(props: MissionProps) {
  const sample = notice('idle', 'As regras, os documentos e os commits são fictícios.', {
    lead: 'Mercado Demo.',
    icon: 'flask',
  })
  return `<div class="v2-wide stack">${sample}${library(props, deskItems(props.desk))}</div>`
}
