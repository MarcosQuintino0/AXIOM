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
import { badge, navigation, overview, ranked, tally } from './dashboard.js'
import { environmentFacts, queryGrowth } from './environment.js'
import { count, esc, ms, notMeasured } from './format.js'
import type { ReportFinding, ReportModel } from './model.js'
import { across, databaseMs } from './numbers.js'
import { othersSection } from './others.js'
import { panelStyle } from './panel-style.js'
import type { ScreenSlot } from './screens.js'
import { document } from './style.js'
import { conclusion, noiseSentence, priorityNames } from './words.js'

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

const fold = (title: string, content: string) =>
  `<details><summary>${title}</summary>${content}</details>`

/** Technical material, closed until someone needs it. */
function technical(comparison: Comparacao): string {
  const reasons = comparison.veredito.motivos
  return `<div class="tecnico">${[
    reasons.length ? fold('Por que chegamos a esta situação', list(reasons)) : '',
    fold('Tempo de cada rodada', pairsTable(comparison)),
    fold(
      'Consultas ao banco',
      queriesTable(comparison, 'tela') + queryGrowth(comparison.ambiente) + whereTime(comparison),
    ),
    fold('Respostas comparadas', responses(comparison)),
  ].join('')}</div>`
}

function ticketLinks(finding: ReportFinding): string {
  if (!finding.chamado) return ''
  const link = (type: string, name: string) =>
    `<a href="chamados/${esc(finding.achado.id)}.${type}">${name}</a>`
  return `<p class="chamado"><span class="suave">Chamado:</span>${link('pdf', 'PDF')}${link('html', 'HTML')}${link('md', 'Markdown')}</p>`
}

function result(finding: ReportFinding): string {
  const { comparacao } = finding
  if (!comparacao) return '<p>Ainda é uma hipótese: não houve medição de antes e depois.</p>'
  return `${resultTable(comparacao)}<p class="suave">${esc(noiseSentence(comparacao))}</p>`
}

/** Prints of the screen, already checked and masked by the model. */
function screens(finding: ReportFinding): string {
  const names: [ScreenSlot, string][] = [
    ['antes', 'Antes, na cópia de teste'],
    ['depois', 'Depois, na cópia de teste'],
    ['ambiente_antes', 'Antes'],
    ['ambiente_depois', 'Depois'],
  ]
  const figures = names.flatMap(([slot, name]) => {
    const screen = finding.telas[slot]
    if (!screen) return []
    const { tela, rede } = screen
    const label = tela.local ? name : `${name}, no ambiente ${tela.ambiente}`
    const text = `${label}: ${ms(tela.mediana_ms)} de espera (mediana de ${count(tela.visitas.length, 'visita', 'visitas')})`
    return [
      `<figure><img src="${esc(rede.dados)}" alt="Aba Network. ${esc(text)}"><figcaption>${esc(text)}</figcaption></figure>`,
    ]
  })
  if (!figures.length) return ''
  const uses = finding.achado.telas?.uso ?? ''
  return `<h3>Na tela do usuário</h3><p>${esc(uses)}</p><div class="telas">${figures.join('')}</div>`
}

function section(finding: ReportFinding): string {
  const { achado, comparacao } = finding
  const { solucao } = achado
  const reference = (id: string) => {
    const item = achado.evidencias.find((evidence) => evidence.id === id)
    if (!item) return ''
    const where = item.tipo === 'codigo' ? `${item.arquivo}:${item.linha}` : item.mostra
    return `<span class="prova">${esc(where)}</span>`
  }
  const unchecked = achado.nao_verificado.length
    ? `<h3>O que não foi verificado</h3>${list(achado.nao_verificado)}`
    : ''
  return `<section id="${esc(achado.id)}" aria-labelledby="t-${esc(achado.id)}">
<header><div><h2 id="t-${esc(achado.id)}">${esc(achado.titulo)}</h2>
<p>${badge(finding.situacao)} <span class="suave">· <code>${esc(achado.api)}</code> · prioridade ${priorityNames[achado.prioridade]}</span></p></div>${ticketLinks(finding)}</header>
<div class="lado"><div>
<h3>O que acontece</h3><p>${esc(achado.explicacao)}</p><p>${esc(achado.causa.texto)}</p>
<h3>O que mudar</h3><p>${esc(solucao.muda ?? solucao.texto)}</p>${solucao.motivo ? `<p>${esc(solucao.motivo)}</p>` : ''}
</div><div><h3>Resultado do teste</h3>${result(finding)}</div></div>
${screens(finding)}
<h3>Riscos para o dev avaliar</h3>${riskTable(achado.riscos, reference)}
${unchecked}
${comparacao ? technical(comparacao) : ''}
</section>`
}

function kept(model: ReportModel): string {
  if (!model.sem_recomendacao.length) return ''
  const items = model.sem_recomendacao.map(
    (item) => `<li><code>${esc(item.api)}</code><span>${esc(item.motivo)}</span></li>`,
  )
  return `<section id="sem-recomendacao"><h2>Manter como está</h2><ul class="manter">${items.join('')}</ul></section>`
}

/** What every comparison shares appears once; the rest says which API it belongs to. */
function sharedFacts(model: ReportModel): string[] {
  const measured = model.achados.flatMap(({ achado, comparacao }) =>
    comparacao ? [{ api: achado.api, facts: environmentFacts(comparacao.ambiente) }] : [],
  )
  const common = (measured[0]?.facts ?? []).filter((fact) =>
    measured.every(({ facts }) => facts.includes(fact)),
  )
  const own = measured.flatMap(({ api, facts }) =>
    facts.filter((fact) => !common.includes(fact)).map((fact) => `${api} · ${fact}`),
  )
  return [...common, ...own]
}

function limits(model: ReportModel): string {
  const texts = [
    ...model.limites,
    'Os ganhos valem para este ambiente local; não são promessa para produção.',
    'O que não aparece nesta página não foi testado.',
  ]
  const facts = sharedFacts(model)
  const machine = facts.length ? fold('Onde foi medido', list(facts)) : ''
  return `<section id="limites"><h2>Limites e ambiente</h2>${list(texts)}${machine}</section>`
}

/** Standalone dashboard: no scripts and no network. */
export function renderPanel(model: ReportModel): string {
  const body = `<div class="pagina">${navigation(model)}<main>
<h1 id="visao-geral">Performance de ${esc(model.produto)}</h1>
<p class="conclusao">${esc(conclusion(model))}</p>
${tally(model)}
${overview(model)}
${ranked(model).map(section).join('\n')}
${kept(model)}
${othersSection(model.outras)}
${limits(model)}
</main></div>`
  return document(`Performance · ${esc(model.produto)}`, panelStyle, body)
}
