import { ms, notMeasured, upTo } from './format.js'
import { jointSection } from './joint-words.js'
import type { ReportFinding, ReportModel } from './model.js'
import {
  measureName,
  measurePair,
  queriesVary,
  queryCounts,
  toldMeasure,
  toldPair,
} from './numbers.js'
import { othersSummary } from './others.js'
import { screenOnlySummary, screenSection } from './screen-summary.js'
import { conclusion, nextActions, resultSentence, statusNames, wholeVerdict } from './words.js'

/** Keep text from breaking Markdown tables or injecting markup. */
function plain(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replace(/[\\|[\]`*]/g, '\\$&')
}

function row(finding: ReportFinding): string {
  const { achado, comparacao, situacao } = finding
  const measure = comparacao?.medida_principal ?? 'p99'
  const pair = comparacao && measurePair(comparacao, measure)
  const queries = queryCounts(comparacao)
  const total = upTo(!!comparacao && queriesVary(comparacao))
  const times = pair
    ? `${measureName(measure)} ${ms(pair.before)} para ${ms(pair.after)}`
    : notMeasured
  const calls = queries ? `${total(queries.before)} para ${total(queries.after)}` : notMeasured
  return `| ${plain(achado.api)} | ${statusNames[situacao]} | ${times} | ${calls} | ${nextActions[situacao]} |`
}

function screenSentence(finding: ReportFinding): string {
  const before = finding.telas.antes?.tela
  if (!before) return ''
  const after = finding.telas.depois?.tela
  const change = after ? ` para ${ms(after.mediana_ms)}` : ''
  return ` Na tela ${plain(before.nome)}: ${ms(before.mediana_ms)}${change}.`
}

function item(finding: ReportFinding): string {
  const { achado, chamado } = finding
  const ticket = chamado ? ` Chamado: [${achado.id}](chamados/${achado.id}.md).` : ''
  return `- **${achado.id}** · ${plain(achado.titulo)}. ${resultSentence(finding)}${screenSentence(finding)}${ticket}`
}

/** The changes measured together, when that comparison was cited. */
function wholeSystem({ conjunto }: ReportModel): string[] {
  if (!conjunto) return []
  const { before, after } = toldPair(conjunto)
  const verdict = wholeVerdict(conjunto).replace(/^[SG]/, (letter) => letter.toLowerCase())
  return [
    '',
    `**Sistema inteiro, com as mudanças juntas, no teste de ${plain(conjunto.api)}:** ${measureName(toldMeasure(conjunto))} ${ms(before)} para ${ms(after)}, ${verdict}.`,
  ]
}

/** One page of Markdown that starts with the conclusion. */
export function renderSummary(model: ReportModel): string {
  const { telas } = model
  if (telas && !model.achados.length && !model.sem_recomendacao.length)
    return screenOnlySummary(model, telas)
  const skipped = model.sem_recomendacao.map(
    (entry) => `- ${plain(entry.api)}: ${plain(entry.motivo)}`,
  )
  return [
    `# Performance de ${plain(model.produto)}`,
    '',
    `**Conclusão:** ${conclusion(model)}`,
    ...wholeSystem(model),
    '',
    '| API | Situação | Antes e depois | Consultas por requisição | Próximo passo |',
    '|---|---|---|---|---|',
    ...model.achados.map(row),
    '',
    'p99: 99 de cada 100 chamadas terminaram em até este tempo. p95: o mesmo para 95 de cada 100. Tempo típico: metade das chamadas terminou em até este tempo.',
    '',
    '## Achados',
    '',
    ...model.achados.map(item),
    ...(skipped.length ? ['', '## Sem recomendação', '', ...skipped] : []),
    ...othersSummary(model.outras, plain),
    ...(telas ? ['', ...screenSection(telas)] : []),
    ...jointSection(model.conjuntos),
    '',
    '## Limites',
    '',
    ...(model.limites.length
      ? model.limites.map((text) => `- ${plain(text)}`)
      : ['- Nenhum limite foi informado na análise.']),
    '- Os ganhos valem para este ambiente local; não são promessa para produção.',
    '',
  ].join('\n')
}
