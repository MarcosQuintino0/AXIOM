import type { ComparacaoDeTela } from '../../../contracts/screen-compare.js'
import { num } from './format.js'
import { fewerCalls, moreCalls } from './screen-calls.js'
import type { ScreenFinding } from './screen-model.js'
import { relatedBlocks, type Relation } from './screen-related.js'
import {
  behaviourText,
  mainResult,
  relevantRows,
  screenPath,
  screenTitle,
  visitNames,
} from './screen-words.js'
import { publicationOrder } from './server-change.js'
import { type Block, bold, code, grid, paragraph, type Rich, title } from './ticket-blocks.js'
import { riskBlocks } from './ticket-risks.js'
import { solutionBlocks } from './ticket-solution.js'
import { priorityNames } from './words.js'

function picture(finding: ScreenFinding, moment: 'antes' | 'depois'): Block[] {
  const data = finding.imagens?.[moment]
  if (!data) return []
  const label = `Tela ${finding.achado.tela}, ${moment}, na cópia de teste`
  const extension = data.startsWith('data:image/png') ? 'png' : 'jpg'
  const arquivo = `imagens/${finding.achado.id}-${moment}.${extension}`
  return [{ tipo: 'imagens', itens: [{ arquivo, dados: data, alt: label, legenda: `${label}.` }] }]
}

function heading(finding: ScreenFinding): Block[] {
  const { achado, evidence } = finding
  return [
    title(1, `[Performance] ${screenTitle(achado.acao, evidence.comparison)}`),
    paragraph(
      `Tela: ${achado.tela} (`,
      code(screenPath(evidence.comparison)),
      `) · Prioridade sugerida: ${priorityNames[achado.prioridade]} · ${achado.id}`,
    ),
  ]
}

function summary(finding: ScreenFinding): Block[] {
  return [
    title(2, 'Resumo'),
    paragraph(finding.achado.explicacao),
    paragraph('Testamos a tela em uma cópia do sistema, no navegador.'),
    ...picture(finding, 'antes'),
  ]
}

/** The API load test made with the new calls, when the screen asks more of the server. */
export const loadTestText = ({ testes }: ScreenFinding): string[] =>
  testes.map(
    (test) =>
      `A API foi testada de novo com a nova quantidade de chamadas: ${test.api}, com ${num(test.chamadas_por_segundo)} chamadas por segundo.`,
  )

function table(comparison: ComparacaoDeTela): Block {
  const rows: Rich[][] = relevantRows(comparison).map((row) => [
    [`${row.nome}, ${visitNames[row.visita]}`],
    [row.before],
    [row.after],
    [row.difference],
  ])
  return grid(['Medida', 'Antes', 'Depois', 'Diferença'], rows, [1, 2, 3])
}

function repeated({ pares, resumo }: ComparacaoDeTela): string {
  const favorable = resumo.pares_favoraveis
  const agreed = favorable === pares.length ? 'em todas' : `em ${num(favorable)} delas`
  return `Repetimos o antes e depois ${num(pares.length)} vezes, e ${agreed} a versão nova foi melhor. O ganho vale para este teste local; em produção ele pode ser diferente.`
}

function result(finding: ScreenFinding): Block[] {
  const { comparison } = finding.evidence
  const main = mainResult(comparison)
  const visit =
    comparison.visita_principal === 'primeira' ? 'Na primeira visita' : 'Ao voltar à tela'
  return [
    title(2, 'Resultado'),
    paragraph(
      `Com a ajuda de agentes de IA, estudamos o código e testamos uma mudança na cópia. ${visit}, ${main.subject.replace(/^O/, 'o')} `,
      bold(main.gain),
      `, de ${main.before} para ${main.after}.`,
    ),
    table(comparison),
    paragraph(repeated(comparison)),
    paragraph(bold('A tela continua funcionando:'), ` ${behaviourText(comparison)}`),
    ...[fewerCalls(finding.evidence.calls) ?? []].flat().map((text) => paragraph(text)),
    ...loadTestText(finding).map((text) => paragraph(text)),
    ...picture(finding, 'depois'),
  ]
}

function serverSide({ servidor }: ScreenFinding) {
  if (!servidor) return {}
  const { muda, diff, arquivo } = servidor
  return { servidor: { muda, diff, file: arquivo, ordem: publicationOrder(servidor) } }
}

/** Said when the screen asks more of the server and there is no load test to answer it. */
export const untestedLoad = ({ semCarga }: ScreenFinding): string[] =>
  semCarga.length
    ? [
        `Esta missão não tem teste de carga: ninguém mediu como o servidor aguenta a mais em ${semCarga.join(', ')}.`,
      ]
    : []

/** One developer ticket of a screen correction, with every number taken from the evidence. */
export function buildScreenTicket(
  finding: ScreenFinding,
  relations: readonly Relation[] = [],
): Block[] {
  const { achado, evidence } = finding
  return [
    ...heading(finding),
    ...summary(finding),
    ...result(finding),
    ...solutionBlocks({
      achado,
      solucao: achado.solucao,
      diff: evidence.diff,
      file: evidence.comparison.mudanca.arquivo,
      ...serverSide(finding),
    }),
    ...riskBlocks(
      finding,
      [],
      [...moreCalls(evidence.calls), ...untestedLoad(finding)].map((text) => [
        bold('Chamadas ao servidor:'),
        ` ${text}`,
      ]),
    ),
    ...relatedBlocks(relations),
  ]
}
