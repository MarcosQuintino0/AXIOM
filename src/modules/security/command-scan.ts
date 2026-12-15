import { hasLiteralSecret } from './mask.js'
import { protectedWriteProblems, variableNameProblems } from './poc-names.js'
import { placeholderReasons, unsafeReasons } from './poc-rules.js'
import { add, expand, programProblems, type ScanState, UNKNOWN } from './poc-scan.js'
import { canonicalCommand, type Line, type Simple, type Word } from './shell-grammar.js'

const MAX_DEPTH = 3
const BUILTINS = new Set('HOME PATH PWD USER OLDPWD IFS RANDOM HOSTNAME SHELL'.split(' '))

/** The text of a word for the checkers: variables stay as $NAME, substitutions are scanned. */
function wordText(word: Word, state: ScanState, depth: number): string {
  return word
    .map((part) => {
      if (part.t === 'lit') return part.v
      if (part.t === 'sub') {
        scanLine(part.line, state, depth + 1)
        return '$(x)'
      }
      if (!BUILTINS.has(part.name) && !state.defined.has(part.name))
        add(
          state,
          `a variável $${part.name} não está definida: declare-a em preparacao.variaveis com o comando que a obtém (por exemplo o login que devolve o token)`,
        )
      return '$' + part.name
    })
    .join('')
}

function recordAssignment(item: Simple, state: ScanState, depth: number): void {
  for (const assign of item.assigns) {
    for (const problem of variableNameProblems(assign.name)) add(state, problem)
    const text = assign.value ? wordText(assign.value, state, depth) : ''
    const computed = assign.value?.some((part) => part.t === 'sub') ?? false
    state.defined.add(assign.name)
    state.env.set(assign.name, computed || !text ? UNKNOWN : expand(text, state.env))
  }
}

function redirectProblems(item: Simple, state: ScanState): void {
  for (const redirect of item.redirs) {
    const [operator = '', target = ''] = redirect.split(' ')
    if (!operator.includes('>') || target === '' || target === '/dev/null') continue
    for (const problem of protectedWriteProblems(target, state.files)) add(state, problem)
  }
}

function scanSimple(item: Simple, state: ScanState, depth: number, texts: string[]): void {
  recordAssignment(item, state, depth)
  redirectProblems(item, state)
  const [first, ...others] = item.argv
  if (!first) return
  const program = first.map((part) => (part.t === 'lit' ? part.v : '')).join('')
  const rest = others.map((word) => wordText(word, state, depth))
  texts.push([program, ...rest].join(' '))
  programProblems(program, rest, state)
}

/** Check the parsed command tree: the program of every simple command and its argument words. */
function scanLine(line: Line, state: ScanState, depth = 0, texts: string[] = []): string[] {
  if (depth > MAX_DEPTH) add(state, 'substituições $( ) aninhadas demais; simplifique')
  else for (const item of line.items) scanSimple(item, state, depth, texts)
  return texts
}

function textProblems(text: string, allowPersonalLogin: boolean): string[] {
  return [
    ...unsafeReasons(text).map((reason) => `o comando ${reason}`),
    ...placeholderReasons(text).map((reason) => `o comando ${reason}`),
    ...(hasLiteralSecret(text, allowPersonalLogin)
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
  const parsed = canonicalCommand(command, preparation)
  if (!parsed.line) return [...placeholderReasons(command), ...parsed.problems]
  const before = state.problems.length
  const texts = scanLine(parsed.line, state)
  state.problems.push(...textProblems(texts.join('\n'), preparation))
  return state.problems.splice(before)
}
