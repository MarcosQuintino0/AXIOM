import type { Achado, AchadosFile, Comparacao, Rodada } from '../../../contracts/performance.js'
import { gainPercent, median } from './numbers.js'
import type { Problems } from './shape.js'

interface Measured {
  ms: number[]
  percent: number[]
}

const numberPattern = String.raw`(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?)`
const withUnit = new RegExp(`${numberPattern}\\s*(ms\\b|milissegundos?\\b|%|por cento\\b)`, 'giu')
const percentile = new RegExp(
  `\\bp\\s?(?:50|95|99)\\b\\s*(?:de|em|:|=|~|foi de|ficou em|está em)?\\s*${numberPattern}(?![\\d.,]*\\s*(?:ms\\b|milissegundo|%|por cento))`,
  'giu',
)
/** Acceptance criteria state targets, which are not measurements. */
const target =
  /(?:pelo menos|no mínimo|no máximo|menos de|mais de|abaixo de|acima de|até|meta de)\s*$/iu

function rounds(comparison: Comparacao): Rodada[] {
  return comparison.pares.flatMap((pair) => [pair.original, pair.alterada])
}

function collect(comparison: Comparacao, into: Measured): void {
  const all = rounds(comparison)
  const { resumo, estabilidade, consultas } = comparison
  into.ms.push(resumo.original_ms, resumo.alterada_ms, Math.abs(resumo.ganho_ms))
  into.percent.push(Math.abs(resumo.ganho_percentual))
  for (const key of ['mediana_ms', 'p95_ms', 'p99_ms', 'maximo_ms'] as const) {
    into.ms.push(...all.map((round) => round[key]))
    const before = median(comparison.pares.map((pair) => pair.original[key]))
    const after = median(comparison.pares.map((pair) => pair.alterada[key]))
    into.ms.push(before, after, Math.abs(before - after))
    into.percent.push(Math.abs(gainPercent(before, after)))
  }
  for (const round of all)
    into.percent.push(round.erros_percentual, round.conferencias_percentual ?? Number.NaN)
  if (estabilidade)
    into.percent.push(estabilidade.diferenca_percentual, estabilidade.limite_percentual)
  for (const query of [...(consultas?.original ?? []), ...(consultas?.alterada ?? [])])
    into.ms.push(query.tempo_medio_ms)
}

function matches(written: string, measured: readonly number[]): boolean {
  const grouped = /^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(written)
  const plain = (grouped ? written.replaceAll('.', '') : written).replace(',', '.')
  const decimals = plain.split('.')[1]?.length ?? 0
  return measured.some((value) => value.toFixed(decimals) === Number(plain).toFixed(decimals))
}

function unsupported(text: string, measured: Measured, targets: boolean): string[] {
  const found: string[] = []
  for (const match of text.matchAll(withUnit)) {
    if (targets && target.test(text.slice(0, match.index))) continue
    const unit = (match[2] ?? '').toLowerCase()
    const list = unit === '%' || unit === 'por cento' ? measured.percent : measured.ms
    if (!matches(match[1] ?? '', list)) found.push(match[0])
  }
  for (const match of text.matchAll(percentile))
    if (!matches(match[1] ?? '', measured.ms)) found.push(match[0])
  return found
}

function findingTexts(achado: Achado): [string, string][] {
  return [
    ['titulo', achado.titulo],
    ['explicacao', achado.explicacao],
    ['causa', achado.causa.texto],
    ['solucao', achado.solucao.texto],
    ['alternativa', achado.solucao.alternativa],
    ['condicoes', achado.condicoes],
    ['desfazer', achado.desfazer],
    ...achado.riscos.flatMap((risk): [string, string][] => [
      ['risco', risk.alvo],
      ['risco', risk.descricao],
      ['risco', risk.motivo ?? ''],
    ]),
    ...achado.evidencias.map((item): [string, string] => [item.id, item.mostra]),
    ...achado.nao_verificado.map((text): [string, string] => ['nao_verificado', text]),
    ...achado.reproduzir.map((text): [string, string] => ['reproduzir', text]),
  ]
}

function report(
  where: string,
  text: string,
  measured: Measured,
  problems: Problems,
  targets = false,
): void {
  for (const claim of unsupported(text, measured, targets))
    problems.add(where, `medida "${claim.trim()}" não está em nenhuma comparação; retire do texto`)
}

/** Refuse numbers typed by the agent that the comparisons never measured. */
export function checkClaims(
  findings: AchadosFile,
  comparisons: ReadonlyMap<string, Comparacao>,
  problems: Problems,
): void {
  const everything: Measured = { ms: [], percent: [] }
  for (const comparison of comparisons.values()) collect(comparison, everything)
  for (const achado of findings.achados) {
    const measured: Measured = { ms: [], percent: [] }
    const comparison = comparisons.get(achado.comparacao ?? '')
    if (comparison) collect(comparison, measured)
    for (const [field, text] of findingTexts(achado))
      report(`${achado.id}.${field}`, text, measured, problems)
    for (const text of achado.criterios_de_aceite)
      report(`${achado.id}.criterios_de_aceite`, text, measured, problems, true)
  }
  for (const item of findings.sem_recomendacao)
    report(`sem_recomendacao ${item.api}`, item.motivo, everything, problems)
  for (const text of findings.limites) report('limites', text, everything, problems)
}
