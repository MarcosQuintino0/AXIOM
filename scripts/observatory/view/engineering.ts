import type { EngineeringSnapshot } from '../types.js'
import { day, escapeHtml, icon, numberLabel } from './format.js'

const labels = {
  tests: 'Testes aprovados',
  unsafe: 'Uso inseguro de tipos',
  complexity: 'Complexidade',
  depth: 'Profundidade',
  longFunctions: 'Funções extensas',
  longFiles: 'Arquivos extensos',
}

type Metric = keyof typeof labels

function movement(change: number, metric: Metric): string {
  const favorable = metric === 'tests' ? change > 0 : change < 0
  const tone = change === 0 ? 'neutral' : favorable ? 'gain' : 'loss'
  return `<span class="delta ${tone}">${change > 0 ? '+' : ''}${numberLabel(change)}</span>`
}

function bar(point: EngineeringSnapshot, metric: Metric, limit: number): string {
  return `<li>
    <span>${escapeHtml(point.version)}</span>
    <span class="bar"><i style="width:${(point[metric] * 100) / limit}%"></i></span>
    <b>${numberLabel(point[metric])}</b>
  </li>`
}

function comparison(points: EngineeringSnapshot[], metric: Metric): string {
  const first = points.at(0)
  const last = points.at(-1)
  if (!first || !last) return ''
  const change = points.length > 1 ? movement(last[metric] - first[metric], metric) : ''
  const limit = Math.max(1, ...points.map((point) => point[metric]))
  return `<article class="panel engineering-card">
    <h3>${labels[metric]}${change}</h3>
    <ol>${points.map((point) => bar(point, metric, limit)).join('')}</ol>
  </article>`
}

/** Present counts for each published snapshot without deriving an overall quality score. */
export function engineering(points: EngineeringSnapshot[]): string {
  if (!points.length)
    return '<section class="panel empty"><h2>Sem registros de engenharia</h2></section>'
  const metrics: Metric[] = ['tests', 'unsafe', 'complexity', 'depth', 'longFunctions', 'longFiles']
  const cards = metrics.map((metric) => comparison(points, metric)).join('')
  const sources = points
    .map(
      (point) =>
        `<li><b>${day(point.date)} · ${escapeHtml(point.version)}</b><p class="description">${escapeHtml(point.source)}</p></li>`,
    )
    .join('')
  return `<h1>Saúde da engenharia</h1>
    <p class="subtitle">A variação em cada cartão mostra a diferença de contagem entre a primeira e a última versão registradas.</p>
    <div class="engineering-grid">${cards}</div>
    <section class="panel source-panel"><h2>${icon('history')} Versões e fontes</h2>
    <p class="description">Estes registros históricos medem testes e apontamentos de código. Avalie a eficácia das skills separadamente.</p>
    <ol class="listing">${sources}</ol></section>`
}
