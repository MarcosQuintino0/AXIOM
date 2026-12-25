import type { Comparacao } from '../../../contracts/performance.js'
import { MIN_RESPONSES_P99 } from '../api/statistics.js'
import { change, ms, num, percent, upTo } from './format.js'
import type { ReportFinding } from './model.js'
import {
  across,
  firstCallCounts,
  measureName,
  measurePair,
  type Pairwise,
  queriesVary,
  queryCounts,
} from './numbers.js'
import { type Block, bold, grid, paragraph, type Rich, title } from './ticket-blocks.js'
import { environmentResult, screenResult } from './ticket-screens.js'

interface Line {
  name: string
  values: Pairwise
  unit: (value: number) => string
}

function cells({ name, values, unit }: Line): Rich[] {
  const difference = change(values.before, values.after)
  return [[name], [unit(values.before)], [unit(values.after)], [difference]]
}

/** Difference of the main measure, as the summary of the comparison gives it. */
function mainGain({ resumo: { ganho_percentual: gain } }: Comparacao): Rich {
  if (!gain) return ['igual']
  return [`${percent(Math.abs(gain))} ${gain < 0 ? 'maior' : 'menor'}`]
}

/** The main measure repeats the gain of the summary, never a second calculation. */
function percentileCells(comparison: Comparacao, measure: 'p95' | 'p99'): Rich[] {
  const row = cells({
    name: measure === 'p99' ? '99 de cada 100 chamadas (p99)' : '95 de cada 100 chamadas (p95)',
    values: measurePair(comparison, measure),
    unit: ms,
  })
  if (measure !== comparison.medida_principal || !comparison.resumo.ganho_percentual) return row
  return [...row.slice(0, 3), mainGain(comparison)]
}

/** In a quick proof the typical time is the main measure, so it repeats the gain of the summary. */
function typicalCells(comparison: Comparacao, line: Line): Rich[] {
  const row = cells(line)
  return comparison.medida_principal === 'mediana'
    ? [...row.slice(0, 3), mainGain(comparison)]
    : row
}

/** When a cache hides the queries of a repeated call, the first call comes before it. */
function queryRows(comparison: Comparacao): Rich[][] {
  const counts = queryCounts(comparison)
  if (!counts) return []
  const first = firstCallCounts(comparison)
  const name = first ? 'Consultas ao repetir a mesma chamada' : 'Consultas ao banco por chamada'
  const repeated = cells({ name, values: counts, unit: upTo(queriesVary(comparison)) })
  if (!first) return [repeated]
  return [
    cells({ name: 'Consultas na primeira chamada', values: first, unit: upTo(true) }),
    repeated,
  ]
}

/** Before and after of the numbers a developer asks about. */
function comparisonTable(comparison: Comparacao): Block {
  const quick = comparison.medida_principal === 'mediana'
  const typical: Line = {
    name: 'Metade das chamadas (mediana)',
    values: across(comparison, 'mediana_ms'),
    unit: ms,
  }
  const errors: Line = {
    name: 'Erros',
    values: across(comparison, 'erros_percentual'),
    unit: percent,
  }
  const rows = [
    typicalCells(comparison, typical),
    ...(quick ? [] : [percentileCells(comparison, 'p95')]),
    ...(comparison.medida_principal === 'p99' ? [percentileCells(comparison, 'p99')] : []),
    ...queryRows(comparison),
    cells(errors),
  ]
  return grid(['Medida', 'Antes', 'Depois', 'Diferença'], rows, [1, 2, 3])
}

function repeated({ pares, resumo }: Comparacao): string {
  const { pares_favoraveis: favorable } = resumo
  const all = favorable === pares.length
  const agreed = all ? 'em todas' : `em ${num(favorable)} delas`
  return `Repetimos o antes e depois ${num(pares.length)} vezes, e ${agreed} a versão nova foi mais rápida.`
}

/** With few responses the p99 rests on a handful of calls, so it is not shown at all. */
function measureNote({ medida_principal: measure, pares }: Comparacao): string {
  if (measure === 'p99') return ''
  if (measure === 'mediana')
    return ' Cada versão recebeu poucas chamadas, uma por vez. O tempo com muitas pessoas ao mesmo tempo não foi medido.'
  const fewest = Math.min(
    ...pares.flatMap(({ original, alterada }) => [original.respostas, alterada.respostas]),
  )
  const reason =
    fewest < MIN_RESPONSES_P99
      ? `: uma rodada teve ${num(fewest)} respostas, e o p99 pede pelo menos ${num(MIN_RESPONSES_P99)}`
      : ''
  return ` Usamos o p95 no lugar do p99${reason}.`
}

/** A gain that is only in the slower calls says what happened to the others. */
function slowerP95(comparison: Comparacao): Block[] {
  const { before, after } = measurePair(comparison, 'p95')
  if (comparison.medida_principal !== 'p99' || after <= before) return []
  const text = `O ganho está nas chamadas mais lentas (p99). No p95 piorou: de ${ms(before)} para ${ms(after)}.`
  return [paragraph(text)]
}

/** How much it improved, the short table and the screen after the change. */
export function resultSection(finding: ReportFinding, comparison: Comparacao): Block[] {
  const measure = comparison.medida_principal
  const { before, after } = measurePair(comparison, measure)
  const gain = comparison.resumo.ganho_percentual
  return [
    title(2, 'Resultado'),
    paragraph(
      'Com a ajuda de agentes de IA, estudamos o código e testamos uma mudança na cópia. A API ficou ',
      bold(`${percent(Math.abs(gain))} mais ${gain < 0 ? 'lenta' : 'rápida'}`),
      `: de ${ms(before)} para ${ms(after)} (${measureName(measure)}).`,
    ),
    comparisonTable(comparison),
    ...slowerP95(comparison),
    paragraph(
      `${repeated(comparison)} O ganho vale para este teste local; em produção ele pode ser diferente.${measureNote(comparison)}`,
    ),
    ...screenResult(finding),
    ...environmentResult(finding),
  ]
}
