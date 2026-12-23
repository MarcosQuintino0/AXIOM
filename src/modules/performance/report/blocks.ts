import type { Comparacao, Consulta, Risco } from '../../../contracts/performance.js'
import { change, esc, ms, notMeasured, num, percent } from './format.js'
import { across, measurePair, queryCounts } from './numbers.js'
import { abbreviateSql } from './sql.js'
import { impactNames } from './words.js'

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

function row(
  name: string,
  before: number | null,
  after: number | null,
  unit: (value: number | null) => string,
): string[] {
  const difference = before === null || after === null ? notMeasured : change(before, after)
  return [name, unit(before), unit(after), difference]
}

/** p99, p95, database calls and errors, before and after. */
export function resultTable(comparison: Comparacao): string {
  const p99 = measurePair(comparison, 'p99')
  const p95 = measurePair(comparison, 'p95')
  const errors = across(comparison, 'erros_percentual')
  const queries = queryCounts(comparison)
  const { medida_principal: main, resumo } = comparison
  // The main measure repeats the gain of the summary, never a second calculation.
  const gain = `${percent(Math.abs(resumo.ganho_percentual))} ${resumo.ganho_percentual < 0 ? 'maior' : 'menor'}`
  const time = (name: string, pair: typeof p99) => {
    const cells = row(name, pair.before, pair.after, ms)
    return name === main && resumo.ganho_percentual ? [...cells.slice(0, 3), gain] : cells
  }
  const rows = [
    time('p99', p99),
    time('p95', p95),
    row('Consultas ao banco por chamada', queries?.before ?? null, queries?.after ?? null, num),
    row('Erros', errors.before, errors.after, percent),
  ]
  return table(['Medida', 'Antes', 'Depois', 'Diferença'], rows, [1, 2, 3])
}

/** Every pair of rounds with the numbers behind the chart. */
export function pairsTable(comparison: Comparacao): string {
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

/** On screen the full statement stays one click away; on paper only the short one fits. */
function statement(sql: string, medium: 'tela' | 'papel'): string {
  const short = abbreviateSql(sql)
  const code = `<code class="sql">${esc(short.texto)}</code>`
  if (!short.abreviado || medium === 'papel') return code
  return `${code}<details><summary>SQL completo</summary><code class="sql">${esc(sql)}</code></details>`
}

/** Statements of both versions side by side. */
export function queriesTable(comparison: Comparacao, medium: 'tela' | 'papel'): string {
  const queries = comparison.consultas
  if (!queries) return `<p>Consultas ao banco: ${notMeasured}.</p>`
  const all = [...new Set([...queries.original, ...queries.alterada].map((query) => query.sql))]
  const find = (items: Consulta[], sql: string) => items.find((query) => query.sql === sql)
  const calls = (query: Consulta | undefined) => num(query?.chamadas_por_requisicao ?? 0)
  const time = (query: Consulta | undefined) => (query ? ms(query.tempo_medio_ms) : 'não roda')
  const rows = all.map((sql) => {
    const before = find(queries.original, sql)
    const after = find(queries.alterada, sql)
    return [statement(sql, medium), calls(before), calls(after), time(before), time(after)]
  })
  const head = [
    'Consulta',
    'Vezes por chamada antes',
    'Vezes depois',
    'Tempo médio antes',
    'Tempo médio depois',
  ]
  const shortened = medium === 'papel' && all.some((sql) => abbreviateSql(sql).abreviado)
  const note = shortened
    ? `<p class="suave">Consultas longas foram abreviadas. O texto completo está no painel e em comparacoes/${esc(comparison.id)}.json.</p>`
    : ''
  return `${table(head, rows, [1, 2, 3, 4])}${note}`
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

/** Longer diffs are cut; the complete file stays in the evidence folder. */
const diffLines = 80

/** Unified diff generated by the comparison, with added and removed lines marked. */
export function diffBlock(diff: string | null, file: string): string {
  if (!diff)
    return '<p>A comparação não gravou o diff da mudança. Repita a medição para gerá-lo.</p>'
  const all = diff.replace(/\r?\n$/, '').split(/\r?\n/)
  const left = all.length - diffLines
  const note =
    left > 0
      ? `<p class="suave">Aqui está a parte inicial; ${num(left)} ${left === 1 ? 'linha ficou' : 'linhas ficaram'} de fora. O diff completo está em <code>${esc(file)}</code>.</p>`
      : `<p class="suave">Diff gerado pela comparação, em <code>${esc(file)}</code>.</p>`
  const rows = all.slice(0, diffLines).map((line) => {
    const header = line.startsWith('+++') || line.startsWith('---')
    const kind = header
      ? 'meta'
      : line.startsWith('+')
        ? 'mais'
        : line.startsWith('-')
          ? 'menos'
          : line.startsWith('@@')
            ? 'meta'
            : 'igual'
    return `<span class="${kind}">${esc(line) || ' '}</span>`
  })
  return `<pre class="diff"><code>${rows.join('')}</code></pre>${note}`
}

/** Risks with their proof; the developer assessment is always pending. */
export function riskTable(risks: readonly Risco[], reference: (id: string) => string): string {
  const rows = risks.map((risk) => {
    const proof = risk.evidencias.map(reference).join(' ')
    const reason = risk.motivo ? `Motivo: ${esc(risk.motivo)}` : ''
    return [
      `<span><strong>${esc(risk.alvo)}.</strong> ${esc(risk.descricao)}</span>`,
      `<span class="impacto ${risk.situacao}">${impactNames[risk.situacao]}</span>`,
      [proof, reason].filter(Boolean).join(' '),
      'Pendente',
    ]
  })
  return table(['O que pode ser afetado', 'Situação', 'Evidência', 'Avaliação do dev'], rows)
}
