import type { Comparacao } from '../../../contracts/performance.js'
import { ms } from './format.js'
import type { ReportFinding } from './model.js'
import { measureName, measurePair } from './numbers.js'
import { type Block, code, paragraph, type Picture, title } from './ticket-blocks.js'
import { resultSection } from './ticket-result.js'
import { riskSection } from './ticket-risks.js'
import { screenSummary } from './ticket-screens.js'
import { solutionSection } from './ticket-solution.js'
import { priorityNames } from './words.js'

function heading({ achado, telas }: ReportFinding): Block[] {
  const screen = telas.antes ?? telas.ambiente_antes ?? telas.depois ?? telas.ambiente_depois
  return [
    title(1, `[Performance] ${achado.titulo}`),
    paragraph(
      'API: ',
      code(achado.api),
      `${screen ? ` · Tela: ${screen.tela.nome}` : ''} · Prioridade sugerida: ${priorityNames[achado.prioridade]} · ${achado.id}`,
    ),
  ]
}

function summarySection(finding: ReportFinding, comparison: Comparacao): Block[] {
  const measure = comparison.medida_principal
  const { before } = measurePair(comparison, measure)
  const share = { p99: '99 de cada 100', p95: '95 de cada 100', mediana: 'metade das' }[measure]
  return [
    title(2, 'Resumo'),
    paragraph(
      'Testamos a API ',
      code(finding.achado.api),
      ` em uma cópia do sistema. Hoje ela responde em até ${ms(before)} em ${share} chamadas (${measureName(measure)}).`,
    ),
    paragraph(finding.achado.explicacao),
    ...screenSummary(finding),
  ]
}

/** One developer ticket: only what is needed to decide and act. The rest stays in the dashboard. */
export function buildTicket(finding: ReportFinding, comparison: Comparacao): Block[] {
  return [
    ...heading(finding),
    ...summarySection(finding, comparison),
    ...resultSection(finding, comparison),
    ...solutionSection(finding, comparison),
    ...riskSection(finding, comparison),
  ]
}

/** Every image the ticket shows, to be written next to the Markdown file. */
export function ticketPictures(blocks: readonly Block[]): Picture[] {
  return blocks.flatMap((block) => (block.tipo === 'imagens' ? block.itens : []))
}
