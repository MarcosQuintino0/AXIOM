/** Pieces of the investigation screens: context header, effort cards, phases and readouts. */
import { esc, join } from './html.js'
import { icon, type IconName } from './icons.js'
import type { Tone } from './status.js'

/** Page header whose context line may hold links. Use when the context leads somewhere. */
export function contextHeader(props: { title: string; partsHtml: string[]; actionsHtml?: string }) {
  const parts = props.partsHtml.map((part) => `<span>${part}</span>`).join('')
  const actions = props.actionsHtml ? `<div class="row">${props.actionsHtml}</div>` : ''
  return `<header class="page-head"><div><h1>${esc(props.title)}</h1><p class="context">${parts}</p></div>${actions}</header>`
}

/** Short values side by side, each with its name above. */
export function figures(items: { name: string; value: string; tone?: Tone }[]) {
  const item = ({ name, value, tone }: (typeof items)[number]) =>
    `<div${tone ? ` class="tone-${tone}"` : ''}><dt>${esc(name)}</dt><dd>${esc(value)}</dd></div>`
  return `<dl class="figures">${items.map(item).join('')}</dl>`
}

/** Named paragraphs, for what a person reads before deciding. Line breaks are kept. */
export function readout(items: { name: string; text: string }[]) {
  const item = ({ name, text }: (typeof items)[number]) =>
    `<div><dt>${esc(name)}</dt><dd>${esc(text)}</dd></div>`
  return `<dl class="readout">${items.map(item).join('')}</dl>`
}

export interface EffortCard {
  value: string
  title: string
  text: string
  /** From 1 to 4 filled marks. */
  level: number
}

/** Exclusive effort levels as cards with a visible radio. Works without scripts. */
export function effortCards(props: { legend: string; cards: EffortCard[]; selected: string }) {
  const meter = (level: number) =>
    `<span class="meter" aria-hidden="true">${[1, 2, 3, 4].map((step) => (step <= level ? '<i class="on"></i>' : '<i></i>')).join('')}</span>`
  const card = (item: EffortCard) =>
    `<label class="effort">${meter(item.level)}<span class="effort-name"><input type="radio" name="effort" value="${esc(item.value)}"${item.value === props.selected ? ' checked' : ''}><b>${esc(item.title)}</b></span><small>${esc(item.text)}</small></label>`
  return `<fieldset class="efforts"><legend class="sr">${esc(props.legend)}</legend>${props.cards.map(card).join('')}</fieldset>`
}

/** Summary of one effort. Only the note of the checked card is shown. */
export function effortNote(props: { value: string; title: string; text: string; aside: string }) {
  return `<div class="effort-note is-${esc(props.value)}">${icon('term')}<span class="two"><b>${esc(props.title)}</b><small>${esc(props.text)}</small></span><span class="effort-cost">${esc(props.aside)}</span></div>`
}

/** A list of options under a visible name. Disabled options stay readable. */
export function selectField(props: {
  name: string
  label: string
  options: { value: string; label: string; disabled?: boolean }[]
  selected: string
}) {
  const option = (item: (typeof props.options)[number]) =>
    `<option value="${esc(item.value)}"${item.value === props.selected ? ' selected' : ''}${item.disabled ? ' disabled' : ''}>${esc(item.label)}</option>`
  return `<label class="field"><span>${esc(props.label)}</span><select name="${esc(props.name)}" aria-label="${esc(props.label)}">${props.options.map(option).join('')}</select></label>`
}

/** How many parts of the work finished. Always written next to the number in words. */
export function segments(done: number, total: number, label: string) {
  const bars = Array.from({ length: total }, (_, index) =>
    index < done ? '<i class="on"></i>' : '<i></i>',
  ).join('')
  return `<div class="segments" role="img" aria-label="${esc(label)}">${bars}</div>`
}

export interface PhaseItem {
  label: string
  state: 'done' | 'now' | 'next'
  /** Only completed phases have an address. */
  href?: string | undefined
  selected?: boolean
}

const phaseMarks: Record<PhaseItem['state'], [IconName, string]> = {
  done: ['check', 'concluída'],
  now: ['play', 'em andamento'],
  next: ['clock', 'pendente'],
}

/** Vertical list of the phases of a mission, in order. */
export function phaseList(items: PhaseItem[]) {
  const item = (phase: PhaseItem) => {
    const [symbol, words] = phaseMarks[phase.state]
    const inner = `${icon(symbol, 15)}<span>${esc(phase.label)}</span><span class="sr">, ${words}</span>`
    const tag = phase.href === undefined ? 'span' : 'a'
    const address = phase.href === undefined ? '' : ` href="${esc(phase.href)}"`
    const current = phase.selected ? ' aria-current="step"' : ''
    return `<li class="${phase.state}"><${tag}${address}${current}>${inner}</${tag}></li>`
  }
  return `<ol class="phases" aria-label="Etapas da investigação">${items.map(item).join('')}</ol>`
}

/** Expected and observed, in sentences. Only a difference is marked. */
export function expectation(expected: string, observed: string, matches: boolean) {
  const block = (name: string, text: string, diverged: boolean) =>
    `<div class="value${diverged ? ' diverged' : ''}"><span>${name}</span><b>${esc(text)}</b></div>`
  return `<div class="compare sentences">${block('Esperado', expected, false)}${block('Observado', observed, !matches)}</div>`
}

/** The end of a decision panel: a way out on the left and the actions on the right. */
export function decision(backHtml: string, ...actionsHtml: (string | false | undefined)[]) {
  return `<div class="decision"><div>${backHtml}</div><div class="row">${join(...actionsHtml)}</div></div>`
}
