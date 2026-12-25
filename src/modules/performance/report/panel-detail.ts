import type { Comparacao, Evidencia, Risco } from '../../../contracts/performance.js'
import { list, pairsTable, queriesTable, responses } from './blocks.js'
import { queryGrowth } from './environment.js'
import { change, esc, ms, notMeasured, num, percent, upTo } from './format.js'
import type { ReportFinding } from './model.js'
import {
  across,
  databaseMs,
  firstCallCounts,
  measureName,
  measurePair,
  queriesVary,
  queryCounts,
} from './numbers.js'
import {
  anchor,
  block,
  fold,
  grid,
  mark,
  riskMark,
  riskOrder,
  scroll,
  type Tone,
} from './panel-parts.js'
import { hasScreens } from './panel-prints.js'
import { pendingScreens } from './ticket-screens.js'
import { isOpen, noiseSentence, priorityNames, riskText } from './words.js'

const statuses: Record<ReportFinding['situacao'], [Tone, 'check' | 'info' | 'alert', string]> = {
  comprovado: ['bom', 'check', 'Ganho comprovado'],
  promissor: ['atencao', 'info', 'Promissor'],
  inconclusivo: ['atencao', 'info', 'Inconclusivo'],
  descartado: ['ruim', 'alert', 'Descartado'],
  hipotese: ['neutro', 'info', 'Hipótese'],
}

function ticketLink({ achado, chamado }: ReportFinding): string {
  if (!chamado) return ''
  return `<p class="chamado"><a class="botao principal" href="chamados/${esc(achado.id)}.md">Abrir chamado (.md)</a></p>`
}

function header(finding: ReportFinding): string {
  const { achado, situacao } = finding
  return `<a class="voltar" href="#vista-analise">Voltar para a análise</a>
<header class="topo"><div><h1>${esc(achado.titulo)}</h1>
<p class="meta"><code>${esc(achado.api)}</code><span>Prioridade ${priorityNames[achado.prioridade]}</span>${mark(...statuses[situacao])}</p></div>${ticketLink(finding)}</header>`
}

const measure = (name: string, hint: string) =>
  hint ? `${name}<span class="nota">${hint}</span>` : name

interface Line {
  name: string
  before: number | null
  after: number | null
  unit: (value: number | null) => string
  /** Replaces the difference computed from the two values. */
  difference?: string
}

function lines(comparison: Comparacao): Line[] {
  const { medida_principal: main, resumo } = comparison
  const queries = queryCounts(comparison)
  const first = firstCallCounts(comparison)
  // The main measure repeats the gain of the summary, never a second calculation.
  const gain = resumo.ganho_percentual
  const own = gain ? `${percent(Math.abs(gain))} ${gain < 0 ? 'maior' : 'menor'}` : undefined
  const time = (name: string, key: 'p95' | 'p99', share: string): Line => ({
    name: measure(key, `${share} de cada 100 chamadas`),
    ...measurePair(comparison, key),
    unit: ms,
    ...(main === name && own ? { difference: own } : {}),
  })
  return [
    {
      name: measure('Tempo típico', 'metade das chamadas'),
      ...across(comparison, 'mediana_ms'),
      unit: ms,
      ...(main === 'mediana' && own ? { difference: own } : {}),
    },
    ...(main === 'mediana' ? [] : [time('p95', 'p95', '95'), time('p99', 'p99', '99')]),
    ...(first
      ? [{ name: measure('Consultas ao banco', 'na primeira chamada'), ...first, unit: upTo(true) }]
      : []),
    {
      name: measure(
        'Consultas ao banco',
        first ? 'ao repetir a mesma chamada' : 'na chamada mais pesada',
      ),
      before: queries?.before ?? null,
      after: queries?.after ?? null,
      unit: upTo(queriesVary(comparison)),
    },
    { name: 'Erros', ...across(comparison, 'erros_percentual'), unit: percent },
  ]
}

function resultGrid(comparison: Comparacao): string {
  const tone = comparison.veredito.situacao === 'comprovado' ? 'ganho' : ''
  const rows = lines(comparison).map(({ name, before, after, unit, difference }) => {
    const computed = before === null || after === null ? notMeasured : change(before, after)
    const better = before !== null && after !== null && after < before ? tone : ''
    return [
      name,
      `<span class="suave">${unit(before)}</span>`,
      `<strong class="${better}">${unit(after)}</strong>`,
      difference ?? computed,
    ]
  })
  return grid({
    label: 'Resultado do teste',
    head: ['Medida', 'Antes', 'Depois', 'Diferença'],
    rows,
    numeric: [1, 2, 3],
  })
}

function summary({ achado, comparacao }: ReportFinding): string {
  const { solucao } = achado
  const why = solucao.motivo ? `<p>${esc(solucao.motivo)}</p>` : ''
  const result = comparacao
    ? resultGrid(comparacao)
    : '<p>Ainda é uma hipótese: não houve medição de antes e depois.</p>'
  return `<div class="lado"><div><h2>O que acontece hoje</h2><p>${esc(achado.explicacao)}</p><p>${esc(achado.causa.texto)}</p>
<h2>O que mudar</h2><p>${esc(solucao.muda ?? solucao.texto)}</p>${why}</div><div>${result}</div></div>`
}

/** Where a proof is: file and line for code, else what it shows. */
function proofPlace(evidences: readonly Evidencia[], id: string): string {
  const item = evidences.find((evidence) => evidence.id === id)
  if (!item) return ''
  return item.tipo === 'codigo' ? `${item.arquivo}:${item.linha}` : item.mostra
}

