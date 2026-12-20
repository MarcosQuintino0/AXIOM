import type { Measurement, Observatory } from '../types.js'
import { escapeHtml, numberLabel } from './format.js'
import {
  evidenceKind,
  observationEvidence,
  observationLabel,
  observedScore,
  observedSeries,
  versionPairs,
} from './research-model.js'
import { publicStudies, researchJump } from './research-studies.js'

export { evolution } from './research-history.js'

type Observed = ReturnType<typeof observedSeries>[number]
type Pair = ReturnType<typeof versionPairs>[number][number]

function campaignSeries({ skill, series }: Observed, revision: string): string {
  return `<details class="orb-research-disclosure orb-research-series"><summary class="orb-research-series-summary">
    <span><b>${escapeHtml(skill)}</b><small>${escapeHtml(series.metric)} · ${evidenceKind(series)}</small></span>
    <span>${numberLabel(series.points.length)} medições</span></summary>
    <div class="orb-research-detail">${series.points.map((point) => observationEvidence(point, revision)).join('')}</div></details>`
}

function campaign(records: Observed[], revision: string): string {
  const series = records[0]?.series
  if (!series) return ''
  const count = records.reduce((total, record) => total + record.series.points.length, 0)
  const kinds = Array.from(new Set(records.map((record) => evidenceKind(record.series)))).join(
    ' · ',
  )
  return `<details class="orb-research-disclosure orb-research-card orb-research-campaign">
    <summary class="orb-research-series-summary"><span><b>${escapeHtml(series.protocol)}</b><small>${escapeHtml(series.model)} · ${kinds}</small></span>
    <span>${numberLabel(count)} medições</span></summary>
    <div class="orb-research-detail">${records.map((record) => campaignSeries(record, revision)).join('')}</div></details>`
}

/** Display available study decisions and expose the ledger by documented test protocol. */
export function research(data: Observatory, unavailable: readonly string[] = []): string {
  const campaigns = Map.groupBy(observedSeries(data), ({ series }) =>
    JSON.stringify([series.protocol, series.model]),
  )
  const records = campaigns.size
    ? Array.from(campaigns.values(), (rows) => campaign(rows, data.revision)).join('')
    : '<p class="orb-research-empty">Nenhuma medição publicada no Observatório.</p>'
  return `<div class="orb-research">
    <header class="orb-research-hero"><div><h1>Experimentos</h1>
      <p>Consulte o que foi testado, o tamanho das amostras e a decisão registrada para cada candidata.</p></div>
      ${researchJump('evolution', 'Consultar evolução')}</header>
    ${publicStudies(data.revision, unavailable)}
    <section class="orb-research-section" aria-labelledby="orb-protocols-title">
      <div class="orb-research-section-head"><div><h2 id="orb-protocols-title">Medições do Observatório</h2>
      <p>Selecione um protocolo e uma skill para consultar a versão, a contagem, a nota e a fonte.</p></div></div>
      <div class="orb-research-stack">${records}</div></section></div>`
}

function difference(baseline: Measurement, measured: Measurement): string {
  const points = (100 * (measured.passed - baseline.passed)) / baseline.total
  const tone = points < 0 ? 'down' : points > 0 ? 'up' : 'flat'
  return `<b class="orb-research-delta" data-direction="${tone}">${points > 0 ? '+' : ''}${numberLabel(points)} p.p.</b>`
}

function pairMetric({ observed, baseline, measured }: Pair, revision: string): string {
  const { skill, index, series } = observed
  return `<details class="orb-research-disclosure orb-research-metric"><summary>
    <span class="orb-research-metric-title"><b>${escapeHtml(series.metric)}</b><small>${escapeHtml(skill)} · ${evidenceKind(series)}</small></span>
    <span class="orb-research-rate"><small>Referência</small><b>${observedScore(baseline)}</b></span>
    <span class="orb-research-rate"><small>Comparada</small><b>${observedScore(measured)}</b></span>
    <span class="orb-research-rate"><small>Variação</small>${difference(baseline, measured)}</span>
    </summary><div class="orb-research-detail">
    <div class="orb-research-duo">${observationEvidence(baseline, revision)}${observationEvidence(measured, revision)}</div>
    <button type="button" class="orb-research-link" data-skill="${escapeHtml(skill)}" data-group="${index}">Abrir série na skill</button></div></details>`
}

function pairCard(rows: Pair[], revision: string, highlighted: boolean): string {
  const pair = rows[0]
  if (!pair) return ''
  const { baseline, measured } = pair
  const stage =
    baseline.date === measured.date && measured.round === undefined
      ? 'Alternativas na mesma data'
      : 'Medições em sequência'
  const smallSample = rows.every((row) => row.baseline.total === 1)
  return `<details class="orb-research-card orb-research-disclosure orb-research-pair"${highlighted ? ' open' : ''}>
    <summary class="orb-research-series-summary"><span><small>${stage} · ${numberLabel(rows.length)} medições pareadas</small>
      <b>${escapeHtml(baseline.version)} <span class="orb-research-versus">→</span> ${escapeHtml(measured.version)}</b></span></summary>
    <div class="orb-research-detail"><div class="orb-research-pair-context"><div><b>${escapeHtml(measured.protocol)}</b>
      <p>Modelo ${escapeHtml(measured.model)}</p></div><p>${observationLabel(baseline)} → ${observationLabel(measured)}</p></div>
    ${smallSample ? '<p class="orb-research-footnote">Cada linha corresponde a uma única oportunidade por versão. As medições descrevem esses casos de desenvolvimento.</p>' : ''}
    ${rows.map((row) => pairMetric(row, revision)).join('')}</div></details>`
}

function hasOutcome(rows: Pair[]): boolean {
  return rows.some(({ observed }) => observed.series.kind === 'outcome')
}

/** Compare version pairs only inside a single ledger series for each reported metric. */
export function comparison(data: Observatory): string {
  const pairs = versionPairs(data).sort(
    (first, second) => Number(hasOutcome(second)) - Number(hasOutcome(first)),
  )
  const results = pairs.length
    ? pairs.map((rows, index) => pairCard(rows, data.revision, index === 0)).join('')
    : '<p class="orb-research-empty">Sem par de versões com medições compatíveis. Consulte os resultados isolados em Experimentos.</p>'
  return `<div class="orb-research">
    <header class="orb-research-hero"><div><h1>Comparação de versões</h1>
      <p>Confira o desempenho observado antes de decidir se uma candidata merece avançar.</p></div>
      ${researchJump('research', 'Ver decisões dos estudos')}</header>
    <section class="orb-research-section" aria-labelledby="orb-pairs-title">
      <div class="orb-research-section-head"><div><h2 id="orb-pairs-title">Pares com base comparável</h2>
      <p>Os pares de cada linha compartilham skill, métrica, protocolo, modelo, tamanho e identificação da amostra quando registrada.</p></div></div>
      <p class="orb-research-footnote">A variação em p.p. é a taxa comparada menos a taxa de referência. Uma conclusão sobre adoção depende da decisão documentada.</p>
      <div class="orb-research-stack">${results}</div></section></div>`
}
