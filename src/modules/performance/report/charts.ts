import type { Comparacao } from '../../../contracts/performance.js'
import { esc, ms } from './format.js'
import { measureOf } from './numbers.js'

const width = 360
const labelWidth = 52
const plot = width - labelWidth - 70
const pairHeight = 58
const barHeight = 13

/** Bar with a rounded data end and a square baseline. */
function bar(top: number, value: number, scale: number, kind: 'antes' | 'depois'): string {
  const length = Math.max(2, (value / scale) * plot)
  const radius = Math.min(4, length)
  const outline = `M${labelWidth} ${top}h${length - radius}q${radius} 0 ${radius} ${radius}v${barHeight - 2 * radius}q0 ${radius} -${radius} ${radius}h-${length - radius}z`
  return `<path class="barra-${kind}" d="${outline}"/><text class="valor" x="${labelWidth + length + 6}" y="${top + 10.5}">${esc(ms(value))}</text>`
}

/** Before and after bars of every pair of rounds, on one scale that starts at zero. */
export function pairsChart(comparison: Comparacao): string {
  const measure = comparison.medida_principal
  const values = comparison.pares.map((pair) => ({
    order: pair.ordem === 'original-alterada' ? 'antes rodou primeiro' : 'depois rodou primeiro',
    before: measureOf(pair.original, measure),
    after: measureOf(pair.alterada, measure),
  }))
  const scale = Math.max(...values.flatMap((value) => [value.before, value.after]), 1)
  const height = values.length * pairHeight
  const groups = values.map((value, index) => {
    const y = index * pairHeight
    return `<g><text class="rotulo" x="0" y="${y + 24}">Par ${index + 1}</text>${bar(y + 8, value.before, scale, 'antes')}${bar(y + 8 + barHeight + 2, value.after, scale, 'depois')}<text class="nota" x="${labelWidth + 5}" y="${y + 48}">${value.order}</text></g>`
  })
  const described = values
    .map((value, index) => `par ${index + 1}: ${ms(value.before)} antes, ${ms(value.after)} depois`)
    .join('; ')
  return `<figure class="grafico"><figcaption><strong>${measure} de cada par de rodadas</strong> (menor é melhor)<span class="legenda"><i class="chave antes"></i>Antes<i class="chave depois"></i>Depois</span></figcaption><svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(`${measure} por par. ${described}`)}">${groups.join('')}<line class="eixo" x1="${labelWidth}" y1="2" x2="${labelWidth}" y2="${height - 2}"/></svg></figure>`
}
