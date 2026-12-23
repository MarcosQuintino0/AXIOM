import type { Comparacao } from '../../../contracts/performance.js'
import { ms } from './format.js'
import type { ReportFinding, ReportModel } from './model.js'
import { measurePair } from './numbers.js'
import { type Block, code, note, paragraph, type Picture, title } from './ticket-blocks.js'
import { buildProofs } from './ticket-proofs.js'
import { resultSection } from './ticket-result.js'
import { screenSummary } from './ticket-screens.js'
import { aboutSection, checkSection, riskSection, solutionSection } from './ticket-solution.js'
import { priorityNames } from './words.js'

function heading({ achado, telas }: ReportFinding): Block[] {
  const screen = telas.antes ?? telas.ambiente_antes ?? telas.depois ?? telas.ambiente_depois
  return [
    title(1, `[Performance] ${achado.titulo}`),
    paragraph(
      'API: ',
      code(achado.api),
      ` · Tela: ${screen?.tela.nome ?? 'não registrada'} · Prioridade sugerida: ${priorityNames[achado.prioridade]} · ${achado.id}`,
    ),
  ]
}

function summarySection(finding: ReportFinding, comparison: Comparacao): Block[] {
  const measure = comparison.medida_principal
  const { before } = measurePair(comparison, measure)
  const share = measure === 'p99' ? '99' : '95'
  return [
    title(2, 'Resumo'),
    paragraph(
      'Fizemos testes de performance na API ',
      code(finding.achado.api),
      `. Neste teste, feito em uma cópia do sistema, ela respondeu em até ${ms(before)} em ${share} de cada 100 chamadas (${measure}).`,
    ),
    paragraph(finding.achado.explicacao),
    ...screenSummary(finding),
  ]
}

/** One developer ticket, in the agreed order, as blocks that both renderers paint. */
export function buildTicket(
  model: ReportModel,
  finding: ReportFinding,
  comparison: Comparacao,
): Block[] {
  const proofs = buildProofs(finding, comparison)
  return [
    ...heading(finding),
    ...summarySection(finding, comparison),
    ...resultSection(finding, comparison, proofs),
    ...solutionSection(finding, comparison, proofs),
    ...riskSection(finding, proofs),
    ...checkSection(finding),
    title(2, 'Provas'),
    note('Números e arquivos que sustentam o que está acima.'),
    ...proofs.flatMap((proof) => proof.blocos),
    ...aboutSection(model, finding, comparison),
  ]
}

/** Every image the ticket shows, to be written next to the Markdown file. */
export function ticketPictures(blocks: readonly Block[]): Picture[] {
  return blocks.flatMap((block) => (block.tipo === 'imagens' ? block.itens : []))
}
