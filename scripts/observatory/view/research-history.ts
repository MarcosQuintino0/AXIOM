import type { EngineeringSnapshot, Measurement, Observatory } from '../types.js'
import { day, escapeHtml, numberLabel } from './format.js'
import {
  evidence,
  evidenceKind,
  observationEvidence,
  observationLabel,
  observedScore,
  observedSeries,
  sequence,
} from './research-model.js'
import { researchJump } from './research-studies.js'

const indicators = {
  tests: 'Testes aprovados',
  unsafe: 'Uso inseguro de tipos',
  complexity: 'Complexidade',
  depth: 'Profundidade',
  longFunctions: 'Funções extensas',
  longFiles: 'Arquivos extensos',
}

const indicatorKeys: (keyof typeof indicators)[] = [
  'tests',
  'unsafe',
  'complexity',
  'depth',
  'longFunctions',
  'longFiles',
]

function milestone(point: EngineeringSnapshot, scale: number): string {
  const detail = indicatorKeys
    .map((key) => `<div><dt>${indicators[key]}</dt><dd>${numberLabel(point[key])}</dd></div>`)
    .join('')
  return `<li><details class="orb-research-milestone"><summary>
    <span class="orb-research-milestone-name"><time datetime="${escapeHtml(point.date)}">${day(point.date)}</time><code>${escapeHtml(point.version)}</code></span>
    <span class="orb-research-meter" aria-hidden="true"><i style="--orb-fill:${(100 * point.tests) / scale}%"></i></span>
    <b>${numberLabel(point.tests)}<small> testes</small></b>
    </summary><div class="orb-research-detail"><dl class="orb-research-indicators">${detail}</dl>${evidence(point.source, '', 'Abrir registro do marco')}</div>
  </details></li>`
}

function engineeringHistory(points: EngineeringSnapshot[]): string {
  const first = points.at(0)
  const last = points.at(-1)
  if (!first || !last)
    return '<p class="orb-research-empty">Nenhum marco de engenharia registrado.</p>'
  const scale = Math.max(1, ...points.map((point) => point.tests))
  const interval =
    first.date === last.date ? day(first.date) : `${day(first.date)} a ${day(last.date)}`
  return `<div class="orb-research-card orb-research-timeline">
    <div class="orb-research-timeline-head"><div><small>Testes aprovados no último marco</small><strong>${numberLabel(last.tests)}</strong></div>
      <p><b>${numberLabel(points.length)} marcos registrados</b><br>${interval}</p></div>
    <ol>${points.map((point) => milestone(point, scale)).join('')}</ol>
    <p class="orb-research-footnote">Abra um marco para ver a revisão, os apontamentos de código e a fonte. A contagem considera os testes existentes em cada revisão e mede o tamanho da verificação registrada.</p>
  </div>`
}

function chronologicalPoint(point: Measurement): string {
  const height = (100 * point.passed) / point.total
  return `<li><span>${observationLabel(point)}</span>
    <span class="orb-research-meter" aria-hidden="true"><i style="--orb-fill:${height}%"></i></span>
    <b>${observedScore(point)}</b></li>`
}

function chronologicalSeries(
  record: ReturnType<typeof observedSeries>[number],
  revision: string,
): string {
  const { skill, index, series } = record
  const first = series.points[0]
  if (!first) return ''
  return `<details class="orb-research-disclosure orb-research-card orb-research-series">
    <summary class="orb-research-series-summary"><span><b>${escapeHtml(skill)}</b><small>${escapeHtml(series.metric)} · ${evidenceKind(series)}</small></span>
      <span>${numberLabel(series.points.length)} medições</span></summary>
    <div class="orb-research-detail"><p>${escapeHtml(series.protocol)} · Modelo ${escapeHtml(series.model)} · ${numberLabel(first.total)} por medição.</p>
      <ol class="orb-research-spans">${series.points.map(chronologicalPoint).join('')}</ol>
      ${first.total === 1 ? '<p>Cada medição tem um caso. A sequência descreve as respostas observadas nessa amostra.</p>' : ''}
      <details class="orb-research-disclosure"><summary>Fontes de cada medição</summary><div class="orb-research-detail">
        ${series.points.map((point) => observationEvidence(point, revision)).join('')}</div></details>
      <button type="button" class="orb-research-link" data-skill="${escapeHtml(skill)}" data-group="${index}">Abrir histórico da skill</button>
    </div></details>`
}

/** Render engineering snapshots and documented skill sequences independently. */
export function evolution(data: Observatory): string {
  const chronological = observedSeries(data).filter(
    ({ series }) => sequence(series.points) === 'chronology',
  )
  const listing = chronological.length
    ? chronological.map((row) => chronologicalSeries(row, data.revision)).join('')
    : '<p class="orb-research-empty">Nenhuma série com duas ou mais medições ordenadas e compatíveis.</p>'
  return `<div class="orb-research">
    <header class="orb-research-hero"><div><h1>Evolução</h1><p>Veja como o repositório e as skills mudaram nos registros disponíveis.</p></div>
      ${researchJump('comparison', 'Comparar versões')}</header>
    <section class="orb-research-section" aria-labelledby="orb-milestones-title">
      <div class="orb-research-section-head"><div><h2 id="orb-milestones-title">Marcos de engenharia</h2>
      <p>Cada marco registra uma revisão e sua execução de testes.</p></div></div>${engineeringHistory(data.engineering)}</section>
    <section class="orb-research-section" aria-labelledby="orb-ordered-title">
      <div class="orb-research-section-head"><div><h2 id="orb-ordered-title">Histórico das skills</h2>
      <p>Abra uma série para acompanhar medições ordenadas por data ou rodada documentada.</p></div></div>
      <div class="orb-research-stack">${listing}</div></section></div>`
}
