/** Small tables of the screen detail: the measures that matter and each repetition. */
import type { ComparacaoDeTela } from '../../../contracts/screen-compare.js'
import { DECIDING, MEASURES } from '../screen/compare/measures.js'
import { esc, num } from './format.js'
import { fold, grid } from './panel-parts.js'
import { duration, type MeasureRow, measureRows } from './screen-words.js'

function cell(row: MeasureRow | undefined): string {
  if (!row) return '<span class="suave">não medido</span>'
  const tone = row.tone === 'melhor' ? 'ganho' : ''
  return `<span class="suave">${esc(row.before)}</span> → <strong class="${tone}">${esc(row.after)}</strong><span class="nota">${esc(row.difference)}</span>`
}

/** One line per measure, with both kinds of visit side by side. */
function measureTable(label: string, rows: readonly MeasureRow[]): string {
  const names = [...new Set(rows.map((row) => row.nome))]
  if (!names.length) return ''
  const of = (name: string, visit: MeasureRow['visita']) =>
    cell(rows.find((row) => row.nome === name && row.visita === visit))
  return `<div class="medidas">${grid({
    label,
    head: ['Medida', 'Primeira visita', 'Ao voltar'],
    rows: names.map((name) => [esc(name), of(name, 'primeira'), of(name, 'retorno')]),
    numeric: [1, 2],
    size: 'larga',
    stack: true,
  })}</div>`
}

/** What changed or decides is shown; what stayed the same is closed. */
export function measuresTables(comparison: ComparacaoDeTela): string {
  const rows = measureRows(comparison)
  const deciding = DECIDING[comparison.medida_principal].key
  const shown = new Set(
    rows.filter((row) => row.tone !== 'igual' || row.key === deciding).map((row) => row.key),
  )
  const same = measureTable(
    'Medidas sem mudança confirmada',
    rows.filter((row) => !shown.has(row.key)),
  )
  const main = measureTable(
    'Medidas que mudaram',
    rows.filter((row) => shown.has(row.key)),
  )
  return `${main}${same ? fold('Medidas sem mudança confirmada', same) : ''}`
}

/** The deciding measure of each repetition, before, after and the difference. */
export function pairsTable(comparison: ComparacaoDeTela): string {
  const measure = MEASURES[DECIDING[comparison.medida_principal].key]!
  const show = (value: number) => (measure.unit === 'ms' ? duration(value) : num(value))
  const rows = comparison.pares.map((pair, index) => {
    const before = measure.value(pair.original.medidas[comparison.visita_principal]) ?? 0
    const after = measure.value(pair.alterada.medidas[comparison.visita_principal]) ?? 0
    const way = after < before ? 'menor' : 'maior'
    const difference = after === before ? 'igual' : `${show(Math.abs(before - after))} ${way}`
    return [`Repetição ${index + 1}`, show(before), show(after), difference]
  })
  return `<div class="compacta">${grid({
    label: 'Cada repetição',
    head: ['Repetição', 'Antes', 'Depois', 'Diferença'],
    rows: rows.map((row) => row.map(esc)),
    numeric: [1, 2, 3],
    size: 'livre',
  })}</div>`
}
