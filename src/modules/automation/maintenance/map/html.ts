import { redact } from '../../../../context/safety.js'
import { escapeHtml } from '../../../dashboard/html.js'
import { icon, type IconName } from './icons.js'
import { label, symbol } from './labels.js'
import type { CellStatus } from './model.js'

const CELL_ICONS: Record<CellStatus, IconName> = {
  proven: 'check',
  failed: 'cross',
  doubtful: 'question',
  gap: 'minus',
  declared: 'approx',
  'not-applicable': 'slash',
  recommended: 'plus',
  'not-assessed': 'dots',
}

/** Drawing of a matrix state. Its shape alone tells the states apart. */
export const cellIcon = (status: CellStatus) => icon(CELL_ICONS[status])

function isCellStatus(code: string): code is CellStatus {
  return Object.hasOwn(CELL_ICONS, code)
}

/** Every piece of input text goes through redaction and escaping before reaching the page. */
export function esc(value: unknown): string {
  return escapeHtml(redact(String(value ?? '')))
}

/** A status with symbol, words and colour class. A total is added when it is given. */
export function chip(
  group: 'status' | 'proof' | 'cell' | 'severity' | 'coverageState',
  code: string,
  total?: number,
) {
  const mark =
    group === 'cell' && isCellStatus(code)
      ? cellIcon(code)
      : `<span aria-hidden="true">${esc(symbol(group, code))}</span>`
  return (
    `<span class="chip ${esc(code)}">${mark} ` +
    `${esc(label(group, code))}${total === undefined ? '' : ` <b>${total}</b>`}</span>`
  )
}

/** Small neutral label. The text is escaped here. */
export function tag(text: string, className = '') {
  return `<span class="tag${className ? ' ' + className : ''}">${esc(text)}</span>`
}

/** A number followed by the right Portuguese form of the noun. */
export function plural(total: number, one: string, many: string) {
  return `${total} ${total === 1 ? one : many}`
}

/** A list, or the sentence that explains why it is empty. Items are ready HTML. */
export function list(items: string[], empty: string, className = '') {
  if (!items.length) return `<p class="empty">${esc(empty)}</p>`
  const attribute = className ? ` class="${className}"` : ''
  return `<ul${attribute}>${items.map((item) => `<li>${item}</li>`).join('')}</ul>`
}

/** Term and description pairs. Descriptions are ready HTML. */
export function facts(pairs: [string, string][]) {
  const rows = pairs.map(([term, value]) => `<div><dt>${esc(term)}</dt><dd>${value}</dd></div>`)
  return `<dl class="facts">${rows.join('')}</dl>`
}

/** A collapsed block. The summary and body are ready HTML. */
export function fold(summary: string, body: string, className = '') {
  const attribute = className ? ` class="${className}"` : ''
  return `<details${attribute}><summary>${summary}</summary><div class="body">${body}</div></details>`
}

/** A titled page region reachable from the navigation. */
export function section(id: string, title: string, body: string, intro = '') {
  return (
    `<section id="${id}" aria-labelledby="${id}-title"><h2 id="${id}-title">${esc(title)}</h2>` +
    `${intro ? `<p class="intro">${esc(intro)}</p>` : ''}${body}</section>`
  )
}

/** HTTP method as a badge followed by the path, or the plain name when there is no method. */
export function endpoint(name: string) {
  const [, method, path] = /^([A-Z]+)\s+(.+)$/u.exec(name) ?? []
  if (!method || !path) return `<code class="path">${esc(name)}</code>`
  return `<span class="method ${method.toLowerCase()}">${esc(method)}</span> <code class="path">${esc(path)}</code>`
}
