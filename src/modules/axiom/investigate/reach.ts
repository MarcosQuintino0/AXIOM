/** Where a value that the delivery now computes in another way goes next, in lines that did not change. */
import { type Change, functionName } from './changes.js'
import { gitText } from './copies.js'
import { isCode } from './file-kinds.js'

export interface Reach {
  file: string
  /** Names that receive the new value. */
  names: string[]
  /** Untouched lines that use them, in their order. */
  lines: string[]
}

const shown = 12
/** With more than this, the file was written again or copied, and every line is new. */
const mostChanged = 1000
/** A longer line was written by a program. */
const longest = 1000
const comment = /^\s*(?:\/\/|\/?\*|#|--)/
/** Markup and a named argument have no space there: `class="row"`. */
const attribute = /\S=["'{]/
const sign = /(?<![=!<>])(?::=|=)(?![=>~])/
const indent = (line: string) => line.length - line.trimStart().length

/** Local names that one line fills. What belongs to an object may be used anywhere, so it stays out. */
export function filledBy(line: string): string[] {
  const at = comment.test(line) || attribute.test(line) ? -1 : line.search(sign)
  const left =
    at < 0
      ? ''
      : line
          .slice(0, at)
          .replace(/[-+*/%.|&?]+$/, '')
          .replaceAll(/<(?:[^<>]|<[^<>]*>)*>/g, '')
          .replace(/^(\s*var\s+\w+)\s+[\w.*[\]]+\s*$/, '$1')
  // With a parenthesis it is a condition, a call or a default value, and not a plain assignment.
  if (!left || left.includes('(')) return []
  return left
    .split(',')
    .map((part) => part.replace(/:.*$/, '').trim())
    .map((part) => /(?<![\w$.>])\$?[A-Za-z_][\w$]*$/.exec(part)?.[0] ?? '')
    .filter((name) => name && !['_', 'err'].includes(name))
}

/** The lines that open or close a block, without the ones that only continue it. */
const opens = (line: string) => /^\s*[^\s{)]/.test(line)
/** It goes around a line and it is not a function, although it looks like a call. */
const condition =
  /^\s*(?:\}\s*)?(?:if|else|elif|elseif|for|foreach|while|switch|match|with|try|unless)\b/

/** Indentation of the function around one line, which is what every language here uses. */
function indentOfFunction(lines: readonly string[], at: number) {
  let inside = indent(lines[at]!)
  for (let index = at - 1; index >= 0 && inside > 0; index--) {
    const line = lines[index]!
    if (!opens(line) || indent(line) >= inside) continue
    if (!condition.test(line) && functionName(line) && line.includes('(')) return indent(line)
    inside = indent(line)
  }
  return -1
}

/** Where the function around one line ends. Outside of any function, it is the end of the file. */
function endOfFunction(lines: readonly string[], at: number) {
  const around = indentOfFunction(lines, at)
  let end = at + 1
  while (end < lines.length && !(opens(lines[end]!) && indent(lines[end]!) <= around)) end++
  return end
}

/** A property with the same name is another thing. A list that is spread and a text that PHP joins are not. */
const uses = (line: string, name: string) => {
  const apart = name.startsWith('$') ? '' : String.raw`|(?<!\.\.)\.`
  const whole = name.replaceAll('$', String.raw`\$`)
  return new RegExp(String.raw`(?<![\w$]${apart})${whole}(?![\w$])`).test(line)
}

/** Untouched lines of one stretch that use one of these names, with their position. */
const linesUsing = (names: readonly string[], lines: readonly string[], stretch: Stretch) =>
  lines.slice(stretch.after + 1, stretch.end).flatMap((line, index) => {
    const at = stretch.after + 1 + index
    const open = !stretch.touched.has(at) && !comment.test(line)
    return open && names.some((name) => uses(line, name)) ? [{ line, at }] : []
  })

interface Stretch {
  after: number
  end: number
  touched: ReadonlySet<number>
}

/**
 * Follow each changed line to the ones after it in the same function, and one step further.
 * A change is usually tested in the line that changed, and it breaks in one that did not.
 */
export function reachOf(text: string, changed: readonly number[]): Omit<Reach, 'file'> {
  const lines = text.split(/\r?\n/).map((line) => (line.length > longest ? '' : line))
  const touched = new Set(changed.length > mostChanged ? [] : changed.map((number) => number - 1))
  const names = new Set<string>()
  const found = new Map<number, string>()
  for (const after of touched) {
    const own = filledBy(lines[after] ?? '')
    if (!own.length) continue
    const stretch = { after, end: endOfFunction(lines, after), touched }
    const near = linesUsing(own, lines, stretch)
    for (const name of own) if (near.some(({ line }) => uses(line, name))) names.add(name)
    const next = near.flatMap(({ line }) => filledBy(line))
    for (const { at, line } of [...near, ...linesUsing(next, lines, stretch)])
      found.set(at, line.trim().slice(0, 160))
  }
  const sorted = [...found].toSorted(([one], [two]) => one - two)
  return { names: [...names], lines: sorted.map(([, line]) => line) }
}

/** The reach of every changed file of one delivery. */
export async function reachesOf(copy: string, commit: string, changes: readonly Change[]) {
  const reaches: Reach[] = []
  for (const { file, lines, test, generated } of changes) {
    if (test || generated || !lines.length || !isCode(file)) continue
    const text = await gitText(copy, 'show', `${commit}:${file}`).catch(() => '')
    const reach = reachOf(text, lines)
    if (reach.lines.length) reaches.push({ file, ...reach })
  }
  return reaches
}

/** The same list for the investigator. */
export const reachText = (reaches: readonly Reach[]) =>
  reaches
    .map(({ file, names, lines }) => {
      const more = lines.length > shown ? [`    e mais ${lines.length - shown} linhas`] : []
      return [
        `- ${file}: ${names.join(', ')}`,
        ...lines.slice(0, shown).map((line) => `    ${line}`),
        ...more,
      ].join('\n')
    })
    .join('\n')
