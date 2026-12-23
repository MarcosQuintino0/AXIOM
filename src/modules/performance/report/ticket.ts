import type { Comparacao } from '../../../contracts/performance.js'
import { diffBlock, list, resultTable, riskTable } from './blocks.js'
import type { Capture } from './capture.js'
import { environmentFacts, queryGrowth } from './environment.js'
import { esc, ms, num, percent } from './format.js'
import type { ReportFinding, ReportModel } from './model.js'
import { measurePair } from './numbers.js'
import { document, paperStyle } from './style.js'
import { ticketEvidence } from './ticket-evidence.js'
import { noiseSentence, percentileMeaning, priorityNames } from './words.js'

const minimumForP99 = 1000

function heading(model: ReportModel, finding: ReportFinding, comparison: Comparacao): string {
  const { achado } = finding
  const description = model.versoes[comparison.original]
  const version = description ? `${comparison.original} (${description})` : comparison.original
  return `<h1>[Performance] ${esc(achado.titulo)}</h1>
<p><strong>API:</strong> <code>${esc(achado.api)}</code> · <strong>Versão:</strong> ${esc(version)} · <strong>Prioridade sugerida:</strong> ${priorityNames[achado.prioridade]} · ${esc(achado.id)}</p>`
}

function measureNote(comparison: Comparacao): string {
  if (comparison.medida_principal === 'p99') return ''
  const fewest = Math.min(
    ...comparison.pares.flatMap((pair) => [pair.original.respostas, pair.alterada.respostas]),
  )
  const reason =
    fewest < minimumForP99
      ? `, porque houve rodada com ${num(fewest)} respostas, menos de ${num(minimumForP99)}`
      : ''
  return `<p>A medida principal deste teste é o p95, e não o p99${reason}.</p>`
}

function summary(finding: ReportFinding, comparison: Comparacao, cause: string): string {
  const { achado } = finding
  const measure = comparison.medida_principal
  const { before } = measurePair(comparison, measure)
  return `<h2>Resumo</h2>
<p>A API <code>${esc(achado.api)}</code> está em <strong>${measure} de ${ms(before)}</strong> neste teste: ${percentileMeaning(measure, before)}.</p>
<p>${esc(achado.explicacao)}</p>
<p>${esc(achado.causa.texto)} ${cause}</p>`
}

function result(comparison: Comparacao): string {
  const measure = comparison.medida_principal
  return `<div class="junto"><h2>Resultado</h2>
<p>Após análise e testes, o ${measure} melhorou <strong>${percent(comparison.resumo.ganho_percentual)}</strong> (${ms(comparison.resumo.ganho_ms)} a menos por chamada) neste cenário. [E1] [E2]</p>
<p>${esc(noiseSentence(comparison))}</p>
${resultTable(comparison)}</div>
${measureNote(comparison)}`
}

function conditions(model: ReportModel, finding: ReportFinding, comparison: Comparacao): string {
  const stability = comparison.estabilidade
  const facts = [
    `Teste: ${comparison.teste}`,
    `${num(comparison.pares.length)} pares de rodadas, alternando a ordem`,
    stability
      ? `Original contra ele mesmo: diferença de ${percent(stability.diferenca_percentual)} (limite ${percent(stability.limite_percentual)})`
      : 'Estabilidade do original contra ele mesmo: não medida',
    ...[comparison.original, comparison.alterada].map(
      (name) => `Versão ${name}: ${model.versoes[name] ?? 'sem descrição'}`,
    ),
    ...environmentFacts(comparison.ambiente),
  ]
  return `<h2>Condições do teste</h2><p>${esc(finding.achado.condicoes)}</p>${list(facts)}${queryGrowth(comparison.ambiente)}`
}

function closing(finding: ReportFinding): string {
  const { achado } = finding
  const unchecked = achado.nao_verificado.length
    ? list(achado.nao_verificado)
    : '<p>A análise não declarou pontos sem verificação.</p>'
  const criteria = achado.criterios_de_aceite
    .map((text) => `<li><span class="caixa"></span>${esc(text)}</li>`)
    .join('')
  return `<h2>O que não foi verificado</h2>${unchecked}
<h2>Como reproduzir</h2>${list(achado.reproduzir, true)}
<h2>Critérios de aceite</h2><ul class="aceite">${criteria}</ul>
<div class="junto"><h2>Como desfazer</h2><p>${esc(achado.desfazer)}</p></div>`
}

const style = `${paperStyle}
.aceite{list-style:none;padding:0}
.caixa{display:inline-block;width:.8em;height:.8em;border:1px solid var(--texto);border-radius:2px;margin-right:.6em;vertical-align:-.05em}`

/** One developer ticket, in the agreed order, self-contained. */
export function renderTicket(
  model: ReportModel,
  finding: ReportFinding,
  comparison: Comparacao,
  captures: ReadonlyMap<string, Capture>,
): string {
  const { achado } = finding
  const evidence = ticketEvidence(model, finding, comparison, captures)
  const cause = achado.causa.evidencias.map(evidence.reference).join(' ')
  const body = `<main>
${heading(model, finding, comparison)}
${summary(finding, comparison, cause)}
${result(comparison)}
<h2>Evidências</h2>
${evidence.main}
<h2>Sugestão de solução</h2>
<p>${esc(achado.solucao.texto)}</p>
${diffBlock(finding.diff, comparison.mudanca?.arquivo ?? '')}
<p><strong>Alternativa avaliada:</strong> ${esc(achado.solucao.alternativa)}</p>
<h2>Riscos de impacto levantados · pendente da avaliação do dev</h2>
${riskTable(achado.riscos, evidence.reference)}
${closing(finding)}
${conditions(model, finding, comparison)}
<h2>Detalhes das evidências</h2>
${evidence.details}
</main>`
  return document(`${esc(achado.id)} · ${esc(achado.titulo)}`, style, body)
}
