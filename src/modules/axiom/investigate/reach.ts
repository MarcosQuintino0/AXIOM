/** Where a value that the delivery now computes in another way goes next, in lines that did not change. */
import { type Change, functionName, isCode } from './changes.js'
import { gitText } from './copies.js'

export interface Reach {
  file: string
  /** Names that receive the new value. */
  names: string[]
  /** Untouched lines that use them, in their order. */
  lines: string[]
}

const shown = 12
const comment = /^\s*(?:\/\/|\/?\*|#|--)/
/** Markup and a named argument have no space there: `class="row"`. */
const attribute = /\S=["'{]/
const sign = /(?<![=!<>])(?::=|=)(?![=>~])/
const indent = (line: string) => line.length - line.trimStart().length

/** Local names that one line fills. What belongs to an object may be used anywhere, so it stays out. */
export function filledBy(line: string): string[] {
  const at = comment.test(line) || attribute.test(line) ? -1 : line.search(sign)
  const left = at < 0 ? '' : line.slice(0, at).replace(/[-+*/%.|&?]+$/, '')
  // With a parenthesis it is a condition, a call or a default value, and not a plain assignment.
  if (!left || left.includes('(')) return []
  return left
    .split(',')
    .map((part) => part.replace(/:.*$/, '').trim())
    .map((part) => /(?<![\w$.>])\$?[A-Za-z_][\w$]*$/.exec(part)?.[0] ?? '')
    .filter((name) => name && !['_', 'err'].includes(name))
}

/** Where the function around one line ends, by the indentation that every language here uses. */
function endOfFunction(lines: readonly string[], at: number) {
  const inside = indent(lines[at]!)
  const top = lines.findLastIndex(
    (line, index) =>
      index < at && line.trim() && indent(line) < inside && functionName(line) && /\(/.test(line),
  )
  if (top < 0) return lines.length
  const end = lines.findIndex(
    (line, index) => index > at && /^\s*[^\s{)]/.test(line) && indent(line) <= indent(lines[top]!),
  )
  return end < 0 ? lines.length : end
}

const uses = (line: string, name: string) =>
  new RegExp(String.raw`(?<![\w$])${name.replaceAll('$', String.raw`\$`)}(?![\w$])`).test(line)

/** Untouched lines of one stretch that use one of these names, with their position. */
const linesUsing = (names: readonly string[], lines: readonly string[], stretch: Stretch) =>
  lines.flatMap((line, at) =>
    at > stretch.after &&
    at < stretch.end &&
    !stretch.touched.has(at) &&
    !comment.test(line) &&
    names.some((name) => uses(line, name))
      ? [{ line, at }]
      : [],
  )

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
  const lines = text.split(/\r?\n/)
  const touched = new Set(changed.map((number) => number - 1))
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