function riskCell(risk: Risco, evidences: readonly Evidencia[]): string {
  const proofs = risk.evidencias.map((id) => proofPlace(evidences, id)).filter(Boolean)
  const proof = proofs.length
    ? `<span class="nota">Prova: ${proofs.map(esc).join('; ')}</span>`
    : ''
  return `${esc(riskText(risk))}${proof}`
}

/** Risks of a finding, what asks for attention first. */
export function risksBlock({
  achado,
}: {
  achado: Pick<ReportFinding['achado'], 'riscos' | 'evidencias'>
}): string {
  const sorted = [...achado.riscos].sort(
    (left, right) => riskOrder(left.situacao) - riskOrder(right.situacao),
  )
  const asking = sorted.filter((risk) => isOpen(risk.situacao)).length
  const first =
    asking === 1
      ? '1 ponto pede atenção e vem primeiro. '
      : asking
        ? `${asking} pontos pedem atenção e vêm primeiro. `
        : ''
  const table = grid({
    label: 'Riscos',
    head: ['O que pode ser afetado', 'Situação', 'O que sabemos'],
    rows: sorted.map((risk) => [
      esc(risk.alvo),
      riskMark(risk.situacao),
      riskCell(risk, achado.evidencias),
    ]),
    size: 'larga',
  })
  return block('Riscos para o dev avaliar', `${first}A decisão final é do dev.`, table)
}

/** Files and lines of the cause. */
export function codePlaces({
  achado,
}: {
  achado: Pick<ReportFinding['achado'], 'causa' | 'evidencias'>
}): string {
  const places = achado.causa.evidencias.flatMap((id) => {
    const item = achado.evidencias.find((evidence) => evidence.id === id)
    if (!item) return []
    const shown = `<p>${esc(item.mostra)}</p>`
    if (item.tipo === 'codigo')
      return [
        `${shown}<pre>${esc(item.trecho)}</pre><p><code>${esc(item.arquivo)}:${item.linha}</code></p>`,
      ]
    return item.tipo === 'arquivo' ? [`${shown}<p><code>${esc(item.arquivo)}</code></p>`] : [shown]
  })
  return places.length ? block('Onde está no código', '', places.join('')) : ''
}

function trustRows(finding: ReportFinding, comparison: Comparacao): string[][] {
  const { resumo, pares, equivalencia: same } = comparison
  const prints = hasScreens(finding)
    ? '<a href="#vista-prints">Veja na aba Prints</a>'
    : 'Não há prints desta API'
  return [
    [
      'Repetições',
      `${num(resumo.pares_favoraveis)} de ${num(pares.length)} pares de antes e depois a favor da mudança`,
    ],
    [
      'Respostas',
      same
        ? `${num(same.iguais)} de ${num(same.comparadas)} chamadas comparadas com resposta igual`
        : notMeasured,
    ],
    ['Oscilação da máquina', esc(noiseSentence(comparison))],
    ['Medida que decide', measureName(comparison.medida_principal)],
    ['Condições do teste', esc(finding.achado.condicoes)],
    ['Prints da tela', prints],
  ]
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
  const table = grid({
    label: 'Tempo no banco',
    head: ['Versão', 'Tempo mediano da chamada', 'No banco (média)', 'Resto (aproximado)'],
    rows: [
      row('Antes', median.before, databaseMs(queries.original)),
      row('Depois', median.after, databaseMs(queries.alterada)),
    ],
    numeric: [1, 2, 3],
  })
  return `${table}<p class="suave">Estimativa: o tempo do banco é a média das consultas; o resto é a diferença para a chamada mediana (metade foi mais rápida que ela).</p>`
}

/** Technical material, closed until someone needs it. */
function technical(finding: ReportFinding): string {
  const { achado, comparacao } = finding
  const pending = [...pendingScreens(finding), ...achado.nao_verificado]
  const unchecked = pending.length
    ? fold('Para o QA acompanhar: o que este teste não cobriu', list(pending))
    : ''
  const other = fold('Outra opção que avaliamos', `<p>${esc(achado.solucao.alternativa)}</p>`)
  if (!comparacao) return `${other}${unchecked}`
  const reasons = comparacao.veredito.motivos
  const queries = `${queriesTable(comparacao)}${queryGrowth(comparacao.ambiente)}`
  return [
    reasons.length ? fold('Por que chegamos a esta situação', list(reasons)) : '',
    fold('Tempo de cada rodada', scroll('Tempo de cada rodada', pairsTable(comparacao))),
    fold(
      'Consultas ao banco, uma por uma',
      `${scroll('Consultas ao banco', queries)}${whereTime(comparacao)}`,
    ),
    fold('Respostas comparadas', scroll('Respostas comparadas', responses(comparacao))),
    other,
    unchecked,
  ].join('')
}

function trust(finding: ReportFinding): string {
  const { comparacao } = finding
  if (!comparacao) return technical(finding)
  const table = grid({
    label: 'O que conferimos',
    head: ['O que conferimos', 'Resultado'],
    rows: trustRows(finding, comparacao),
    size: 'livre',
  })
  return block('Por que dá para confiar no resultado', '', `${table}${technical(finding)}`)
}

/** Everything about one finding. */
export function detailView(finding: ReportFinding): string {
  return `<article class="vista detalhe" id="${esc(anchor(finding.achado.id))}">
${header(finding)}
${summary(finding)}
${risksBlock(finding)}
${codePlaces(finding)}
${trust(finding)}
</article>`
}
