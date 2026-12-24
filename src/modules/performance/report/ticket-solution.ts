import type { Comparacao } from '../../../contracts/performance.js'
import { num } from './format.js'
import type { ReportFinding } from './model.js'
import { type Block, bold, bullets, code, paragraph, title } from './ticket-blocks.js'

/** Longer diffs are cut; the complete file stays in the evidence folder. */
const diffLimit = 80

function diffBlocks(diff: string | null, file: string): Block[] {
  if (!diff)
    return [paragraph('A comparação não gravou o diff da mudança. Repita a medição para gerá-lo.')]
  const all = diff
    .replace(/\r?\n$/, '')
    .split(/\r?\n/)
    .filter((line) => !/^(?:diff --git|index [0-9a-f])/.test(line))
  const left = all.length - diffLimit
  const shown: Block = { tipo: 'diff', texto: all.slice(0, diffLimit).join('\n') }
  if (left <= 0) return [shown]
  const rest = `${num(left)} ${left === 1 ? 'linha ficou' : 'linhas ficaram'} de fora.`
  return [shown, paragraph(`${rest} O diff completo está em `, code(file), '.')]
}

/** Files and lines of the cause, right after the sentence that explains it. */
function places({ achado }: ReportFinding): string[] {
  return achado.causa.evidencias.flatMap((id) => {
    const evidence = achado.evidencias.find((item) => item.id === id)
    return evidence?.tipo === 'codigo' ? [`${evidence.arquivo}:${evidence.linha}`] : []
  })
}

/** How it works today, what changes, the tested diff and how to undo it. */
export function solutionSection(finding: ReportFinding, comparison: Comparacao): Block[] {
  const { achado } = finding
  const { solucao } = achado
  const where = places(finding).flatMap((place, index) => [index ? ', ' : ' (', code(place)])
  const why = solucao.motivo ? ` ${solucao.motivo}` : ''
  const steps = solucao.passos?.length
    ? [paragraph(bold('Cuidados ao aplicar:')), bullets(solucao.passos.map((step) => [step]))]
    : []
  return [
    title(2, 'Sugestão de solução'),
    paragraph(
      bold('Hoje:'),
      ` ${solucao.hoje ?? achado.causa.texto}`,
      ...where,
      where.length ? ')' : '',
    ),
    paragraph(bold('O que muda:'), ` ${solucao.muda ?? solucao.texto}${why}`),
    ...diffBlocks(finding.diff, comparison.mudanca?.arquivo ?? ''),
    ...steps,
    paragraph(bold('Para desfazer:'), ` ${achado.desfazer}`),
  ]
}
