import type { Comparacao, Impacto, Risco } from '../../../contracts/performance.js'
import { environmentFacts } from './environment.js'
import { num, percent } from './format.js'
import type { ReportFinding, ReportModel } from './model.js'
import {
  type Block,
  bullets,
  code,
  type DiffKind,
  grid,
  note,
  paragraph,
  type Rich,
  title,
} from './ticket-blocks.js'
import { type Proof, proofLinks, todayHeading } from './ticket-proofs.js'

/** Longer diffs are cut; the complete file stays in the evidence folder. */
const diffLimit = 80

const checked: Record<Impacto, string> = {
  'impacto-confirmado': 'Impacto confirmado',
  'possivel-impacto': 'Pode afetar',
  'nenhum-impacto-encontrado': 'Procuramos e não encontramos impacto',
  'nao-verificado': 'Ainda não verificado',
}

function diffKind(line: string): DiffKind {
  if (/^(?:\+\+\+|---|@@)/.test(line)) return 'meta'
  if (line.startsWith('+')) return 'mais'
  return line.startsWith('-') ? 'menos' : 'igual'
}

function diffBlocks(diff: string | null, file: string): Block[] {
  if (!diff)
    return [paragraph('A comparação não gravou o diff da mudança. Repita a medição para gerá-lo.')]
  const all = diff
    .replace(/\r?\n$/, '')
    .split(/\r?\n/)
    .filter((line) => !/^(?:diff --git|index [0-9a-f])/.test(line))
  const left = all.length - diffLimit
  const where =
    left > 0
      ? `Aqui está a parte inicial; ${num(left)} ${left === 1 ? 'linha ficou' : 'linhas ficaram'} de fora. O diff completo está em `
      : 'Diff gerado pela comparação, em '
  const linhas = all.slice(0, diffLimit).map((line) => ({ tipo: diffKind(line), texto: line }))
  return [{ tipo: 'diff', linhas }, note(where, code(file), '.')]
}

/** The code of the cause, or a link to the proof that shows it. */
function causeBlocks(finding: ReportFinding, proofs: readonly Proof[]): Block[] {
  const { achado } = finding
  return achado.causa.evidencias.flatMap((id): Block[] => {
    const evidence = achado.evidencias.find((item) => item.id === id)
    if (evidence?.tipo !== 'codigo') return [paragraph(...proofLinks(proofs, [id]))]
    return [
      paragraph(code(`${evidence.arquivo}:${evidence.linha}`)),
      { tipo: 'codigo', texto: evidence.trecho },
    ]
  })
}

/** "Why it is faster" and "what to do", when the agent wrote them. */
function explanation({ achado }: ReportFinding): Block[] {
  const { motivo, passos } = achado.solucao
  const why = motivo ? [title(3, 'Por que fica mais rápido'), paragraph(motivo)] : []
  if (!passos?.length) return why
  const steps = passos.map((step) => [step])
  return [...why, title(3, 'O que fazer'), bullets(steps, true)]
}

/** How it works today, what changes and why it gets faster. */
export function solutionSection(
  finding: ReportFinding,
  comparison: Comparacao,
  proofs: readonly Proof[],
): Block[] {
  const { achado } = finding
  const { solucao } = achado
  return [
    title(2, 'Sugestão de solução'),
    title(3, todayHeading),
    paragraph(solucao.hoje ?? achado.causa.texto),
    ...causeBlocks(finding, proofs),
    title(3, 'O que muda'),
    paragraph(solucao.muda ?? solucao.texto),
    ...explanation(finding),
    ...diffBlocks(finding.diff, comparison.mudanca?.arquivo ?? ''),
    title(3, 'Outra opção que avaliamos'),
    paragraph(solucao.alternativa),
  ]
}

function riskRow(risk: Risco, proofs: readonly Proof[]): Rich[] {
  const reason = risk.motivo ? `. ${risk.motivo}` : ''
  const links = proofLinks(proofs, risk.evidencias)
  return [
    [`${risk.alvo.replace(/\.$/, '')}. ${risk.descricao}`],
    [`${checked[risk.situacao]}${reason}`],
    links.length ? links : ['-'],
    ['Pendente'],
  ]
}

/** Risks with their proof, waiting for the developer. */
export function riskSection(finding: ReportFinding, proofs: readonly Proof[]): Block[] {
  return [
    title(2, 'Riscos levantados (pendente da avaliação do dev)'),
    grid(
      ['O que pode ser afetado', 'O que verificamos', 'Prova', 'Avaliação do dev'],
      finding.achado.riscos.map((risk) => riskRow(risk, proofs)),
    ),
  ]
}

/** How to reproduce, accept and undo the change. */
export function checkSection({ achado }: ReportFinding): Block[] {
  return [
    title(2, 'Como conferir'),
    title(3, 'Passos para reproduzir'),
    bullets(
      achado.reproduzir.map((step) => [step]),
      true,
    ),
    title(3, 'Critérios de aceite'),
    { tipo: 'caixas', itens: achado.criterios_de_aceite },
    title(3, 'Como desfazer'),
    paragraph(achado.desfazer),
  ]
}

/** Environment facts without the build hashes that only clutter the page. */
function facts(model: ReportModel, comparison: Comparacao): string[] {
  const stability = comparison.estabilidade
  const limit = stability
    ? [`Variação aceita entre rodadas: até ${percent(stability.limite_percentual)}`]
    : []
  return [
    `Teste: ${comparison.teste}`,
    ...[comparison.original, comparison.alterada].map(
      (name) => `Versão ${name}: ${model.versoes[name] ?? 'sem descrição'}`,
    ),
    ...limit,
    ...environmentFacts(comparison.ambiente).map((fact) =>
      fact.replace(/\s*\([^()]*(?:commit|sha256)[^()]*\)/g, '').replace(/\s+/g, ' '),
    ),
  ]
}

/** Limits and environment of the test. */
export function aboutSection(
  model: ReportModel,
  finding: ReportFinding,
  comparison: Comparacao,
): Block[] {
  const { achado } = finding
  const unchecked = achado.nao_verificado.length
    ? bullets(achado.nao_verificado.map((text) => [text]))
    : paragraph('A análise não declarou pontos sem verificação.')
  return [
    title(2, 'Sobre o teste'),
    paragraph('O que não foi verificado:'),
    unchecked,
    paragraph(achado.condicoes),
    ...(model.limites.length ? [bullets(model.limites.map((text) => [text]))] : []),
    paragraph('O ganho vale para este ambiente de teste. Em produção ele pode ser diferente.'),
    note(facts(model, comparison).join(' · ')),
  ]
}
