import type { Measurement, Series } from '../types.js'
import { day, escapeHtml, icon, numberLabel } from './format.js'

const categories = {
  outcome: 'Resultado',
  behavior: 'Comportamento',
  contract: 'Contrato',
}

const priority = { outcome: 0, behavior: 1, contract: 2 }

/** Put outcome evidence first. Keep contract measurements separate from agent behavior. */
export function availableSeries(groups: Series[]): Series[] {
  return groups
    .filter((group) => group.points.length)
    .sort((first, second) => priority[first.kind] - priority[second.kind])
}

/** Label catalog selection trials separately from trials that execute a skill. */
export function routing(group: Series): boolean {
  return group.kind === 'behavior' && /^Roteamento\b/i.test(group.protocol)
}

function category(group: Series): string {
  return routing(group) ? 'Seleção' : categories[group.kind]
}

function percentage(point: Measurement): number {
  return (point.passed / point.total) * 100
}

function score(point: Measurement): string {
  return numberLabel(percentage(point)) + '%'
}

function rateChange(points: number | null): string {
  if (points === null) return '<span class="neutral">Sem par comparável</span>'
  const trend = points < 0 ? 'loss' : points > 0 ? 'gain' : 'neutral'
  const prefix = points > 0 ? '+' : ''
  return `<strong class="delta ${trend}">${prefix}${numberLabel(points)} p.p.</strong>`
}

function stamp(point: Measurement) {
  return day(point.date) + (point.round === undefined ? '' : ' · R' + point.round)
}

function dot(point: Measurement, index: number, points: Measurement[]): string {
  const title = `${stamp(point)} · ${escapeHtml(point.version)} · ${score(point)} (${point.passed}/${point.total})`
  const left = points.length === 1 ? 50 : (index * 100) / (points.length - 1)
  return `<span class="dot" title="${title}" style="left:${left}%;bottom:${percentage(point)}%"></span>`
}

function trace(points: Measurement[], chartId: string): string {
  if (points.length < 2) return ''
  const values = points
    .map((point, index) => `${(index * 100) / (points.length - 1)},${100 - percentage(point)}`)
    .join(' ')
  return `<svg viewBox="0 0 100 100" preserveAspectRatio="none">
    <defs><linearGradient id="${chartId}" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".27"/><stop offset="1" stop-color="currentColor" stop-opacity=".01"/></linearGradient></defs>
    <polygon points="0,100 ${values} 100,100" fill="url(#${chartId})"/>
    <polyline points="${values}" fill="none" vector-effect="non-scaling-stroke" stroke="currentColor" stroke-linejoin="round" stroke-width="2.5"/>
  </svg>`
}

function pairedPoint(point: Measurement): string {
  return `<li>
      <span>${escapeHtml(point.version)}</span>
      <span class="bar"><i style="width:${percentage(point)}%"></i></span>
      <span><strong>${score(point)}</strong> <small>${point.passed} de ${point.total}</small></span>
    </li>`
}

function chart(points: Measurement[], chartId: string): string {
  const first = points.at(0)
  const last = points.at(-1)
  if (!first || !last || points.length < 2) return ''
  if (first.date === last.date && first.round === undefined)
    return `<ol class="pairs">${points.map(pairedPoint).join('')}</ol>`
  const rows = [100, 75, 50, 25, 0]
    .map((tick) => `<div class="guide" style="bottom:${tick}%"><span>${tick}%</span></div>`)
    .join('')
  return `<div class="plot" aria-hidden="true">
    <div class="grid">${rows}${trace(points, chartId)}${points.map(dot).join('')}</div>
    <div class="axis"><span>${stamp(first)}</span><span>${stamp(last)}</span></div>
  </div>`
}

function historyRow(point: Measurement, index: number, points: Measurement[]): string {
  const before = points[index - 1]
  const delta = before ? rateChange(percentage(point) - percentage(before)) : '—'
  return `<li>
    <div class="row-line">
      <span>${stamp(point)}<small>${escapeHtml(point.version)}</small></span>
      <strong>${score(point)}</strong>
      <span>${point.passed} de ${point.total}</span><span>${delta}</span>
    </div>
    <div class="note"><b>Fonte</b> ${escapeHtml(point.source)}${point.note ? '<p>' + escapeHtml(point.note) + '</p>' : ''}</div>
  </li>`
}

