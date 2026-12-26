import { esc, join } from './html.js'
import { statusOf, type Tone } from './status.js'

export interface Column {
  label: string
  align?: 'end'
  /** Leave the column out on phones, so the result stays visible without scrolling. */
  optional?: boolean
  /** Name the column only for screen readers, when its cells already explain themselves. */
  quiet?: boolean
}

const headText = ({ label, quiet }: Column) =>
  quiet ? `<span class="sr">${esc(label)}</span>` : esc(label)

const cellClass = (column: Column | undefined) => {
  const names = [column?.align === 'end' && 'end', column?.optional && 'optional'].filter(Boolean)
  return names.length ? ` class="${names.join(' ')}"` : ''
}

/** Comparable columns. The first cell of each row identifies the item. Cells are markup. */
export function table(props: { label: string; columns: Column[]; rowsHtml: string[][] }) {
  const head = props.columns
    .map((column) => `<th scope="col"${cellClass(column)}>${headText(column)}</th>`)
    .join('')
  const cell = (html: string, position: number) => {
    const attributes = cellClass(props.columns[position])
    return position ? `<td${attributes}>${html}</td>` : `<th scope="row"${attributes}>${html}</th>`
  }
  const body = props.rowsHtml.map((cells) => `<tr>${cells.map(cell).join('')}</tr>`).join('')
  return `<div class="table-box" role="region" tabindex="0" aria-label="${esc(props.label)}"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`
}

/** Title and a quieter second line, for table cells and lists. */
export function twoLines(titleHtml: string, detail: string) {
  return `<span class="two"><span>${titleHtml}</span><small>${esc(detail)}</small></span>`
}

/** Text that is copied from a system, such as a commit or an address. */
export function code(text: string) {
  return `<code>${esc(text)}</code>`
}

export type Fact = { name: string } & ({ value: string } | { valueHtml: string })

/** Up to six short pairs of name and value. */
export function facts(items: Fact[]) {
  const pairs = items
    .map((item) => {
      const value = 'valueHtml' in item ? item.valueHtml : esc(item.value)
      return `<div><dt>${esc(item.name)}</dt><dd>${value}</dd></div>`
    })
    .join('')
  return `<dl class="facts">${pairs}</dl>`
}

export interface EntryProps {
  title: string
  detail?: string
  href?: string
  leadHtml?: string
  asideHtml?: string
  className?: string
}

/** One item of a list. With an address the whole item is a link with the class `entry`. */
export function entry(props: EntryProps) {
  const tag = props.href === undefined ? 'div' : 'a'
  const address = props.href === undefined ? '' : ` href="${esc(props.href)}"`
  const names = join('entry', props.className && ' ' + esc(props.className))
  const detail = props.detail ? `<small>${esc(props.detail)}</small>` : ''
  return `<${tag} class="${names}"${address}>${props.leadHtml ?? ''}<div class="entry-text"><b>${esc(props.title)}</b>${detail}</div>${props.asideHtml ?? ''}</${tag}>`
}

export interface Segment {
  tone: Tone
  count: number
  label: string
}

const priority: Tone[] = ['fail', 'warn', 'run', 'idle', 'pass']

/** Proportional bar with number and word. What needs a decision comes first; zeros are hidden. */
export function summary(title: string, segments: Segment[]) {
  const parts = segments
    .filter((segment) => segment.count > 0)
    .toSorted((a, b) => priority.indexOf(a.tone) - priority.indexOf(b.tone))
    .map(
      (segment) =>
        `<li class="tone-${segment.tone}" style="flex-grow:${Number(segment.count)}"><i aria-hidden="true"></i><b>${Number(segment.count)}</b> <span>${esc(segment.label)}</span></li>`,
    )
    .join('')
  return `<div class="summary"><h2>${esc(title)}</h2><ul>${parts}</ul></div>`
}

const slots = 10

/** Ten bars, oldest first, from pipeline statuses given oldest first. Failures are taller. */
export function history(statuses: string[]) {
  const recent = statuses.slice(-slots)
  const words = recent.map((status) => statusOf('pipeline', status).label.toLowerCase())
  const text = recent.length
    ? `Últimas ${recent.length} execuções, da mais antiga à mais recente: ${words.join(', ')}`
    : 'Sem execuções registradas'
  const bar = (status: string) => {
    const height = status === 'failed' ? 'full' : 'half'
    return `<i class="tone-${statusOf('pipeline', status).tone} ${height}"></i>`
  }
  const absent = '<i class="absent"></i>'.repeat(slots - recent.length)
  return `<div class="history" role="img" aria-label="${esc(text)}">${absent}${recent.map(bar).join('')}</div>`
}
