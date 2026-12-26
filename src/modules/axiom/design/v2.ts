/** Pieces of the second version of the panel. Parameters ending in `Html` are trusted markup. */
import { esc } from './html.js'
import { lucide, type LucideName } from './lucide.js'
import type { Status, Tone } from './status.js'

/** The way to the page above. */
export const backLink = (href: string, label: string) =>
  `<a class="v2-link v2-back" href="${esc(href)}">${lucide('arrow-left', 16)}${esc(label)}</a>`

/** A quieter link beside the way back, such as the project of a run. */
export const crumbLink = (href: string, label: string, icon: LucideName = 'history') =>
  `<a class="v2-link v2-crumb" href="${esc(href)}">${lucide(icon, 15)}${esc(label)}</a>`

/** The way back and its neighbours, above the title. */
export const trail = (...linksHtml: string[]) => `<div class="v2-trail">${linksHtml.join('')}</div>`

/** The single h1 of a detail page. */
export function pageTitle(props: { title: string; subtitle?: string; actionsHtml?: string }) {
  const subtitle = props.subtitle ? `<p>${esc(props.subtitle)}</p>` : ''
  return `<header class="v2-page-title"><div><h1>${esc(props.title)}</h1>${subtitle}</div>${props.actionsHtml ?? ''}</header>`
}

/** Title of one block, with its icon and an optional state on the right. */
export const blockTitle = (icon: LucideName, title: string, asideHtml = '') =>
  `<div class="v2-block-title"><h2>${lucide(icon, 19)}${esc(title)}</h2>${asideHtml}</div>`

/** Title of a section of the main page, with its quantity. */
export function sectionTitle(title: string, count: number | undefined, asideHtml = '') {
  const total = count === undefined ? '' : `<span class="v2-count">${Number(count)}</span>`
  return `<div class="v2-section-title"><div class="v2-row"><h2>${esc(title)}</h2>${total}</div>${asideHtml}</div>`
}

/** Framed area of a page. The content is trusted markup. */
export const surface = (html: string, className = '') =>
  `<section class="v2-surface${className && ' ' + esc(className)}">${html}</section>`

/** State in icon and word. */
export const mark = (tone: Tone, icon: LucideName, label: string) =>
  `<span class="v2-status tone-${tone}">${lucide(icon, 16)}${esc(label)}</span>`

const toneIcons: Record<Tone, LucideName> = {
  pass: 'circle-check',
  fail: 'circle-x',
  warn: 'circle-help',
  run: 'loader-circle',
  idle: 'minus',
}
/** The known status of a domain with the icons of this version. */
export const statusMark = ({ tone, label }: Pick<Status, 'tone' | 'label'>) =>
  mark(tone, toneIcons[tone], label)

export interface SheetEntry {
  href: string
  title: string
  detail: string
  icon?: LucideName
  asideHtml?: string
}
/** One row that opens an item. */
export const sheetEntry = ({ href, title, detail, icon, asideHtml = '' }: SheetEntry) =>
  `<a class="v2-entry" href="${esc(href)}">${icon ? lucide(icon, 19) : ''}<span class="v2-entry-text"><strong>${esc(title)}</strong><small>${esc(detail)}</small></span>${asideHtml}${lucide('chevron-right', 16)}</a>`

/** List that groups the rows made by `sheetEntry`. */
export const sheet = (itemsHtml: string[]) => `<div class="v2-sheet">${itemsHtml.join('')}</div>`

/** What the test expected and what it got. An absent value is said, never left blank. */
export function sideBySide(expected: string, observed: string, diverged: boolean) {
  const box = (name: string, text: string, off: boolean) =>
    `<div${off ? ' class="v2-off"' : ''}><small>${name}</small><strong>${esc(text || 'Não informado')}</strong></div>`
  return `<div class="v2-compare">${box('Esperado', expected, false)}${box('Obtido', observed, diverged)}</div>`
}

/** What is missing and, when there is one, the next step. */
export function blank(props: {
  icon: LucideName
  title: string
  text?: string
  actionHtml?: string
}) {
  const text = props.text ? `<p>${esc(props.text)}</p>` : ''
  return `<div class="v2-blank">${lucide(props.icon, 25)}<div><strong>${esc(props.title)}</strong>${text}</div>${props.actionHtml ?? ''}</div>`
}

type ActionKind = 'primary' | 'outline' | 'soft' | 'link'
interface ActionProps {
  label: string
  icon?: LucideName
  kind?: ActionKind
  compact?: boolean
  /** Accessible name, when the visible one does not tell the item. */
  name?: string
}
const classOf = ({ kind = 'outline', compact }: ActionProps) =>
  (kind === 'link' ? 'v2-link' : `v2-btn v2-${kind}`) + (compact ? ' v2-compact' : '')
const inner = ({ icon, label }: ActionProps) => (icon ? lucide(icon, 16) : '') + esc(label)
const named = ({ name }: ActionProps) => (name ? ` aria-label="${esc(name)}"` : '')

/** A link that takes the person to another page. */
export const v2Link = (props: ActionProps & { href: string }) =>
  `<a class="${classOf(props)}" href="${esc(props.href)}"${named(props)}>${inner(props)}</a>`

/** The submit button of a form that changes something. */
const v2Submit = (props: ActionProps) =>
  `<button type="submit" class="${classOf(props)}"${named(props)}>${inner(props)}</button>`

export interface V2Form extends ActionProps {
  csrf: string
  op: string
  id: string
  /** Extra hidden fields. */
  fields?: Record<string, string>
  /** Visible fields before the button. */
  bodyHtml?: string
}
/** A POST form with the hidden fields the server requires and one submit button. */
export function v2Form({ csrf, op, id, fields = {}, bodyHtml = '', ...action }: V2Form) {
  const hidden = Object.entries({ csrf, op, id, ...fields })
    .map(([name, value]) => `<input type="hidden" name="${esc(name)}" value="${esc(value)}">`)
    .join('')
  return `<form method="post" action="./">${hidden}${bodyHtml}${v2Submit(action)}</form>`
}

/** The main action and, joined to it, the arrow that opens its options. */
export function splitAction(actionHtml: string, options: { href: string; name: string }) {
  return `<div class="v2-split">${actionHtml}<a class="v2-btn v2-arrow" href="${esc(options.href)}" aria-label="${esc(options.name)}" title="${esc(options.name)}">${lucide('chevron-down', 15)}</a></div>`
}

/** Coloured square with the kind of an item, also written next to it. */
export const symbol = (icon: LucideName, look = 0) =>
  `<span class="v2-symbol v2-look-${look % 4}">${lucide(icon, 21)}</span>`
