import { esc } from './html.js'
import { icon } from './icons.js'

function value(name: string, text: string, diverged: boolean) {
  const full = esc(`${name}: ${text}`)
  return `<div class="value${diverged ? ' diverged' : ''}"><span class="sr">${full}</span><span aria-hidden="true">${name}</span><b aria-hidden="true">${esc(text)}</b></div>`
}

/** Expected, observed and repeated readings. Only what differs from the expected is marked. */
export function compare(expected: string, actual: string, repeat: string) {
  return `<div class="compare">${value('Esperado', expected, false)}${value('Observado', actual, actual !== expected)}${value('Repetição', repeat, repeat !== expected)}</div>`
}

export const stageNames = [
  'Entendimento',
  'Impacto',
  'Cobertura',
  'Cenários',
  'Execução',
  'Reprodução',
  'Revisão',
  'Parecer',
] as const

export interface StepsProps {
  /** How many stages have a record. */
  done: number
  /** Stage being read. */
  selected?: number
  /** The stage after the last record is being worked on. */
  running?: boolean
  /** Address of a completed stage. */
  href?: (position: number) => string
}

function stateOf(position: number, props: StepsProps) {
  if (position < props.done) return { name: 'done', text: 'concluída' }
  if (props.running && position === props.done) return { name: 'now', text: 'em andamento' }
  return { name: '', text: 'pendente' }
}

function step(name: string, position: number, props: StepsProps) {
  const state = stateOf(position, props)
  const done = state.name === 'done'
  const selected = position === props.selected
  const marker = done ? icon('check', 15) : String(position + 1)
  const inner = `<span class="step-mark" aria-hidden="true">${marker}</span><span class="step-name">${esc(name)}</span><span class="sr">, ${state.text}</span>`
  const address = done ? props.href?.(position) : undefined
  const content =
    address === undefined ? `<span>${inner}</span>` : `<a href="${esc(address)}">${inner}</a>`
  const names = [state.name, selected && 'selected'].filter(Boolean).join(' ')
  return `<li class="${names}"${selected ? ' aria-current="step"' : ''}>${content}</li>`
}

/** The eight stages of the flow. Only completed stages are links. */
export function steps(props: StepsProps) {
  const items = stageNames.map((name, position) => step(name, position, props)).join('')
  return `<div class="steps-box"><ol class="steps" aria-label="Etapas do fluxo">${items}</ol></div>`
}
