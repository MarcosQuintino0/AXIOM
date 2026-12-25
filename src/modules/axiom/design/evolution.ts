import { history } from './data.js'
import { esc } from './html.js'
import { icon } from './icons.js'
import { statusOf } from './status.js'

export interface Bar {
  status: string
  /** Page of that run. */
  href: string
  /** Date and result in words, shown by the browser and read aloud. */
  label: string
}

/** Runs from the oldest to the newest. Each bar opens its run; the dates are at both ends. */
export function timeline(props: { bars: Bar[]; first: string; last: string; large?: boolean }) {
  if (!props.bars.length) return history([])
  const bar = ({ status, href, label }: Bar) =>
    `<li><a href="${esc(href)}" title="${esc(label)}" aria-label="${esc(label)}"><i class="tone-${statusOf('pipeline', status).tone}${status === 'failed' ? ' full' : ''}"></i></a></li>`
  return `<div class="timeline${props.large ? ' timeline-large' : ''}"><ol>${props.bars.map(bar).join('')}</ol><p><span>${esc(props.first)}</span><span>${esc(props.last)}</span></p></div>`
}

export interface Filter {
  label: string
  count?: number
  href: string
  current: boolean
}
/** Links that choose which items of the list below are shown. */
export function filters(label: string, items: Filter[]) {
  const item = (filter: Filter) =>
    `<a class="filter" href="${esc(filter.href)}"${filter.current ? ' aria-current="true"' : ''}>${esc(filter.label)}${filter.count === undefined ? '' : ` <span>${Number(filter.count)}</span>`}</a>`
  return `<nav class="filters" aria-label="${esc(label)}">${items.map(item).join('')}</nav>`
}

export interface TextFieldProps {
  name: string
  label: string
  value?: string
  help?: string
  required?: boolean
  /** For addresses, folders and names that are copied from a system. */
  mono?: boolean
}
/** Single-line field with its visible name and help below. */
export function textField(props: TextFieldProps) {
  const help = props.help ? `<small>${esc(props.help)}</small>` : ''
  return `<label class="field"><span>${esc(props.label)}</span><input type="text" class="input${props.mono ? ' mono' : ''}" name="${esc(props.name)}" value="${esc(props.value ?? '')}"${props.required ? ' required' : ''} autocomplete="off">${help}</label>`
}

/** Text written by a machine, such as a job log. It scrolls inside its own box. */
export function log(label: string, text: string) {
  return `<pre class="log" tabindex="0" role="region" aria-label="${esc(label)}">${esc(text)}</pre>`
}

/** Finished share of something that is running. */
export function progress(done: number, total: number, label: string) {
  return `<progress class="progress" max="${Number(total)}" value="${Number(done)}" aria-label="${esc(label)}"></progress>`
}

/** Mark of everything created by the ticket simulation. */
export const simulated = () => `<span class="badge tone-idle">${icon('flask', 15)}Simulado</span>`
