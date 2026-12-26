/** Investigações: tickets and automated tests apart, each one by what it needs now. */
import {
  blank,
  blockTitle,
  esc,
  href,
  icon,
  lucide,
  type LucideName,
  sectionTitle,
  sheetEntry,
  v2Link,
} from '../design/components.js'
import { part } from '../design/v2-detail.js'
import {
  type Group,
  listAddress,
  type Origin,
  type Place,
  placeOf,
  withPlace,
} from '../list-place.js'
import {
  failureRows,
  type InboxLink,
  type InboxRow,
  searchRows,
  ticketRows,
} from './mission-inbox.js'
import type { MissionProps } from './mission-shared.js'

const groups: [Group, LucideName, string][] = [
  ['waiting', 'user-round-check', 'Esperam você'],
  ['running', 'activity', 'Em andamento'],
  ['done', 'check-check', 'Concluídas'],
  ['cancelled', 'circle-stop', 'Canceladas'],
]
const origins: [Origin, LucideName, string][] = [
  ['tickets', 'clipboard-list', 'Chamados'],
  ['automations', 'workflow', 'Automações'],
]
const everything: Place = { state: '', words: '' }
const count = (total: number) => `<span class="v2-count">${total}</span>`

const entryOf = (item: InboxLink & { icon?: LucideName }, place: Place) =>
  sheetEntry({
    href: withPlace(item.href, place),
    title: item.title,
    detail: item.detail,
    asideHtml: item.markHtml,
    ...(item.icon && { icon: item.icon }),
  })

/** One attempt has no history: the row already opens it. */
function historyOf({ key, history, historyLabel }: InboxRow, place: Place) {
  if (history.length < 2) return ''
  const items = history.map((entry) => `<li>${entryOf(entry, place)}</li>`).join('')
  return `<details class="v2-inbox-history" id="history-${esc(key)}"><summary>${esc(historyLabel)}</summary><ul>${items}</ul></details>`
}

function rowOf(row: InboxRow, place: Place) {
  const pending = row.pending.map((item) => {
    const link = v2Link({
      href: withPlace(item.href, place),
      label: item.label,
      icon: 'arrow-right',
      kind: 'link',
      name: `${item.label} · ${row.title}`,
    })
    return `<p class="v2-inbox-pending"><span>${esc(item.text)}</span>${link}</p>`
  })
  return `<li class="v2-inbox-row">${entryOf(row, place)}${pending.join('')}${historyOf(row, place)}</li>`
}

function section(rows: InboxRow[], place: Place, [group, symbol, title]: (typeof groups)[number]) {
  const own = rows.filter((row) => row.group === group)
  if (!own.length || (place.state && place.state !== group)) return ''
  const items = own.map((row) => rowOf(row, place)).join('')
  return `<section class="v2-doc-group" aria-label="${title}">${blockTitle(symbol, title, count(own.length))}<ul class="v2-inbox">${items}</ul></section>`
}

/** A situation without rows is not offered, unless it is the one being shown. */
function filters(rows: InboxRow[], origin: Origin, place: Place) {
  const option = (state: Place['state'], label: string, total: number) => {
    const chosen = state === place.state
    if (!total && !chosen) return ''
    const address = esc(listAddress(origin, { ...place, state }))
    return `<a class="v2-toggle" href="${address}"${chosen ? ' aria-current="true"' : ''}>${label} ${count(total)}</a>`
  }
  const options = groups.map(([group, , title]) =>
    option(group, title, rows.filter((row) => row.group === group).length),
  )
  return `<nav class="v2-inbox-filters" aria-label="Situação">${option('', 'Todas', rows.length)}${options.join('')}</nav>`
}

function searchBar(origin: Origin, { state, words }: Place) {
  const kept = Object.entries({ view: 'missions', origin, ...(state && { state }) })
    .map(([name, value]) => `<input type="hidden" name="${name}" value="${esc(value)}">`)
    .join('')
  return `<form class="v2-find" method="get" action="./" role="search">${kept}<label class="search">${icon('search')}<span class="sr">Buscar nas investigações</span><input type="search" name="q" value="${esc(words)}" placeholder="Buscar por número, título ou versão" maxlength="100"></label><button type="submit" class="v2-btn v2-outline">Buscar</button></form>`
}

/** Nothing matches the filters, or nothing was investigated yet. They are not the same. */
function nothing(origin: Origin, place: Place) {
  if (place.state || place.words)
    return blank({
      icon: 'search',
      title: 'Nenhuma investigação com estes filtros',
      actionHtml: v2Link({
        href: listAddress(origin, everything),
        label: 'Limpar filtros',
        icon: 'x',
        kind: 'link',
      }),
    })
  const tickets = origin === 'tickets'
  return blank({
    icon: 'scan-search',
    title: tickets ? 'Nenhum chamado investigado' : 'Nenhuma automação investigada',
    text: tickets ? 'Comece por um chamado.' : 'Comece por um teste com falha.',
    actionHtml: v2Link({ href: href('home'), label: 'Ir ao painel', kind: 'primary' }),
  })
}

/** Origin of the address. Without one, automations open only when there is no ticket. */
function originOf(params: URLSearchParams, rows: Record<Origin, InboxRow[]>): Origin {
  const asked = origins.find(([origin]) => origin === params.get('origin'))
  if (asked) return asked[0]
  return !rows.tickets.length && rows.automations.length ? 'automations' : 'tickets'
}

function originsNav(rows: Record<Origin, InboxRow[]>, current: Origin) {
  const links = origins.map(([origin, symbol, title]) => {
    const here = origin === current ? ' aria-current="page"' : ''
    const address = esc(listAddress(origin, everything))
    return `<a class="v2-module" href="${address}"${here}>${lucide(symbol, 17)}${title}${count(rows[origin].length)}</a>`
  })
  return `<nav aria-label="Origem"><strong>Origem</strong>${links.join('')}</nav>`
}

/** The list of investigations. The search stays outside of the region that refreshes. */
export function missionQueue({ desk, space, params }: MissionProps) {
  const rows = { tickets: ticketRows(desk), automations: failureRows(space.options.failures) }
  const origin = originOf(params, rows)
  const place = placeOf(params)
  const found = searchRows(rows[origin], place.words)
  const title = origins.find(([name]) => name === origin)?.[2] ?? ''
  const choose = rows[origin].length ? filters(found, origin, place) : ''
  const body = groups.map((group) => section(found, place, group)).join('')
  const shelf = `<section class="v2-shelf" aria-label="${title}">${sectionTitle(title, undefined)}${choose}${body || nothing(origin, place)}</section>`
  const list = `<div class="v2-library v2-inbox-page">${originsNav(rows, origin)}${shelf}</div>`
  return `<div class="v2-wide"><h1 class="sr">Investigações</h1>${searchBar(origin, place)}${part('list', list)}</div>`
}
