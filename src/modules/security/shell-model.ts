/** The parsed shape of the shell grammar, how it is written back, and how to walk it. */

export type Part =
  | { t: 'lit'; v: string; bare: boolean }
  | { t: 'var'; name: string; mod?: string | undefined }
  | { t: 'sub'; line: Line }
  | { t: 'arith'; expr: string; subs: Line[] }
export type Word = Part[]

export interface Assign {
  name: string
  value?: Word | undefined
  exported: boolean
}

export type Compound =
  | { kind: 'for'; name: string; items: Word[]; body: Line }
  | { kind: 'if'; branches: { cond: Line; body: Line }[]; other?: Line | undefined }

export interface Simple {
  assigns: Assign[]
  argv: Word[]
  redirs: string[]
  /** A here-string or heredoc body, serialized as <<< 'text'. */
  here?: Word | undefined
  compound?: Compound | undefined
}

export interface Line {
  items: Simple[]
  /** Operator before each item after the first: `|`, `&&`, `||`, `;` or a newline. */
  ops: string[]
}

export const KEYWORDS = new Set(
  'if then else elif fi for while until do done case esac in function select time coproc { } ! [[ ]]'.split(
    ' ',
  ),
)
const SAFE_BARE = /^[A-Za-z0-9_@%+=:,./-]+$/

