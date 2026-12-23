import type { AchadosFile, Comparacao } from '../../../contracts/performance.js'
import { count } from './format.js'
import type { Problems } from './shape.js'

/** Files a diff changes or deletes, taken from its `---`/`+++` header pairs. */
function changedFiles(diff: string): string[] {
  const lines = diff.split('\n')
  return lines.flatMap((line, index) => {
    const before = lines[index - 1] ?? ''
    if (!before.startsWith('--- ') || !line.startsWith('+++ ')) return []
    const path = line.startsWith('+++ /dev/null') ? before.slice(4) : line.slice(4)
    return [path.trim().replace(/^[ab]\//, '')]
  })
}

export interface WholeInput {
  findings: AchadosFile
  /** Comparisons cited by the findings. */
  cited: ReadonlyMap<string, Comparacao>
  whole: Comparacao | null
  diffs: ReadonlyMap<string, string>
  problems: Problems
}

/** The files of the proven changes that the whole-system diff leaves out. */
function leftOut(diffs: WholeInput['diffs'], whole: string, proven: readonly string[]): string[] {
  const included = new Set(changedFiles(diffs.get(whole) ?? ''))
  const needed = proven.flatMap((id) => changedFiles(diffs.get(id) ?? ''))
  return [...new Set(needed)].filter((file) => !included.has(file))
}

function reason({ findings, cited, diffs }: WholeInput, whole: Comparacao): string | null {
  const holder = findings.achados.find((item) => item.comparacao === whole.id)
  if (holder)
    return `"${whole.id}" já é a comparação do achado ${holder.id}; meça todas as mudanças juntas em outra comparação`
  const other = [...cited.values()].find((item) => item.original !== whole.original)
  if (other)
    return `parte da versão "${whole.original}" e os achados partem de "${other.original}"; compare com a mesma versão original`
  const proven = [...cited.values()]
    .filter((item) => item.veredito.situacao === 'comprovado')
    .map((item) => item.id)
  if (proven.length < 2)
    return `só há ${count(proven.length, 'mudança comprovada', 'mudanças comprovadas')}; o conjunto vale a partir de duas. Tire "conjunto" de achados.json`
  const missing = [whole.id, ...proven].find((id) => !diffs.has(id))
  if (missing)
    return `a comparação "${missing}" está sem .diff gravado e não há como conferir as mudanças; rode o comparar dela de novo ou tire "conjunto"`
  const files = leftOut(diffs, whole.id, proven)
  if (!files.length) return null
  return `"${whole.id}" não altera ${files.join(', ')}, que as mudanças comprovadas alteram; meça de novo com todas elas ou tire "conjunto"`
}

/** Refuse a "whole system" comparison that is not the proven changes applied together. */
export function checkWhole(input: WholeInput): void {
  const problem = input.whole && reason(input, input.whole)
  if (problem) input.problems.add('conjunto', problem)
}
