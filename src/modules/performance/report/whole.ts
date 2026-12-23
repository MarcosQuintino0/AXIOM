import type { AchadosFile, Comparacao } from '../../../contracts/performance.js'
import { count } from './format.js'
import type { Problems } from './shape.js'

const isHeader = (lines: readonly string[], index: number) =>
  !!lines[index]?.startsWith('--- ') && !!lines[index + 1]?.startsWith('+++ ')

/** A line the diff adds or removes, with its sign; empty lines say nothing. */
const edit = (line: string) =>
  /^[+-]/.test(line) && line.slice(1).trim() ? `${line.charAt(0)}${line.slice(1).trim()}` : ''

/** Lines added to and removed from each file, by the path in its `---`/`+++` headers. */
function changedFiles(diff: string): Map<string, Set<string>> {
  const files = new Map<string, Set<string>>()
  let edits = new Set<string>()
  const lines = diff.split('\n')
  for (const [index, line] of lines.entries()) {
    if (isHeader(lines, index)) continue
    if (isHeader(lines, index - 1)) {
      const before = lines[index - 1] ?? ''
      const path = line.startsWith('+++ /dev/null') ? before.slice(4) : line.slice(4)
      edits = new Set()
      files.set(path.trim().replace(/^[ab]\//, ''), edits)
    } else if (edit(line)) edits.add(edit(line))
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
 * same file, its name alone does not show that both are there, so their added and removed lines are
 * compared. Changes merged by hand in one line cannot be told apart this way.
 */
function leftOut(diffs: WholeInput['diffs'], whole: string, proven: readonly string[]): string[] {
  const included = changedFiles(diffs.get(whole) ?? '')
  const needed = proven.flatMap((id) => [...changedFiles(diffs.get(id) ?? '')])
  const shared = (file: string) => needed.filter(([name]) => name === file).length > 1
  const missing = needed.filter(([file, edits]) => {
    const found = included.get(file)
    return !found || (shared(file) && [...edits].some((line) => !found.has(line)))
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
  return `"${whole.id}" não traz todas as mudanças comprovadas em ${files.join(', ')}; meça de novo com todas elas ou tire "conjunto". Se as mudanças foram unidas à mão na mesma linha, tire "conjunto"`
}

/** Refuse a "whole system" comparison that is not the proven changes applied together. */
export function checkWhole(input: WholeInput): void {
  const problem = input.whole && reason(input, input.whole)
  if (problem) input.problems.add('conjunto', problem)
}
