import { hasLiteralSecret } from './mask.js'
import { protectedWriteProblems, variableNameProblems } from './poc-names.js'
import { placeholderReasons, unsafeReasons } from './poc-rules.js'
import {
  add,
  expand,
  loopLimit,
  programProblems,
  type ScanState,
  stripKnown,
  UNKNOWN,
  warn,
} from './poc-scan.js'
import { canonicalCommand } from './shell-grammar.js'
import { type Compound, compoundLines, type Line, type Simple, type Word } from './shell-model.js'

const MAX_DEPTH = 3
const MAX_NEST = 2
const BUILTINS = new Set(
  'HOME PATH PWD USER OLDPWD IFS RANDOM HOSTNAME SHELL BASE FONTES'.split(' '),
)
const NAMES_IN_ARITH = /\$?([A-Za-z_]\w*)/g

function checkName(name: string, state: ScanState): void {
  if (!BUILTINS.has(name) && !state.defined.has(name) && !/^FONTES_\d+$/.test(name))
    warn(
      state,
      `a variável $${name} não está definida; defina-a em preparacao.variaveis ou em um passo anterior do achado`,
    )
}

/** The text of a word for the checkers: variables stay as $NAME, substitutions are scanned. */
function wordText(word: Word, state: ScanState, depth: number, texts: string[]): string {
  return word
    .map((part) => {
      if (part.t === 'lit') return part.v
      if (part.t === 'sub') {
        scanLine(part.line, state, depth + 1, texts)
        return '$(x)'
      }
      if (part.t === 'arith') {
        for (const name of part.expr.matchAll(NAMES_IN_ARITH)) checkName(name[1] ?? '', state)
        for (const line of part.subs) scanLine(line, state, depth + 1, texts)
        return '$((x))'
      }
      if (!part.mod?.startsWith(':-')) checkName(part.name, state)
      return part.mod ? '${' + part.name + part.mod + '}' : '$' + part.name
    })
    .join('')
}

function recordAssignment(item: Simple, state: ScanState, depth: number, texts: string[]): void {
  for (const assign of item.assigns) {
    for (const problem of variableNameProblems(assign.name)) add(state, problem)
    const text = assign.value ? wordText(assign.value, state, depth, texts) : ''
    const computed = assign.value?.some((part) => part.t !== 'lit') ?? false
    state.defined.add(assign.name)
    state.env.set(assign.name, computed || !text ? UNKNOWN : expand(text, state.env))
  }
}

function redirectProblems(item: Simple, state: ScanState): void {
  for (const redirect of item.redirs) {
    const [operator = '', target = ''] = redirect.split(' ')
    if (!operator.includes('>') || target === '' || target === '/dev/null') continue
    if (state.inSources) add(state, 'não grave dentro das fontes (depois de cd para elas)')
    for (const problem of protectedWriteProblems(target, state.files)) add(state, problem)
  }
}

function seqCount(numbers: readonly number[]): number | undefined {
  if (numbers.length < 1 || numbers.length > 3 || numbers.some((value) => !Number.isFinite(value)))
    return undefined
  const [first = 1, second = 1, third = 1] = numbers
  const [from, step, to] =
    numbers.length === 1
      ? [1, 1, first]
      : numbers.length === 2
        ? [first, 1, second]
        : [first, second, third]
  return step > 0 ? Math.max(0, Math.floor((to - from) / step) + 1) : undefined
}

/** How many times a for runs: the literal words, or the size of $(seq ...); undefined otherwise. */
function loopCount(items: readonly Word[], state: ScanState, texts: string[]): number | undefined {
  const only = items.length === 1 && items[0]?.length === 1 ? items[0][0] : undefined
  const inner = only?.t === 'sub' && only.line.items.length === 1 ? only.line.items[0] : undefined
  const first = inner?.argv[0]
  if (inner && first && wordText(first, state, 0, texts) === 'seq')
    return seqCount(inner.argv.slice(1).map((word) => Number(wordText(word, state, 0, texts))))
  return items.every((word) => word.every((part) => part.t !== 'sub')) ? items.length : undefined
}

const BRACES = /\{[^{}]*(?:\.\.|,)[^{}]*\}/

