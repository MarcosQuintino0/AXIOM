/** Pieces of the screens that list registered things: repositories, rules and sources. */
import type { Filter } from './evolution.js'
import { esc } from './html.js'
import { icon, type IconName } from './icons.js'
import type { Tone } from './status.js'

/** Coloured square that tells the kind of an item. The kind is also written next to it. */
export function tile(name: IconName, tone: Tone) {
  return `<span class="tile tone-${tone}" aria-hidden="true">${icon(name)}</span>`
}

/** First cell of a list: tile, name (or its link) and one quieter line. */
export function asset(tileHtml: string, titleHtml: string, detail: string) {
  return `<span class="asset">${tileHtml}<span class="two"><span>${titleHtml}</span><small>${esc(detail)}</small></span></span>`
}

/** Last cell of a row that opens an item. The link itself stays in the first cell. */
export const rowArrow = () => `<span class="row-arrow">${icon('arrow')}</span>`

/** Views of the same subject, with their quantities. Each one has its own address. */
export function tabs(label: string, items: Filter[]) {
  const item = (tab: Filter) =>
    `<a href="${esc(tab.href)}"${tab.current ? ' aria-current="page"' : ''}>${esc(tab.label)}${tab.count === undefined ? '' : ` <span>${Number(tab.count)}</span>`}</a>`
  return `<nav class="tabs" aria-label="${esc(label)}">${items.map(item).join('')}</nav>`
}

export interface SearchFormProps {
  label: string
  placeholder: string
  value: string
  /** Fields that keep the person on the same screen, such as `view`. */
  keep: Record<string, string>
}

/** Search answered by the server. The text stays in the address and works without scripts. */
export function searchForm(props: SearchFormProps) {
  const kept = Object.entries(props.keep)
    .map(([name, value]) => `<input type="hidden" name="${esc(name)}" value="${esc(value)}">`)
    .join('')
  return `<form method="get" action="./" role="search" class="search">${kept}<button type="submit" aria-label="Buscar">${icon('search')}</button><input type="search" name="q" maxlength="100" value="${esc(props.value)}" aria-label="${esc(props.label)}" placeholder="${esc(props.placeholder)}"></form>`
}

/** How to read the item on screen, in one title and one sentence. Quieter than the banner. */
export function statement(tone: Tone, symbol: IconName, title: string, text: string) {
  return `<section class="statement tone-${tone}">${icon(symbol)}<div><h2>${esc(title)}</h2><p>${esc(text)}</p></div></section>`
}
