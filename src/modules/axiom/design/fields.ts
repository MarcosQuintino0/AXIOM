import { esc } from './html.js'
import { icon } from './icons.js'

/** Search box that filters the items with the class `ticket`. */
export function searchBox(label: string, placeholder: string) {
  return `<label class="search">${icon('search')}<input type="search" aria-label="${esc(label)}" placeholder="${esc(placeholder)}"></label>`
}

export interface Choice {
  value: string
  title: string
  text: string
}

/** Exclusive options that change cost, privacy or result, each with its consequence. */
export function choices(props: {
  name: string
  legend: string
  options: Choice[]
  selected: string
  /** The browser asks for a choice when nothing starts selected. */
  required?: boolean
}) {
  const required = props.required ? ' required' : ''
  const option = (choice: Choice) =>
    `<label class="choice"><input type="radio" name="${esc(props.name)}" value="${esc(choice.value)}"${choice.value === props.selected ? ' checked' : ''}${required}><span><b>${esc(choice.title)}</b><small>${esc(choice.text)}</small></span></label>`
  return `<fieldset class="choices"><legend>${esc(props.legend)}</legend>${props.options.map(option).join('')}</fieldset>`
}

/** Multi-line field with its visible name and help below. */
export function textArea(props: {
  name: string
  label: string
  value: string
  rows: number
  maxLength: number
  help?: string
  /** Needed when a copy button points to this field. */
  id?: string
  /** Fields are required unless this is false. */
  required?: boolean
}) {
  const id = props.id ? ` id="${esc(props.id)}"` : ''
  const required = props.required === false ? '' : ' required'
  const help = props.help ? `<small>${esc(props.help)}</small>` : ''
  return `<label class="field"><span>${esc(props.label)}</span><textarea${id} aria-label="${esc(props.label)}" name="${esc(props.name)}" rows="${props.rows}" maxlength="${props.maxLength}"${required}>${esc(props.value)}</textarea>${help}</label>`
}

const emphasis: readonly (readonly [string, string])[] = [
  ['Texto do chamado:', 'finding'],
  ['Observado:', 'result'],
  ['Parecer:', 'verdict'],
]

/** Recorded text, one paragraph per line, with the known prefixes emphasised. */
export function prose(lines: string[]) {
  const paragraph = (line: string) => {
    const name = emphasis.find(([prefix]) => line.startsWith(prefix))?.[1] ?? ''
    return `<p class="${name}">${esc(line)}</p>`
  }
  return `<div class="prose">${lines.map(paragraph).join('')}</div>`
}
