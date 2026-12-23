import type { Situacao } from '../../../contracts/performance.js'
import { table } from './blocks.js'
import { esc, ms, notMeasured, num, percent, upTo } from './format.js'
import type { ReportFinding, ReportModel } from './model.js'
import { measurePair, queriesVary, queryCounts } from './numbers.js'
import { nextActions, statusNames } from './words.js'

const order: Record<ReportFinding['situacao'], number> = {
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

/** Situation of a finding, with its color. */
export const badge = (situacao: Situacao | 'hipotese') =>
  `<span class="situacao ${situacao}">${statusNames[situacao]}</span>`

/** How many findings are in each situation. */
export function tally(model: ReportModel): string {
  const situations = ranked(model).map((finding) => finding.situacao)
  const items = [...new Set(situations)].map((name) => {
    const total = situations.filter((item) => item === name).length
    return `<li>${badge(name)} <span class="suave">${num(total)}</span></li>`
  })
  const kept = model.sem_recomendacao.length
  if (kept)
    items.push(
      `<li><span class="situacao">Manter como está</span> <span class="suave">${num(kept)}</span></li>`,
    )
  return `<ul class="contagem">${items.join('')}</ul>`
}

function bars(finding: ReportFinding, scale: number): string {
  const comparison = finding.comparacao
  if (!comparison) return notMeasured
  const pair = measurePair(comparison, comparison.medida_principal)
  const bar = (kind: 'antes' | 'depois', value: number) =>
    `<div class="barra"><i class="${kind}" style="width:${((value / scale) * 100).toFixed(2)}%"></i><span><span class="oculto">${kind}: </span>${ms(value)}</span></div>`
  return `<div class="barras">${bar('antes', pair.before)}${bar('depois', pair.after)}</div>`
}

function gain(finding: ReportFinding): string {
  const value = finding.comparacao?.resumo.ganho_percentual
  if (value === undefined) return notMeasured
  const text = value < 0 ? `${percent(-value)} mais lenta` : `${percent(value)} mais rápida`
  return `<span class="ganho">${text}</span>`
}

/** Every measured API in one table, with before and after on the same scale. */
export function overview(model: ReportModel): string {
  const findings = ranked(model)
  if (!findings.length) return '<p>Nenhuma API teve antes e depois medido.</p>'
  const times = findings.flatMap(({ comparacao }) => {
    if (!comparacao) return []
    const pair = measurePair(comparacao, comparacao.medida_principal)
    return [pair.before, pair.after]
  })
  const scale = Math.max(...times, 1)
  const rows = findings.map((finding) => {
    const { achado, comparacao, situacao } = finding
    const queries = queryCounts(comparacao)
    const calls = upTo(!!comparacao && queriesVary(comparacao))
    const measure = comparacao ? ` <span class="suave">${comparacao.medida_principal}</span>` : ''
    return [
      `<a href="#${esc(achado.id)}">${esc(achado.api)}</a>${measure}`,
      badge(situacao),
      bars(finding, scale),
      gain(finding),
      queries ? `${calls(queries.before)} para ${calls(queries.after)}` : notMeasured,
      nextActions[situacao],
    ]
  })
  const head = [
    'API',
    'Situação',
    'Antes e depois',
    'Resultado',
    'Consultas ao banco',
    'Próximo passo',
  ]
  return `<div class="quadro larga apis">${table(head, rows)}</div>${meaning(findings)}`
}

/** Explains only the measures that appear on the page. */
function meaning(findings: readonly ReportFinding[]): string {
  const used = new Set(findings.flatMap((item) => item.comparacao?.medida_principal ?? []))
  const texts = [
    ...(used.has('p99') ? ['p99: 99 de cada 100 chamadas terminaram em até este tempo.'] : []),
    ...(used.has('p95') ? ['p95: o mesmo para 95 de cada 100.'] : []),
    'Barra cinza é o código original e azul é a cópia com a mudança. Quanto menor, melhor.',
  ]
  return `<p class="suave">${texts.join(' ')}</p>`
}

/** Side navigation with the situation of each API. */
export function navigation(model: ReportModel): string {
  const links = ranked(model).map(
    ({ achado, situacao }) =>
      `<li><a class="${situacao}" href="#${esc(achado.id)}">${esc(achado.api)}</a></li>`,
  )
  const kept = model.sem_recomendacao.length
    ? `<li><a class="plano" href="#sem-recomendacao">Manter como está (${num(model.sem_recomendacao.length)})</a></li>`
    : ''
  const others = model.outras.length
    ? '<li><a class="plano" href="#outras-comparacoes">Outras comparações</a></li>'
    : ''
  return `<nav aria-label="Seções do relatório"><strong>${esc(model.produto)}</strong>
<ul><li><a class="plano" href="#visao-geral">Visão geral</a></li></ul>
<ul>${links.join('')}</ul>
<ul>${kept}${others}<li><a class="plano" href="#limites">Limites e ambiente</a></li></ul></nav>`
}