/** A list word the shell would expand differently from what the canonical text keeps. */
function listProblem(word: Word): string | undefined {
  const bare = word.length === 1 && word[0]?.t === 'var'
  const braces = word.some((part) => part.t === 'lit' && BRACES.test(part.v))
  return bare || braces
    ? 'a lista do for não expande {a..b} nem $VAR; use $(seq 1 N) ou palavras literais'
    : undefined
}

function scanFor(
  compound: Extract<Compound, { kind: 'for' }>,
  state: ScanState,
  depth: number,
  texts: string[],
): number {
  const hint = compound.items.map(listProblem).find(Boolean)
  if (hint) add(state, hint)
  for (const problem of variableNameProblems(compound.name, false)) add(state, problem)
  const count = loopCount(compound.items, state, texts)
  const limit = loopLimit(state)
  if (count === undefined)
    add(state, 'o for precisa de uma lista finita: palavras literais ou $(seq 1 N)')
  else if (count > limit)
    add(state, `o for repete ${count} vezes; o limite da missão é ${limit} (rajada_max)`)
  texts.push(compound.items.map((word) => wordText(word, state, depth, texts)).join(' '))
  state.defined.add(compound.name)
  state.env.set(compound.name, UNKNOWN)
  return count ?? 1
}

function scanCompound(compound: Compound, state: ScanState, depth: number, texts: string[]): void {
  if (state.nest >= MAX_NEST) add(state, 'for e if aninhados demais; simplifique')
  state.nest++
  const factor = state.factor
  if (compound.kind === 'for') state.factor *= scanFor(compound, state, depth, texts)
  if (state.factor > loopLimit(state))
    add(
      state,
      `os for aninhados repetem ${state.factor} vezes; o limite da missão é ${loopLimit(state)}`,
    )
  for (const line of compoundLines(compound)) scanLine(line, state, depth, texts)
  state.factor = factor
  state.nest--
}

function scanSimple(item: Simple, state: ScanState, depth: number, texts: string[]): void {
  if (item.compound) return scanCompound(item.compound, state, depth, texts)
  recordAssignment(item, state, depth, texts)
  redirectProblems(item, state)
  if (item.here) texts.push(wordText(item.here, state, depth, texts))
  const [first, ...others] = item.argv
  if (!first) return
  const program = first.map((part) => (part.t === 'lit' ? part.v : '')).join('')
  const rest = others.map((word) => wordText(word, state, depth, texts))
  texts.push([program, ...rest].join(' '))
  programProblems(program, rest, state)
}

/** Check the parsed command tree: the program of every simple command and its argument words. */
function scanLine(line: Line, state: ScanState, depth = 0, texts: string[] = []): string[] {
  if (depth > MAX_DEPTH) add(state, 'substituições $( ) aninhadas demais; simplifique')
  else for (const item of line.items) scanSimple(item, state, depth, texts)
  return texts
}

/** Errors for the hard rules; placeholders and the like are only warnings. */
function textProblems(text: string, allowPersonalLogin: boolean, state: ScanState): string[] {
  for (const reason of placeholderReasons(text)) warn(state, `o comando ${reason}`)
  return [
    ...unsafeReasons(text).map((reason) => `o comando ${reason}`),
    ...(hasLiteralSecret(stripKnown(text, state), allowPersonalLogin)
      ? [
          'o comando traz uma credencial literal; guarde-a em uma variável de preparacao e use $NOME',
        ]
      : []),
  ]
}

/**
 * The one validation every command goes through before it can reach the report or provas.sh. The
 * command is parsed into the small grammar; every check runs on the parsed words, and the text
 * that is rendered and run is the re-serialization of that same tree.
 */
export function commandProblems(command: string, state: ScanState, preparation: boolean): string[] {
  const parsed = canonicalCommand(command)
  if (!parsed.line) {
    for (const reason of placeholderReasons(command)) warn(state, reason)
    return parsed.problems
  }
  const before = state.problems.length
  state.preparing = preparation
  const texts = scanLine(parsed.line, state)
  state.problems.push(...textProblems(texts.join('\n'), preparation, state))
  return state.problems.splice(before)
}