function overview(group: Series, first: Measurement, last: Measurement): string {
  if (group.points.length === 1) {
    const result = last.total === 1 ? last.passed + ' de 1' : score(last)
    return `<div class="score-line"><strong class="score">${result}</strong>${rateChange(null)}</div>
      <p class="sample">${last.passed} de ${last.total} em ${stamp(last)} · ${escapeHtml(last.version)}</p>
      <p class="description">${last.total === 1 ? 'Um único caso não estima a eficácia geral da skill.' : 'Falta outra medição pelo mesmo protocolo, modelo e tamanho de amostra.'}</p>`
  }
  if (first.date === last.date && first.round === undefined) {
    return `<div class="score-line"><strong>Versões em ${stamp(first)}</strong>${rateChange(group.delta)}</div>
      <p class="description">Diferença entre a última e a primeira alternativa na mesma data. A comparação experimental não indica adoção da proposta.</p>`
  }
  return `<div class="score-line"><strong class="score">${score(last)}</strong>${rateChange(group.delta)}</div>
    <p class="sample">${last.passed} de ${last.total} em ${stamp(last)} · ${escapeHtml(last.version)}</p>
    <p class="description">Em ${stamp(first)}, o resultado foi ${score(first)} (${first.passed} de ${first.total}). Variação desde a primeira medição em pontos percentuais.</p>`
}

function summary(group: Series, first: Measurement, last: Measurement): string {
  const guidance = routing(group)
    ? '<p class="notice">A avaliação verifica apenas a escolha da skill pelo catálogo. Um erro de seleção indica encaminhamento incorreto. A execução da skill fica fora deste teste.</p>'
    : ''
  return `<div class="series-label"><span class="tag">${category(group)}</span> ${escapeHtml(group.metric)}</div>
    <div class="description">Protocolo ${escapeHtml(group.protocol)} · Modelo ${escapeHtml(group.model)}</div>
    ${guidance}${overview(group, first, last)}
    ${group.points.length > 1 && last.total === 1 ? '<p class="notice">Um único caso por medição não estima a eficácia geral da skill.</p>' : ''}`
}

function seriesCard(group: Series, chartId: string, selected: boolean): string {
  const first = group.points.at(0)
  const last = group.points.at(-1)
  if (!first || !last) return ''
  return `<section class="series" data-series ${selected ? '' : 'hidden'}>
    ${summary(group, first, last)}
    ${chart(group.points, chartId)}
    <h3>${icon('history')} Histórico por medição</h3>
    <div class="description">A última coluna compara cada medição com a anterior da série.</div>
    <div class="row-line labels"><span>Data e versão</span><span>Taxa</span><span>Acertos</span><span>Variação</span></div>
    <ol class="history">${group.points.map(historyRow).reverse().join('')}</ol>
  </section>`
}

function selector(group: Series, index: number): string {
  const variant = group.variant
    ? ' · ' + escapeHtml(group.variant)
    : group.points[0]?.round
      ? ' · Rodadas'
      : ''
  const cohort = group.points[0]?.cohort
  const suffix = cohort ? ' · ' + escapeHtml(cohort.slice(0, 8)) : ''
  return `<option value="${index}">${category(group)} · ${escapeHtml(group.metric)}${variant} · n=${group.points[0]?.total} · ${escapeHtml(group.protocol)} · ${escapeHtml(group.model)}${suffix}</option>`
}

/** Draw each metric/protocol/model cohort on its own scale, with all source rows available. */
export function trends(groups: Series[], skillIndex: number): string {
  const cohort = availableSeries(groups)
  const sample = cohort.some((group) => group.kind !== 'contract')
  if (!cohort.length)
    return `<div class="empty">
    ${icon('trend')}<h3>Sem medições históricas</h3>
    <p>O gráfico aparecerá quando houver duas medições comparáveis. Veja os casos planejados e os testes de contrato na aba Testes.</p>
  </div>`
  const options =
    cohort.length > 1
      ? `<label class="series-picker">Métrica e grupo de comparação<select data-metric>${cohort.map(selector).join('')}</select></label>`
      : ''
  const notice = sample
    ? ''
    : '<p class="notice">Há somente dados de contrato. O desempenho da skill em uso ainda não foi medido.</p>'
  return `${options}${notice}${cohort.map((group, index) => seriesCard(group, `curve-${skillIndex}-${index}`, index === 0)).join('')}`
}
