import type { Comparacao, Situacao } from '../../../contracts/performance.js'
import { esc, ms, notMeasured, num, upTo } from './format.js'
import type { ReportModel } from './model.js'
import { across, measurePair, type Pairwise, queriesVary, queryCounts } from './numbers.js'
import { type OtherComparison, otherRows } from './others.js'
import { anchor, block, fold, grid, mark, nameOf, ranked, type Tone } from './panel-parts.js'

const results: Record<Situacao, [Tone, 'check' | 'info' | 'alert', string]> = {
  comprovado: ['bom', 'check', 'Ganho comprovado'],
  promissor: ['atencao', 'info', 'Promissor'],
  inconclusivo: ['atencao', 'info', 'Inconclusivo'],
  descartado: ['atencao', 'alert', 'Descartado'],
}

const stacked = (before: string, after: string) =>
  `<span class="par"><span class="suave">${before}</span><strong>${after}</strong></span>`

const times = (pair: Pairwise) => stacked(ms(pair.before), ms(pair.after))

function queries(comparison: Comparacao): string {
  const counts = queryCounts(comparison)
  if (!counts) return notMeasured
  const total = upTo(queriesVary(comparison))
  return stacked(total(counts.before), total(counts.after))
}

/** One measured comparison; `name` is trusted HTML. */
function row(name: string, comparison: Comparacao): string[] {
  const same = comparison.equivalencia
  const measured = comparison.pares.length > 0
  // Few calls say nothing about the slowest ones.
  const tail = (measure: 'p95' | 'p99') =>
    comparison.medida_principal === 'mediana'
      ? 'prova rápida'
      : times(measurePair(comparison, measure))
  const cell = (content: () => string) => (measured ? content() : 'nenhum par medido')
  return [
    name,
    cell(() => times(across(comparison, 'mediana_ms'))),
    cell(() => tail('p95')),
    cell(() => tail('p99')),
    queries(comparison),
    same ? `${num(same.iguais)} de ${num(same.comparadas)}` : notMeasured,
    mark(...results[comparison.veredito.situacao]),
  ]
}

const detail = (lines: string[]) =>
  lines
    .filter(Boolean)
    .map((line) => `<span class="nota">${line}</span>`)
    .join('')

const advice = ({ id, comparacao }: OtherComparison) =>
  comparacao ? '' : `Rode o comparar de novo ou apague comparacoes/${id}.json.`

/** A comparison that no finding cites keeps its ID and the reasons of its verdict. */
function otherRow(other: OtherComparison, whole: string | undefined): string[] {
  const [texts] = otherRows([other])
  const why = texts?.motivos ?? ''
  const name =
    other.id === whole
      ? `<span>As mudanças juntas</span>${fold('Sobre esta comparação', detail([other.id, why].map(esc)))}`
      : `<span>Teste ${esc(other.id)}</span>${detail([texts?.api ?? '', why, advice(other)].map(esc))}`
  if (other.comparacao) {
    const cells = row(name, other.comparacao)
    if (other.substituida === undefined) return cells
    return [...cells.slice(0, -1), mark('atencao', 'alert', 'Substituída, não aplicar')]
  }
  return [name, '', '', '', '', '', mark('atencao', 'alert', 'Não conferida')]
}

/** The whole-system comparison is listed once, even when a finding also cites it. */
function testRows(model: ReportModel): string[][] {
  const cited = ranked(model).flatMap(({ achado, comparacao }) =>
    comparacao
      ? [row(`<a href="#${esc(anchor(achado.id))}">${esc(nameOf(achado))}</a>`, comparacao)]
      : [],
  )
  const whole = model.conjunto?.id
  const others = [...model.outras].sort(
    (left, right) => Number(right.id === whole) - Number(left.id === whole),
  )
  return [...cited, ...others.map((other) => otherRow(other, whole))]
}

function repetitions(model: ReportModel): string {
  const comparisons = [
    ...model.achados.map((item) => item.comparacao),
    ...model.outras.map((item) => item.comparacao),
  ]
  const totals = new Set(comparisons.flatMap((item) => (item ? [item.pares.length] : [])))
  const [total] = totals
  return totals.size === 1 && total !== 1
    ? `Cada teste foi repetido em ${num(total)} pares de antes e depois.`
    : 'Os testes foram repetidos em pares de antes e depois.'
}

const legend =
  'Em cada par, o número de cima é antes e o de baixo é depois. Tempo típico: metade das chamadas termina em até este tempo. p95 e p99: o mesmo para 95 e 99 de cada 100.'

/** Every before-and-after test, including the ones that no finding cites. */
export function testsSection(model: ReportModel): string {
  const rows = testRows(model)
  if (!rows.length) return block('Testes de antes e depois', 'Nenhum teste foi medido.', '')
  const table = grid({
    label: 'Testes de antes e depois',
    head: [
      'Teste',
      'Tempo típico',
      'p95',
      'p99',
      'Consultas ao banco',
      'Respostas iguais',
      'Resultado',
    ],
    rows,
    numeric: [1, 2, 3, 4, 5],
    size: 'enorme',
  })
  const others = model.outras.length
    ? '<p class="suave pequeno">Outras comparações feitas, sem achado, também aparecem aqui com o motivo do resultado.</p>'
    : ''
  return block(
    'Testes de antes e depois',
    repetitions(model),
    `<p class="suave pequeno">${legend}</p>${table}${others}`,
  )
}
