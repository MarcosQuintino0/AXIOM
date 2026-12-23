import { esc, join } from './html.js'
import { icon, type IconName } from './icons.js'

/** Vertical blocks with the spacing used inside a panel or page. */
export function stack(...partsHtml: (string | false | undefined)[]) {
  return `<div class="stack">${join(...partsHtml)}</div>`
}

/** Neighbouring items that wrap when they do not fit. */
export function row(...partsHtml: (string | false | undefined)[]) {
  return `<div class="row">${join(...partsHtml)}</div>`
}

/** Main column and a support column that drops below on narrow screens. */
export function split(mainHtml: string, asideHtml: string) {
  return `<div class="split"><div class="split-main">${mainHtml}</div><div class="split-aside">${asideHtml}</div></div>`
}

/** The single h1 of a screen, with its context line and actions. */
export function pageHeader(props: { title: string; subtitle?: string; actionsHtml?: string }) {
  const subtitle = props.subtitle ? `<p>${esc(props.subtitle)}</p>` : ''
  const actions = props.actionsHtml ? `<div class="row">${props.actionsHtml}</div>` : ''
  return `<header class="page-head"><div><h1>${esc(props.title)}</h1>${subtitle}</div>${actions}</header>`
}

/** One subject with a title. Do not nest panels. */
export function panel(title: string, bodyHtml: string, asideHtml = '') {
  return `<section class="panel"><div class="panel-head"><h2>${esc(title)}</h2>${asideHtml}</div>${bodyHtml}</section>`
}

/** What is missing and, when there is one, the next step. */
export function empty(props: {
  title: string
  text?: string
  icon?: IconName
  actionHtml?: string
}) {
  const text = props.text ? `<p>${esc(props.text)}</p>` : ''
  return `<div class="empty">${icon(props.icon ?? 'list', 28)}<strong>${esc(props.title)}</strong>${text}${props.actionHtml ?? ''}</div>`
}
