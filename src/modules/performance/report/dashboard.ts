import { esc, ms, notMeasured, num, percent } from './format.js'
import type { ReportFinding, ReportModel } from './model.js'
import { gainPercent, measurePair, queryCounts } from './numbers.js'

function fact(name: string, value: string, note: string): string {
  return `<div><dt>${name}</dt><dd>${esc(value)}</dd><dd class="suave">${esc(note)}</dd></div>`
}

function gainOf(finding: ReportFinding): number {
  const comparison = finding.comparacao
  if (!comparison) return Number.NEGATIVE_INFINITY
  const { before, after } = measurePair(comparison, comparison.medida_principal)
  return gainPercent(before, after)
}

function avoided(best: ReportFinding | undefined): string {
  const queries = queryCounts(best?.comparacao ?? null)
  if (!queries) return notMeasured
  return num(Math.max(0, queries.before - queries.after))
}

/** The four headline numbers, all derived from the findings and their comparisons. */
export function headline(model: ReportModel): string {
  const apis = new Set([
    ...model.achados.map((item) => item.achado.api),
    ...model.sem_recomendacao.map((i) => i.api),
  ])
  const proven = model.achados.filter((item) => item.situacao === 'comprovado')
  const best = [...proven].sort((left, right) => gainOf(right) - gainOf(left))[0]
  const measured = model.achados.filter((item) => item.comparacao).length
  const api = best?.achado.api ?? 'nenhuma melhoria comprovada'
  return `<dl class="numeros">${[
    fact('APIs analisadas', num(apis.size), `${num(measured)} com antes e depois`),
    fact('Melhorias comprovadas', num(proven.length), 'com chamado para o dev'),
    fact('Maior ganho comprovado', best ? percent(gainOf(best)) : notMeasured, api),
    fact('Consultas ao banco evitadas por chamada', avoided(best), api),
  ].join('')}</dl>`
}

/** One before and after line per measured API, all on the same scale starting at zero. */
export function overallChart(model: ReportModel): string {
  const rows = model.achados.flatMap((finding) => {
    const comparison = finding.comparacao
    if (!comparison) return []
    const measure = comparison.medida_principal
    return [{ finding, measure, ...measurePair(comparison, measure) }]
  })
  if (!rows.length) return '<p>Nenhuma API teve antes e depois medido.</p>'
  const scale = Math.max(...rows.flatMap((row) => [row.before, row.after]), 1)
  const bar = (kind: 'antes' | 'depois', value: number) =>
    `<div class="faixa"><span class="trilho"><i class="${kind}" style="width:${((value / scale) * 100).toFixed(2)}%"></i></span><span class="medida"><span class="oculto">${kind}: </span>${ms(value)}</span></div>`
  const lines = rows.map(
    (row) =>
      `<li><a href="#${esc(row.finding.achado.id)}">${esc(row.finding.achado.api)}</a> <span class="suave">${row.measure}</span><div>${bar('antes', row.before)}${bar('depois', row.after)}</div></li>`,
  )
  return `<figure class="geral"><figcaption><strong>Antes e depois de cada API medida</strong> (menor é melhor)<span class="legenda"><i class="chave antes"></i>Antes<i class="chave depois"></i>Depois</span></figcaption><ul>${lines.join('')}</ul></figure>`
}

/** Fixed links to the overview, each finding and the limits. */
export function navigation(model: ReportModel): string {
  const links = [
    '<a href="#visao-geral">Visão geral</a>',
    ...model.achados.map((item) => `<a href="#${esc(item.achado.id)}">${esc(item.achado.api)}</a>`),
    ...(model.sem_recomendacao.length ? ['<a href="#sem-recomendacao">Sem recomendação</a>'] : []),
    '<a href="#limites">Limites</a>',
  ]
  return `<nav aria-label="Seções do relatório">${links.join('')}</nav>`
}
