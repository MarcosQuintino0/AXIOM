import type { Achado, AchadosFile, Comparacao, Rodada } from '../../../contracts/performance.js'
import { gainPercent, median, queryCounts } from './numbers.js'
import type { OtherComparison } from './others.js'
import type { Screens } from './screens.js'
import type { Problems } from './shape.js'

interface Measured {
  ms: number[]
  percent: number[]
  /** Percentages that may be presented as an improvement. */
  gain: number[]
  /** "N times faster" or "N times fewer". */
  times: number[]
}

const empty = (): Measured => ({ ms: [], percent: [], gain: [], times: [] })

const numberPattern = String.raw`(?<![\p{L}\d_.,])(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?)`
const units = String.raw`(ms|milissegundos?|segundos?|seg|s|%|por cento)(?![\p{L}\d_])`
const withUnit = new RegExp(`${numberPattern}\\s*${units}`, 'giu')
const multiple = new RegExp(`${numberPattern}\\s*(?:x|×|vezes)(?![\\p{L}\\d_])`, 'giu')
const countNouns = 'respostas?|chamadas?|requisiç|pares|rodadas?|consultas?|itens|registros|linhas'
const percentile = new RegExp(
  `\\bp\\s?(?:50|95|99)\\b\\s*(?:de|em|:|=|~|foi de|ficou em|está em)?\\s*${numberPattern}(?![\\d.,]*\\s*(?:${units}|x(?!\\p{L})|×|vezes|${countNouns}))`,
  'giu',
)
/** Acceptance criteria state targets, which are not measurements. */
const target =
  /(?:pelo menos|no mínimo|no máximo|menos de|mais de|abaixo de|acima de|até|meta de)\s*$/iu
/** Words that turn the following number into the size of an improvement. */
const gainBefore =
  /(?<!\p{L})(?:ganh|melhor|redu[zçt]|caiu|caíram|cai|queda|econom|diminu|aceler|otimiz|rápid)\p{L}*(?:\s+(?:o|a|os|as|p50|p95|p99|tempo|latência|resposta|de|do|da|em|foi|ficou|mediano|mediana|médio|cerca|quase|aproximadamente|perto|um|uma))*\s*[:=]?\s*$/iu
const gainAfter =
  /^\s*(?:de (?:ganho|melhora|melhoria|redução|economia)|mais (?:rápid|veloz|lent)|menor|maior|a menos|menos (?:tempo|consultas))/iu
const comparative = /^\s*(?:mais (?:rápid|veloz|lent)|menor|maior|menos|melhor)/iu
/** Test durations are settings of the load, not response times. */
const durationBefore =
  /(?<!\p{L})(?:por|durante|a cada|após|depois de|(?:aquecimento|duração|timeout|espera|pausa|intervalo) de)\s*$/iu
const durationAfter = /^\s*de (?:aquecimento|duração|carga|medição|espera|teste|pausa)/iu

function rounds(comparison: Comparacao): Rodada[] {
  return comparison.pares.flatMap((pair) => [pair.original, pair.alterada])
}

function collectChange(before: number, after: number, into: Measured): void {
  into.gain.push(Math.abs(gainPercent(before, after)))
  if (before > 0 && after > 0) into.times.push(Math.max(before, after) / Math.min(before, after))
}

function collectTimes(comparison: Comparacao, into: Measured): void {
  const all = rounds(comparison)
  const { resumo } = comparison
  into.ms.push(resumo.original_ms, resumo.alterada_ms, Math.abs(resumo.ganho_ms))
  into.gain.push(Math.abs(resumo.ganho_percentual))
  collectChange(resumo.original_ms, resumo.alterada_ms, into)
  for (const key of ['mediana_ms', 'p95_ms', 'p99_ms', 'maximo_ms'] as const) {
    into.ms.push(...all.map((round) => round[key]))
    const before = median(comparison.pares.map((pair) => pair.original[key]))
    const after = median(comparison.pares.map((pair) => pair.alterada[key]))
    into.ms.push(before, after, Math.abs(before - after))
    // The main measure has a single gain: the one in the summary.
    if (key !== `${comparison.medida_principal}_ms`) collectChange(before, after, into)
  }
}

function collect(comparison: Comparacao, into: Measured): void {
  const { estabilidade, consultas } = comparison
  collectTimes(comparison, into)
  for (const round of rounds(comparison))
    into.percent.push(round.erros_percentual, round.conferencias_percentual ?? Number.NaN)
  if (estabilidade)
    into.percent.push(estabilidade.diferenca_percentual, estabilidade.limite_percentual)
  for (const query of [...(consultas?.original ?? []), ...(consultas?.alterada ?? [])])
    into.ms.push(query.tempo_medio_ms)
  const counts = queryCounts(comparison)
  if (counts) collectChange(counts.before, counts.after, into)
}

