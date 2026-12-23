import type { Comparacao } from '../../../contracts/performance.js'
import {
  list,
  pairsTable,
  queriesTable,
  responses,
  resultTable,
  riskTable,
  table,
} from './blocks.js'
import { pairsChart } from './charts.js'
import { headline, navigation, overallChart } from './dashboard.js'
import { environmentFacts, queryGrowth } from './environment.js'
import { esc, ms, notMeasured, num } from './format.js'
import type { ReportFinding, ReportModel } from './model.js'
import { across, databaseMs, measurePair, queryCounts } from './numbers.js'
import { document, panelStyle } from './style.js'
import {
  conclusion,
  nextActions,
  noiseSentence,
  percentileMeaning,
  priorityNames,
  resultSentence,
  statusNames,
} from './words.js'

const badge = (finding: ReportFinding) =>
  `<span class="situacao ${finding.situacao}">${statusNames[finding.situacao]}</span>`

function overviewRow(finding: ReportFinding): string[] {
  const { achado, comparacao } = finding
  const measure = comparacao?.medida_principal ?? 'p99'
  const times = comparacao && measurePair(comparacao, measure)
  const errors = comparacao && across(comparacao, 'erros_percentual')
  const queries = queryCounts(comparacao)
  const both = (
    pair: { before: number; after: number } | null,
    format: (value: number) => string,
  ) => (pair ? `${format(pair.before)} para ${format(pair.after)}` : notMeasured)
  return [
    `<a href="#${esc(achado.id)}">${esc(achado.api)}</a>`,
    badge(finding),
    `${both(times, ms)}${measure === 'p95' ? ' (p95)' : ''}`,
    both(errors, (value) => `${num(value)}%`),
    both(queries, num),
    nextActions[finding.situacao],
  ]
}

function overview(model: ReportModel): string {
  const rows = [
    ...model.achados.map(overviewRow),
    ...model.sem_recomendacao.map((item) => [
      esc(item.api),
      '<span class="situacao">Sem recomendação</span>',
      notMeasured,
      notMeasured,
      notMeasured,
      'Nada a mudar agora',
    ]),
  ]
  const head = [
    'API',
    'Situação',
    'p99 antes e depois',
    'Erros',
    'Consultas por requisição',
    'Próximo passo',
  ]
  return `<div class="tabela-larga">${table(head, rows)}</div>`
}

/** Database time against the rest of the median request. It is an estimate, not a trace. */
function whereTime(comparison: Comparacao): string {
  const queries = comparison.consultas
  if (!queries) return `<p>Divisão entre banco e resto: ${notMeasured}.</p>`
  const median = across(comparison, 'mediana_ms')
  const row = (name: string, total: number, database: number) => [
    name,
    ms(total),
    ms(database),
    database <= total ? ms(total - database) : notMeasured,
  ]
  const rows = [
    row('Antes', median.before, databaseMs(queries.original)),
    row('Depois', median.after, databaseMs(queries.alterada)),
  ]
  return `${table(['Versão', 'Tempo mediano da chamada', 'No banco (média)', 'Resto (aproximado)'], rows, [1, 2, 3])}<p class="suave">Estimativa: o tempo do banco é a média das consultas; o resto é a diferença para a chamada mediana (metade foi mais rápida que ela).</p>`
}

function measured(comparison: Comparacao): string {
  const measure = comparison.medida_principal
  const pair = measurePair(comparison, measure)
  const reasons = comparison.veredito.motivos
  const why = reasons.length ? `<p class="suave">Por que esta situação:</p>${list(reasons)}` : ''
  return [
    `<div class="lado"><div>${pairsChart(comparison)}</div><div>`,
    `<p>Antes, ${percentileMeaning(measure, pair.before)}. Depois, ${percentileMeaning(measure, pair.after)}.</p>`,
    `<p>${esc(noiseSentence(comparison))}</p>`,
    `${resultTable(comparison)}${why}</div></div>`,
    `<details><summary>Números de cada par</summary>${pairsTable(comparison)}</details>`,
    `<h3>Consultas ao banco por requisição</h3>${queriesTable(comparison, 'tela')}`,
    `<h3>Onde foi o tempo</h3>${whereTime(comparison)}`,
    `<h3>As respostas mudaram?</h3>${responses(comparison)}`,
  ].join('\n')
}

function section(finding: ReportFinding): string {
  const { achado, comparacao } = finding
  const ticket = finding.chamado
    ? `<p><a href="chamados/${esc(achado.id)}.pdf">Abrir o chamado em PDF</a> ou <a href="chamados/${esc(achado.id)}.html">em HTML</a>.</p>`
    : ''
  const reference = (id: string) => {
    const item = achado.evidencias.find((evidence) => evidence.id === id)
    if (!item) return ''
    const where = item.tipo === 'codigo' ? `${item.arquivo}:${item.linha}` : item.mostra
    return `<span class="prova">${esc(where)}</span>`
  }
  return `<section id="${esc(achado.id)}" aria-labelledby="t-${esc(achado.id)}">
<h2 id="t-${esc(achado.id)}">${esc(achado.titulo)}</h2>
<p>${badge(finding)} <span class="suave">· ${esc(achado.api)} · prioridade ${priorityNames[achado.prioridade]} · ${esc(achado.id)}</span></p>
<p><strong>${esc(resultSentence(finding))}</strong></p>
<p>${esc(achado.explicacao)}</p>
${ticket}
${comparacao ? measured(comparacao) + queryGrowth(comparacao.ambiente) : ''}
<h3>Causa</h3><p>${esc(achado.causa.texto)}</p>
<h3>Sugestão</h3><p>${esc(achado.solucao.texto)}</p>
<h3>Riscos</h3>${riskTable(achado.riscos, reference)}
<h3>Não verificado</h3>${achado.nao_verificado.length ? list(achado.nao_verificado) : '<p>Nada foi declarado.</p>'}
</section>`
}

function limits(model: ReportModel): string {
  const environment = new Set(
    model.achados.flatMap((finding) => environmentFacts(finding.comparacao?.ambiente ?? {})),
  )
  const texts = [
    ...model.limites,
    'Os ganhos valem para este ambiente local; não são promessa para produção.',
    'O que não aparece nesta página não foi testado.',
  ]
  const machine = environment.size ? `<h3>Onde foi medido</h3>${list([...environment])}` : ''
  return `<h2 id="limites">Limites desta análise</h2>${list(texts)}${machine}`
}

/** Standalone dashboard: no scripts and no network. */
export function renderPanel(model: ReportModel): string {
  const skipped = model.sem_recomendacao.length
    ? `<h2 id="sem-recomendacao">APIs sem recomendação</h2>${list(model.sem_recomendacao.map((item) => `${item.api}: ${item.motivo}`))}`
    : ''
  const body = `${navigation(model)}<main>
<h1 id="visao-geral">Performance de ${esc(model.produto)}</h1>
<p class="conclusao">${esc(conclusion(model))}</p>
${headline(model)}
<p class="suave">p99 é o tempo em que 99 de cada 100 chamadas terminaram; quanto menor, melhor. Antes é o código original; depois é a cópia com uma única mudança.</p>
${overallChart(model)}
${overview(model)}
${model.achados.map(section).join('\n')}
${skipped}
${limits(model)}
</main>`
  return document(`Performance · ${esc(model.produto)}`, panelStyle, body)
}
