import type { Comparacao, Consulta } from '../../../contracts/performance.js'
import { esc, ms, notMeasured, num, percent } from './format.js'
import { abbreviateSql } from './sql.js'

/** Table that becomes stacked rows on narrow screens. Cells are trusted HTML. */
export function table(head: string[], rows: string[][], numeric: number[] = []): string {
  const cell = (content: string, index: number) =>
    `<td data-rotulo="${esc(head[index])}"${numeric.includes(index) ? ' class="num"' : ''}>${content}</td>`
  const header = head
    .map(
      (name, index) =>
        `<th scope="col"${numeric.includes(index) ? ' class="num"' : ''}>${esc(name)}</th>`,
    )
    .join('')
  const body = rows.map((row) => `<tr>${row.map(cell).join('')}</tr>`).join('')
  return `<table><thead><tr>${header}</tr></thead><tbody>${body}</tbody></table>`
}

/** Bulleted or numbered list of plain texts. */
export function list(items: readonly string[], ordered = false): string {
  const tag = ordered ? 'ol' : 'ul'
  return `<${tag}>${items.map((item) => `<li>${esc(item)}</li>`).join('')}</${tag}>`
}

/** Pairs of a quick proof, told by the typical time. */
function quickPairsTable({ pares }: Comparacao): string {
  const rows = pares.map(({ original, alterada }, index) => [
    `Par ${index + 1}`,
    ms(original.mediana_ms),
    ms(alterada.mediana_ms),
    `${num(original.respostas)} / ${num(alterada.respostas)}`,
  ])
  const head = ['Par', 'Tempo típico antes', 'Tempo típico depois', 'Respostas antes / depois']
  return table(head, rows, [1, 2, 3])
}

/** Every pair of rounds with the numbers behind the chart. */
export function pairsTable(comparison: Comparacao): string {
  if (comparison.medida_principal === 'mediana') return quickPairsTable(comparison)
  const rows = comparison.pares.map((pair, index) => [
    `Par ${index + 1}`,
    ms(pair.original.p99_ms),
    ms(pair.alterada.p99_ms),
    ms(pair.original.p95_ms),
    ms(pair.alterada.p95_ms),
    `${num(pair.original.respostas)} / ${num(pair.alterada.respostas)}`,
    `${percent(pair.original.erros_percentual)} / ${percent(pair.alterada.erros_percentual)}`,
  ])
  const head = [
    'Par',
    'p99 antes',
    'p99 depois',
    'p95 antes',
    'p95 depois',
    'Respostas antes / depois',
    'Erros antes / depois',
  ]
  return table(head, rows, [1, 2, 3, 4, 5, 6])
}

/** The full statement stays one click away. */
function statement(sql: string): string {
  const short = abbreviateSql(sql)
  const code = `<code class="sql">${esc(short.texto)}</code>`
  if (!short.abreviado) return code
  return `${code}<details><summary>SQL completo</summary><code class="sql">${esc(sql)}</code></details>`
}

/** Statements of both versions side by side. */
export function queriesTable(comparison: Comparacao): string {
  const queries = comparison.consultas
  if (!queries) return `<p>Consultas ao banco: ${notMeasured}.</p>`
  const all = [...new Set([...queries.original, ...queries.alterada].map((query) => query.sql))]
  const find = (items: Consulta[], sql: string) => items.find((query) => query.sql === sql)
  const calls = (query: Consulta | undefined) => num(query?.chamadas_por_requisicao ?? 0)
  const time = (query: Consulta | undefined) => (query ? ms(query.tempo_medio_ms) : 'não roda')
  const rows = all.map((sql) => {
    const before = find(queries.original, sql)
    const after = find(queries.alterada, sql)
    return [statement(sql), calls(before), calls(after), time(before), time(after)]
  })
  const head = [
    'Consulta',
    'Vezes por chamada antes',
    'Vezes depois',
    'Tempo médio antes',
    'Tempo médio depois',
  ]
  return table(head, rows, [1, 2, 3, 4])
}

/** What the response comparison showed. */
export function responses(comparison: Comparacao): string {
  const same = comparison.equivalencia
  if (!same) return `<p>Comparação das respostas: ${notMeasured}.</p>`
  const total = `<p>${num(same.iguais)} de ${num(same.comparadas)} respostas ficaram iguais entre as duas versões.</p>`
  if (!same.diferencas.length)
    return same.requisicoes?.length
      ? `${total}<p>Chamadas comparadas:</p>${list(same.requisicoes)}`
      : total
  const rows = same.diferencas
    .slice(0, 10)
    .map((item) => [item.requisicao, item.caminho, item.original, item.alterada].map(esc))
  return `${total}${table(['Requisição', 'Campo', 'Antes', 'Depois'], rows)}`
}