/** Network times of the screens. A gain never comes from them: a few visits prove no percentage. */
function collectScreens(screens: Screens, into: Measured): void {
  for (const screen of Object.values(screens))
    into.ms.push(screen.tela.mediana_ms, ...screen.tela.visitas.map((visit) => visit.tempo_ms))
}

/** `tolerance` keeps coarse figures such as "1 s" from matching 600 ms by rounding. */
function matches(written: string, measured: readonly number[], tolerance = Infinity): boolean {
  const grouped = /^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(written)
  const plain = (grouped ? written.replaceAll('.', '') : written).replace(',', '.')
  const decimals = plain.split('.')[1]?.length ?? 0
  const claimed = Number(plain)
  return measured.some(
    (value) =>
      value.toFixed(decimals) === claimed.toFixed(decimals) &&
      (tolerance === Infinity || Math.abs(value - claimed) <= Math.abs(value) * tolerance),
  )
}

interface Claim {
  number: string
  unit: string
  before: string
  after: string
}

function supported(claim: Claim, measured: Measured): boolean {
  const { number, unit, before, after } = claim
  if (unit === '%' || unit === 'por cento') {
    const gain = gainBefore.test(before) || gainAfter.test(after)
    return matches(number, gain ? measured.gain : [...measured.percent, ...measured.gain])
  }
  if (unit === 'ms' || unit.startsWith('milissegundo')) return matches(number, measured.ms)
  if (durationBefore.test(before) || durationAfter.test(after)) return true
  const seconds = measured.ms.map((value) => value / 1000)
  return matches(number, seconds, 0.05)
}

function claimOf(text: string, match: RegExpExecArray): Claim {
  return {
    number: match[1] ?? '',
    unit: (match[2] ?? '').toLowerCase(),
    before: text.slice(0, match.index),
    after: text.slice(match.index + match[0].length),
  }
}

function unsupported(text: string, measured: Measured, targets: boolean): string[] {
  const found: string[] = []
  const exempt = (claim: Claim) => targets && target.test(claim.before)
  for (const match of text.matchAll(withUnit)) {
    const claim = claimOf(text, match)
    if (!exempt(claim) && !supported(claim, measured)) found.push(match[0])
  }
  for (const match of text.matchAll(multiple)) {
    const claim = claimOf(text, match)
    const speed = comparative.test(claim.after) || gainBefore.test(claim.before)
    if (speed && !exempt(claim) && !matches(claim.number, measured.times, 0.05))
      found.push(match[0])
  }
  for (const match of text.matchAll(percentile))
    if (!matches(match[1] ?? '', measured.ms)) found.push(match[0])
  return found
}

function findingTexts(achado: Achado): [string, string][] {
  return [
    ['titulo', achado.titulo],
    ['nome', achado.nome ?? ''],
    ['explicacao', achado.explicacao],
    ['causa', achado.causa.texto],
    ['solucao', achado.solucao.texto],
    ['alternativa', achado.solucao.alternativa],
    ['hoje', achado.solucao.hoje ?? ''],
    ['muda', achado.solucao.muda ?? ''],
    ['motivo', achado.solucao.motivo ?? ''],
    ...(achado.solucao.passos ?? []).map((text): [string, string] => ['passos', text]),
    ['telas.uso', achado.telas?.uso ?? ''],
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

/** Texts that speak of the whole mission, checked against every measurement. */
function generalTexts(findings: AchadosFile): [string, string][] {
  const kept = findings.sem_recomendacao.flatMap((item) =>
    [item.nome ?? '', item.motivo].map((text): [string, string] => [
      `sem_recomendacao ${item.api}`,
      text,
    ]),
  )
  return [...kept, ...findings.limites.map((text): [string, string] => ['limites', text])]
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

/** Refuse numbers typed by the agent that no comparison or screen measured. */
export function checkClaims(
  findings: AchadosFile,
  comparisons: {
    cited: ReadonlyMap<string, Comparacao>
    others: readonly OtherComparison[]
  },
  screens: ReadonlyMap<string, Screens>,
  problems: Problems,
): void {
  const everything = empty()
  for (const comparison of comparisons.cited.values()) collect(comparison, everything)
  for (const { comparacao } of comparisons.others) if (comparacao) collect(comparacao, everything)
  for (const achado of findings.achados) {
    const measured = empty()
    const comparison = comparisons.cited.get(achado.comparacao ?? '')
    if (comparison) collect(comparison, measured)
    collectScreens(screens.get(achado.id) ?? {}, measured)
    for (const [field, text] of findingTexts(achado))
      report(`${achado.id}.${field}`, text, measured, problems)
    for (const text of achado.criterios_de_aceite)
      report(`${achado.id}.criterios_de_aceite`, text, measured, problems, true)
  }
  for (const [where, text] of generalTexts(findings)) report(where, text, everything, problems)
}
