import type { Comparacao, Evidencia, Risco } from '../../../contracts/performance.js'
import { num } from './format.js'
import type { ReportFinding } from './model.js'
import { type Block, bold, bullets, code, paragraph, type Rich, title } from './ticket-blocks.js'
import { isOpen } from './words.js'

const ended = (text: string) => (/[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`)

/** "32 testes do projeto, 0 falhas", from the last line of a Maven run. */
function testRun(total: string): string {
  const [run = 0, failures = 0, errors = 0, skipped = 0] = [...total.matchAll(/\d+/g)].map(Number)
  const left = skipped ? `, ${num(skipped)} não executados` : ''
  return `${num(run)} testes do projeto, ${num(failures + errors)} falhas${left}`
}

/** What the risks of a ticket need from a finding of the screen or of the API. */
export interface RiskSource {
  achado: { riscos: Risco[]; evidencias: Evidencia[] }
  anexos: ReportFinding['anexos']
}

/** Where a proof is, short enough to sit inside the sentence it supports. */
function proof(finding: RiskSource, evidence: Evidencia): Rich {
  if (evidence.tipo === 'codigo') return [code(`${evidence.arquivo}:${evidence.linha}`)]
  if (evidence.tipo === 'busca')
    return ['busca por ', code(evidence.texto), `: ${num(evidence.ocorrencias.length)} no código`]
  const file = finding.anexos.get(evidence.id)
  if (file?.tipo === 'texto' && file.totalDeTestes) return [testRun(file.totalDeTestes)]
  return [evidence.mostra.trim().replace(/\.$/, '')]
}

function proofs(finding: RiskSource, risk: Risco): Rich {
  const cited = finding.achado.evidencias.filter((item) => risk.evidencias.includes(item.id))
  const parts = cited.flatMap((item, index) => [...(index ? ['; '] : []), ...proof(finding, item)])
  return parts.length ? [' (', ...parts, ')'] : []
}

function riskItem(finding: RiskSource, risk: Risco): Rich {
  const head = risk.conclusao ? `${risk.alvo}: ${ended(risk.conclusao)}` : `${risk.alvo}:`
  const why = [risk.descricao, risk.motivo ?? ''].filter(Boolean).map(ended).join(' ')
  const question = risk.pergunta ? [' ', bold(risk.pergunta)] : []
  return [bold(head), ` ${why}`, ...proofs(finding, risk), ...question]
}

/** The comparison of the answers is measured, so the agent does not need to write it. */
function answers({ equivalencia: same, ambiente }: Comparacao): Rich[] {
  if (!same || same.iguais !== same.comparadas) return []
  const total = `${num(same.iguais)} de ${num(same.comparadas)}`
  const text = ` ${total} respostas iguais nas chamadas comparadas.`
  const { campos_ignorados: ignored = 'nenhum' } = ambiente
  if (ignored === 'nenhum') return [[bold('Resposta da API: não mudou.'), text]]
  return [
    [
      bold('Resposta da API: não mudou nos campos comparados.'),
      `${text} Ficaram fora da comparação: `,
      code(ignored),
      '.',
    ],
  ]
}

/** What needs a decision comes first; what the analysis already answered comes with its proof. */
export function riskBlocks(
  finding: RiskSource,
  measured: Rich[] = [],
  asked: Rich[] = [],
): Block[] {
  const { riscos } = finding.achado
  const open = riscos.filter((risk) => isOpen(risk.situacao))
  const closed = riscos.filter((risk) => !isOpen(risk.situacao))
  const items = (risks: Risco[]) => risks.map((risk) => riskItem(finding, risk))
  const analysed = [...measured, ...items(closed)]
  return [
    title(2, 'Riscos'),
    title(3, 'Dev precisa avaliar'),
    asked.length + open.length
      ? bullets([...asked, ...items(open)])
      : paragraph('Nenhum ponto em aberto nesta análise. A decisão final é do dev.'),
    ...(analysed.length ? [title(3, 'O que já analisamos'), bullets(analysed)] : []),
  ]
}

/** Risks of an API ticket, with the measured comparison of the answers. */
export function riskSection(finding: ReportFinding, comparison: Comparacao): Block[] {
  return riskBlocks(finding, answers(comparison))
}
