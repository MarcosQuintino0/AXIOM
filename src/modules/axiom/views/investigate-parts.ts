/** Pieces shared by the pages of the investigations of a registered product. */
import {
  esc,
  href,
  type LucideName,
  mark,
  sheetEntry,
  type Tone,
  type V2Form,
  v2Form,
} from '../design/components.js'
import { plural, when } from '../format.js'
import type { DeskRecord, DeskState } from '../investigate/desk-files.js'
import type { Verdict } from '../investigate/opinion.js'

type Look = readonly [Tone, LucideName, string]

const states: Readonly<Record<DeskState, Look>> = {
  waiting: ['idle', 'clock', 'Na fila'],
  running: ['run', 'loader-circle', 'Em andamento'],
  stopping: ['warn', 'loader-circle', 'Cancelando'],
  cancelled: ['idle', 'ban', 'Cancelada'],
  interrupted: ['warn', 'circle-pause', 'Interrompida'],
  failed: ['fail', 'triangle-alert', 'Parou com erro'],
  done: ['idle', 'circle-check', 'Concluída'],
}
const verdicts: Readonly<Record<Verdict, readonly [Tone, LucideName]>> = {
  aprovar: ['pass', 'circle-check'],
  reprovar: ['fail', 'circle-x'],
  responder: ['pass', 'circle-check'],
  inconclusivo: ['warn', 'circle-help'],
}

/** Colour of an opinion. An approval or an answer with something to decide asks for attention. */
export function verdictTone(verdict: Verdict, cautions: number, defects: number): Tone {
  const calm = verdict === 'aprovar' || verdict === 'responder'
  const pending = cautions > 0 || (verdict === 'responder' && defects > 0)
  return calm && pending ? 'warn' : verdicts[verdict][0]
}

/** Situation or verdict, always in icon and word. */
export function recordMark({ state, outcome }: DeskRecord) {
  if (state !== 'done' || !outcome) return mark(...states[state])
  const { verdict, cautions, defects, name } = outcome
  const tone = verdictTone(verdict, cautions, defects)
  const [calm, icon] = verdicts[verdict]
  return mark(tone, tone === calm ? icon : 'circle-alert', name)
}
/** The same situation as a word alone. */
export const stateName = (state: DeskState) => states[state][2]
/** Working or waiting in line. */
export const isOngoing = ({ state }: DeskRecord) =>
  state === 'waiting' || state === 'running' || state === 'stopping'

const titleSize = 110
/** Ticket code and title, or the beginning of what the person wrote. */
export function titleOf({ ticket, request }: DeskRecord) {
  if (ticket) return `${ticket.code} · ${ticket.title}`
  const [first = ''] = request.split('\n')
  return first.length > titleSize ? `${first.slice(0, titleSize).trimEnd()}…` : first
}

/** Address of the page of one investigation. */
export const runHref = (id: string) => href('investigate-run', { id })

function detailOf({ askedAt, outcome }: DeskRecord) {
  const found = [
    outcome?.defects ? plural(outcome.defects, 'defeito', 'defeitos') : '',
    outcome?.cautions ? `${outcome.cautions} para decidir` : '',
  ]
  return [when(askedAt), ...found].filter(Boolean).join(' · ')
}

/** One investigation of the list, with its situation on the right. */
export const recordEntry = (record: DeskRecord) =>
  sheetEntry({
    href: runHref(record.id),
    title: titleOf(record),
    detail: detailOf(record),
    asideHtml: recordMark(record),
  })

/** What the product needs before the first investigation, in simple words. */
export const missingList = (missing: readonly string[]) =>
  `<div class="v2-missing" id="falta"><h3>O que falta para investigar</h3><ul>${missing.map((text) => `<li>${esc(text)}</li>`).join('')}</ul></div>`

/** The form works only when nothing is missing. The reason stays beside it. */
export function guardedForm(missing: readonly string[], form: V2Form) {
  const locked = missing.length ? ' disabled aria-describedby="falta"' : ''
  return `<fieldset class="v2-guarded"${locked}>${v2Form(form)}</fieldset>`
}
