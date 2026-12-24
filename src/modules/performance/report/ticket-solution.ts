import type { Achado, Comparacao } from '../../../contracts/performance.js'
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
function places({ causa, evidencias }: Pick<Achado, 'causa' | 'evidencias'>): string[] {
  return causa.evidencias.flatMap((id) => {
    const evidence = evidencias.find((item) => item.id === id)
    return evidence?.tipo === 'codigo' ? [`${evidence.arquivo}:${evidence.linha}`] : []
  })
}

export interface Solution {
  achado: Pick<Achado, 'causa' | 'evidencias' | 'desfazer'>
  solucao: { hoje: string; muda: string; motivo?: string; passos?: string[] }
  diff: string | null
  /** Where the complete diff is. */
  file: string
  /** Server side of a correction that changes both, with its own diff. */
  servidor?: { muda: string; diff: string; file: string; ordem: string }
}

/** One diff, or the screen and the server apart with the publication order. */
function changeBlocks({ diff, file, servidor }: Omit<Solution, 'achado' | 'solucao'>): Block[] {
  if (!servidor) return diffBlocks(diff, file)
  return [
    title(3, 'Na tela'),
    ...diffBlocks(diff, file),
    title(3, 'No servidor'),
    paragraph(servidor.muda),
    ...diffBlocks(servidor.diff, servidor.file),
    paragraph(bold('Ordem de publicação:'), ` ${servidor.ordem}`),
  ]
}

/** How it works today, what changes, the tested diff and how to undo it. */
export function solutionBlocks({ achado, solucao, ...change }: Solution): Block[] {
  const where = places(achado).flatMap((place, index) => [index ? ', ' : ' (', code(place)])
  const why = solucao.motivo ? ` ${solucao.motivo}` : ''
  const steps = solucao.passos?.length
    ? [paragraph(bold('Cuidados ao aplicar:')), bullets(solucao.passos.map((step) => [step]))]
    : []
  return [
    title(2, 'Sugestão de solução'),
    paragraph(bold('Hoje:'), ` ${solucao.hoje}`, ...where, where.length ? ')' : ''),
    paragraph(bold('O que muda:'), ` ${solucao.muda}${why}`),
    ...changeBlocks(change),
    ...steps,
    paragraph(bold('Para desfazer:'), ` ${achado.desfazer}`),
  ]
}

/** Solution of an API ticket. */
export function solutionSection(finding: ReportFinding, comparison: Comparacao): Block[] {
  const { achado } = finding
  const { solucao } = achado
  return solutionBlocks({
    achado,
    solucao: {
      ...solucao,
      hoje: solucao.hoje ?? achado.causa.texto,
      muda: solucao.muda ?? solucao.texto,
    },
    diff: finding.diff,
    file: comparison.mudanca?.arquivo ?? '',
  })
}