function escapeDouble(text: string): string {
  return text.replace(/[\\"$`]/g, (found) => '\\' + found)
}

/** Single-quote text; an apostrophe becomes "'" so the output parses back to the same word. */
function single(text: string): string {
  if (text === '') return "''"
  return text
    .split("'")
    .map((piece) => (piece === '' ? '' : "'" + piece + "'"))
    .join('"\'"')
}

function mergeLiterals(word: Word): Word {
  const merged: Word = []
  for (const part of word) {
    const last = merged.at(-1)
    if (part.t === 'lit' && last?.t === 'lit')
      merged[merged.length - 1] = { ...last, v: last.v + part.v }
    else merged.push(part)
  }
  return merged
}

function emitPart(part: Exclude<Part, { t: 'lit' }>): string {
  if (part.t === 'var')
    return part.mod === '#' ? '${#' + part.name + '}' : '${' + part.name + (part.mod ?? '') + '}'
  if (part.t === 'arith')
    return (
      '$((' +
      part.expr.replace(/@(\d+)@/g, (_all, index: string) => {
        const line = part.subs[Number(index)]
        return line ? '$(' + emitLine(line) + ')' : ''
      }) +
      '))'
    )
  return '$(' + emitLine(part.line) + ')'
}

function emitMixed(parts: Word): string {
  const concat = parts.some((part) => part.t === 'lit' && part.v.includes('!'))
  return parts
    .map((part) => {
      if (part.t === 'lit') return concat ? single(part.v) : escapeDouble(part.v)
      const inner = emitPart(part)
      return concat ? '"' + inner + '"' : inner
    })
    .join('')
}

function emitWord(word: Word): string {
  const parts = mergeLiterals(word)
  if (parts.every((part) => part.t === 'lit')) {
    const text = parts.map((part) => (part.t === 'lit' ? part.v : '')).join('')
    return SAFE_BARE.test(text) ? text : single(text)
  }
  const mixed = emitMixed(parts)
  return parts.some((part) => part.t === 'lit' && part.v.includes('!')) ? mixed : '"' + mixed + '"'
}

function emitAssign(item: Assign): string {
  const body = item.value ? item.name + '=' + emitWord(item.value) : item.name
  return item.exported ? 'export ' + body : body
}

const PROGRAM = /^[a-z][a-z0-9_-]*$/

/** Command names are bare only when plain and not a reserved word; everything else is quoted. */
function emitProgram(word: Word): string {
  const name = word.map((part) => (part.t === 'lit' ? part.v : '')).join('')
  return PROGRAM.test(name) && !KEYWORDS.has(name) ? name : single(name)
}

/** A for list keeps word splitting only for $( ): everything else is quoted like any word. */
function emitLoopWord(word: Word): string {
  const only = word.length === 1 ? word[0] : undefined
  return only?.t === 'sub' ? '$(' + emitLine(only.line) + ')' : emitWord(word)
}

function emitCompound(compound: Compound): string {
  if (compound.kind === 'for')
    return `for ${compound.name} in ${compound.items.map(emitLoopWord).join(' ')}; do\n${emitLine(compound.body)}\ndone`
  const parts = compound.branches.map(
    (branch, index) =>
      `${index === 0 ? 'if' : 'elif'} ${emitLine(branch.cond)}; then\n${emitLine(branch.body)}\n`,
  )
  const other = compound.other ? `else\n${emitLine(compound.other)}\n` : ''
  return parts.join('') + other + 'fi'
}

function emitSimple(item: Simple): string {
  if (item.compound) return emitCompound(item.compound)
  const exported =
    item.assigns.length > 0 && item.argv.length === 0 && item.assigns.every((a) => a.exported)
  if (exported && item.assigns.length > 0)
    return 'export ' + item.assigns.map((a) => emitAssign({ ...a, exported: false })).join(' ')
  const [program, ...rest] = item.argv
  const words = program ? [emitProgram(program), ...rest.map(emitWord)] : []
  const here = item.here ? ['<<<', emitWord(item.here)] : []
  return [...item.assigns.map(emitAssign), ...words, ...item.redirs, ...here].join(' ')
}

/** The canonical text of a parsed line. */
export function emitLine(line: Line): string {
  let text = ''
  line.items.forEach((item, index) => {
    const op = line.ops[index - 1]
    text +=
      (index === 0 ? '' : op === '\n' ? '\n' : op === ';' ? '; ' : ` ${op} `) + emitSimple(item)
  })
  return text
}

function wordsOf(item: Simple): Word[] {
  return [
    ...item.argv,
    ...item.assigns.flatMap((a) => (a.value ? [a.value] : [])),
    ...(item.here ? [item.here] : []),
    ...(item.compound?.kind === 'for' ? item.compound.items : []),
  ]
}

/** The command lines nested in a for or if. */
export function compoundLines(compound: Compound): Line[] {
  if (compound.kind === 'for') return [compound.body]
  return [
    ...compound.branches.flatMap((branch) => [branch.cond, branch.body]),
    ...(compound.other ? [compound.other] : []),
  ]
}

/** Visit every simple command of a line, including those inside $( ), for and if. */
function nestedLines(item: Simple): Line[] {
  const lines: Line[] = []
  for (const part of wordsOf(item).flat()) {
    if (part.t === 'sub') lines.push(part.line)
    if (part.t === 'arith') lines.push(...part.subs)
  }
  return [...lines, ...(item.compound ? compoundLines(item.compound) : [])]
}

function eachSimple(line: Line, visit: (item: Simple) => void): void {
  for (const item of line.items) {
    visit(item)
    for (const inner of nestedLines(item)) eachSimple(inner, visit)
  }
}

/** Every variable name a command assigns or exports, including inside $( ) substitutions. */
export function assignedNames(line: Line): string[] {
  const names: string[] = []
  eachSimple(line, (item) => names.push(...item.assigns.map((a) => a.name)))
  return names
}

const SHORT_REDIRECTS = /^-[A-Za-z]*L[A-Za-z]*$/

/** node scripts and inline code always run behind qa-guard.mjs (scope, no redirects, request cap). */
function guardNode(item: Simple, names: string[]): void {
  const script = names.find((name, index) => index > 0 && !name.startsWith('-'))
  const own = /^(?:\.\/)?(?:qa-calc\.mjs|rajada-[\w-]+(?:\.\d+)?\.mjs)$/.test(script ?? '')
  if (names.includes('--import') || own) return
  item.argv.splice(
    1,
    0,
    [{ t: 'lit', v: '--import', bare: true }],
    [{ t: 'lit', v: './qa-guard.mjs', bare: true }],
  )
}

/** A plain assignment of a listed name becomes `export NAME=...`, so later scripts read it. */
export function exportAssigns(line: Line, names: ReadonlySet<string>): void {
  eachSimple(line, (item) => {
    if (item.argv.length || item.compound) return
    for (const assign of item.assigns) if (names.has(assign.name)) assign.exported = true
  })
}

/** curl -L gets --max-redirs 0 (redirects could leave the scope); node runs behind the guard. */
export function capRedirects(line: Line): void {
  eachSimple(line, (item) => {
    const names = item.argv.map((word) =>
      word.map((part) => (part.t === 'lit' ? part.v : '')).join(''),
    )
    if (names[0] === 'node') return guardNode(item, names)
    if (names[0] !== 'curl') return
    const follows = names.some((name) => name === '--location' || SHORT_REDIRECTS.test(name))
    if (follows && !names.some((name) => name.startsWith('--max-redirs')))
      item.argv.push(
        [{ t: 'lit', v: '--max-redirs', bare: true }],
        [{ t: 'lit', v: '0', bare: true }],
      )
  })
}
