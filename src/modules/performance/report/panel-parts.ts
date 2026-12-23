import type { Impacto } from '../../../contracts/performance.js'
import { esc } from './format.js'
import type { ReportFinding, ReportModel, Status } from './model.js'
import { impactNames } from './words.js'

const order: Record<Status, number> = {
  comprovado: 0,
  promissor: 1,
  inconclusivo: 2,
  hipotese: 3,
  descartado: 4,
}

const gainOf = (finding: ReportFinding) =>
  finding.comparacao?.resumo.ganho_percentual ?? Number.NEGATIVE_INFINITY

/** What deserves attention first: proven changes, then the largest gain. */
export function ranked(model: ReportModel): ReportFinding[] {
  return [...model.achados].sort(
    (left, right) =>
      order[left.situacao] - order[right.situacao] || gainOf(right) - gainOf(left) || 0,
  )
}

/** The name a person recognizes, or the API itself. */
export const nameOf = (item: { api: string; nome?: string }) => item.nome ?? item.api

/** Anchor of a finding, prefixed so that no finding ID can take the ID of a view. */
export const anchor = (id: string) => `achado-${id}`

/** APIs analysed, counted once even when several findings point to the same one. */
export const apiTotal = (model: ReportModel) =>
  new Set([
    ...model.achados.map((item) => item.achado.api),
    ...model.sem_recomendacao.map((item) => item.api),
  ]).size

const words = ['zero', 'uma', 'duas', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove']

/** Feminine number in words up to nine, as in "três APIs". */
export const inWords = (total: number) => words[total] ?? String(total)

const paths = {
  check: '<path d="M3.5 8.5l3 3 6-7"/>',
  dash: '<path d="M3.5 8h9"/>',
  alert: '<path d="M8 2.5l6 11H2z"/><path d="M8 6.5v3.2M8 11.6v.1"/>',
  info: '<circle cx="8" cy="8" r="6"/><path d="M8 4.8v3.6M8 11v.1"/>',
}

export type Tone = 'bom' | 'atencao' | 'neutro' | 'ruim'

/** Icon and words with a color; the words alone already say everything. */
export const mark = (tone: Tone, icon: keyof typeof paths, text: string) =>
  `<span class="marca ${tone}"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16">${paths[icon]}</svg>${esc(text)}</span>`

const risks: Record<Impacto, [Tone, keyof typeof paths]> = {
  'impacto-confirmado': ['ruim', 'alert'],
  'possivel-impacto': ['atencao', 'alert'],
  'nao-verificado': ['atencao', 'info'],
  'nenhum-impacto-encontrado': ['bom', 'check'],
}

/** Situation of a risk, with its color and icon. */
export const riskMark = (impact: Impacto) => mark(...risks[impact], impactNames[impact])

/** Lower comes first: what asks for attention before what was found to be fine. */
export const riskOrder = (impact: Impacto) => Object.keys(risks).indexOf(impact)

/** A wide table rolls inside its own box, which the keyboard can also reach. */
export const scroll = (label: string, content: string) =>
  `<div class="rolagem" role="region" aria-label="${esc(label)}" tabindex="0">${content}</div>`

export interface Grid {
  label: string
  head: string[]
  /** Cells are trusted HTML; the first one names the row. */
  rows: string[][]
  /** Columns aligned to the right. */
  numeric?: number[]
  /** Minimum width; "livre" fits a phone without rolling. */
  size?: 'livre' | 'media' | 'larga' | 'enorme'
  /** On a phone each row becomes a block with every value labelled, so nothing rolls. */
  stack?: boolean
}

/** Explicit roles keep the table meaning when CSS changes how its parts are displayed. */
function gridRow(row: string[], { head, numeric = [], stack }: Grid): string {
  const cells = row.map((content, index) => {
    if (!index) return `<th scope="row"${stack ? ' role="rowheader"' : ''}>${content}</th>`
    const side = numeric.includes(index) ? ' class="num"' : ''
    const label = stack ? ` role="cell" data-rotulo="${esc(head[index] ?? '')}"` : ''
    return `<td${side}${label}>${stack ? `<div>${content}</div>` : content}</td>`
  })
  return `<tr${stack ? ' role="row"' : ''}>${cells.join('')}</tr>`
}

/** Table of the dashboard, with a header cell for each column and row. */
export function grid(data: Grid): string {
  const { label, head, rows, numeric = [], size = 'media', stack = false } = data
  const role = (name: string) => (stack ? ` role="${name}"` : '')
  const header = head.map((name, index) => {
    const side = numeric.includes(index) ? ' class="num"' : ''
    return `<th scope="col"${role('columnheader')}${side}>${esc(name)}</th>`
  })
  const table = `class="${size}${stack ? ' cartoes' : ''}" aria-label="${esc(label)}"${role('table')}`
  const top = `<thead${role('rowgroup')}><tr${role('row')}>${header.join('')}</tr></thead>`
  const body = `<tbody${role('rowgroup')}>${rows.map((row) => gridRow(row, data)).join('')}</tbody>`
  return scroll(label, `<table ${table}>${top}${body}</table>`)
}

/** Block of a view, with its title and an optional sentence that explains it. */
export const block = (title: string, lead: string, content: string) =>
  `<section><h2>${esc(title)}</h2>${lead ? `<p class="suave">${esc(lead)}</p>` : ''}${content}</section>`

/** Closed until someone needs it. */
export const fold = (title: string, content: string) =>
  `<details><summary>${esc(title)}</summary>${content}</details>`
