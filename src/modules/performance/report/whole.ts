import type { AchadosFile, Comparacao } from '../../../contracts/performance.js'
import { count } from './format.js'
import type { Problems } from './shape.js'

/** Lines added to each file a diff changes or deletes, by the path in its `---`/`+++` headers. */
function changedFiles(diff: string): Map<string, Set<string>> {
  const files = new Map<string, Set<string>>()
  let added = new Set<string>()
  const lines = diff.split('\n')
  for (const [index, line] of lines.entries()) {
    const before = lines[index - 1] ?? ''
    if (before.startsWith('--- ') && line.startsWith('+++ ')) {
      const path = line.startsWith('+++ /dev/null') ? before.slice(4) : line.slice(4)
      added = new Set()
      files.set(path.trim().replace(/^[ab]\//, ''), added)
    } else if (line.startsWith('+') && line.slice(1).trim()) added.add(line.slice(1).trim())
  }
  return files
}

export interface WholeInput {
  findings: AchadosFile
  /** Comparisons cited by the findings. */
  cited: ReadonlyMap<string, Comparacao>
  whole: Comparacao | null
  diffs: ReadonlyMap<string, string>
  problems: Problems
}

/**
 * The files of the proven changes that the whole-system diff leaves out. When two changes touch the
 * same file, its name alone does not show that both are there, so their added lines are compared.
 */
function leftOut(diffs: WholeInput['diffs'], whole: string, proven: readonly string[]): string[] {
  const included = changedFiles(diffs.get(whole) ?? '')
  const needed = proven.flatMap((id) => [...changedFiles(diffs.get(id) ?? '')])
  const shared = (file: string) => needed.filter(([name]) => name === file).length > 1
  const missing = needed.filter(([file, added]) => {
    const found = included.get(file)
    return !found || (shared(file) && [...added].some((line) => !found.has(line)))
  })
  return [...new Set(missing.map(([file]) => file))]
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
  return `"${whole.id}" não traz todas as mudanças comprovadas em ${files.join(', ')}; meça de novo com todas elas ou tire "conjunto"`
}

/** Refuse a "whole system" comparison that is not the proven changes applied together. */
export function checkWhole(input: WholeInput): void {
  const problem = input.whole && reason(input, input.whole)
  if (problem) input.problems.add('conjunto', problem)
}
