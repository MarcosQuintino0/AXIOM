import type { Comparacao } from '../../../contracts/performance.js'
import { change, ms, num, percent, upTo } from './format.js'
import type { ReportFinding } from './model.js'
import { across, measurePair, type Pairwise, queriesVary, queryCounts } from './numbers.js'
import { type Block, bold, grid, note, paragraph, type Rich, title } from './ticket-blocks.js'
import { type Proof, proofLinks } from './ticket-proofs.js'
import { environmentResult, screenResult } from './ticket-screens.js'

const minimumForP99 = 1000

interface Line {
  name: string
  meaning: string
  values: Pairwise
  unit: (value: number) => string
}

function cells({ name, meaning, values, unit }: Line): Rich[] {
  const difference = change(values.before, values.after)
  return [[bold(name), `: ${meaning}`], [unit(values.before)], [unit(values.after)], [difference]]
}

/** The main measure repeats the gain of the summary, never a second calculation. */
function percentileCells(comparison: Comparacao, measure: 'p95' | 'p99'): Rich[] {
  const share = measure === 'p99' ? '99' : '95'
  const row = cells({
    name: measure,
    meaning: `${share} de cada 100 chamadas terminam em até este tempo`,
    values: measurePair(comparison, measure),
    unit: ms,
  })
  const gain = comparison.resumo.ganho_percentual
  if (measure !== comparison.medida_principal || !gain) return row
  return [...row.slice(0, 3), [`${percent(Math.abs(gain))} ${gain < 0 ? 'maior' : 'menor'}`]]
}

/** Before and after of the numbers a developer asks about, each explained. */
function comparisonTable(comparison: Comparacao): Block {
  const typical: Line = {
    name: 'Tempo típico (mediana)',
    meaning: 'metade das chamadas termina em até este tempo',
    values: across(comparison, 'mediana_ms'),
    unit: ms,
  }
  const errors: Line = {
    name: 'Erros',
    meaning: 'chamadas que falharam',
    values: across(comparison, 'erros_percentual'),
    unit: percent,
  }
  const counts = queryCounts(comparison)
  const varies = queriesVary(comparison)
  const calls = counts
    ? [
        cells({
          name: 'Consultas ao banco por chamada',
          meaning: varies
            ? 'idas ao banco no maior caso testado; a quantidade muda com os dados pedidos'
            : 'idas ao banco em cada pedido à API',
          values: counts,
          unit: upTo(varies),
        }),
      ]
    : []
  const rows = [
    cells(typical),
    percentileCells(comparison, 'p95'),
    percentileCells(comparison, 'p99'),
    ...calls,
    cells(errors),
  ]
  return grid(['Medida', 'Antes', 'Depois', 'Diferença'], rows, [1, 2, 3])
}

function confidence(comparison: Comparacao): string {
  const pairs = comparison.pares.length
  const favorable = comparison.resumo.pares_favoraveis
  const agreed = favorable === pairs ? 'todos a favor da mudança' : `${num(favorable)} a favor`
  const stability = comparison.estabilidade
  const noise = stability
    ? `A variação normal desta máquina foi de ${percent(stability.diferenca_percentual)} (a versão original contra ela mesma).`
    : 'A variação normal desta máquina não foi medida.'
  return `Confiança: repetimos o teste em ${num(pairs)} pares de antes e depois, ${agreed}. ${noise}`
}

function measureNote(comparison: Comparacao): Block[] {
  if (comparison.medida_principal === 'p99') {
    const { before, after } = measurePair(comparison, 'p95')
    return after > before
      ? [
          note(
            `O ganho está nas chamadas mais lentas (p99). No p95 piorou: de ${ms(before)} para ${ms(after)}.`,
          ),
        ]
      : []
  }
  const fewest = Math.min(
    ...comparison.pares.flatMap((pair) => [pair.original.respostas, pair.alterada.respostas]),
  )
  const reason =
    fewest < minimumForP99
      ? `, porque houve rodada com ${num(fewest)} respostas, menos de ${num(minimumForP99)}`
      : ''
  return [note(`A medida principal deste teste é o p95, e não o p99${reason}.`)]
}

/** What was measured, how much it improved and how sure the test is. */
export function resultSection(
  finding: ReportFinding,
  comparison: Comparacao,
  proofs: readonly Proof[],
): Block[] {
  const measure = comparison.medida_principal
  const { before, after } = measurePair(comparison, measure)
  const gain = comparison.resumo.ganho_percentual
  return [
    title(2, 'Resultado'),
    paragraph(
      'Com a ajuda de agentes de IA, estudamos o código-fonte e testamos uma mudança na cópia do sistema. Neste teste, a API ficou ',
      bold(`${percent(Math.abs(gain))} mais ${gain < 0 ? 'lenta' : 'rápida'}`),
      `: de ${ms(before)} para ${ms(after)} (${measure}).`,
    ),
    comparisonTable(comparison),
    ...measureNote(comparison),
    paragraph(confidence(comparison)),
    note(...proofLinks(proofs, ['carga', 'respostas', 'consultas'])),
    ...screenResult(finding),
    ...environmentResult(finding),
  ]
}
