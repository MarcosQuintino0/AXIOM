/**
 * Option allowlists for the text tools, like the one curl has. A tool accepts only the options
 * listed here, long options only by their exact full name; anything else is refused.
 */

interface Spec {
  /** Short options without a value. */
  flags: string
  /** Short options that take a value (attached or as the next argument). */
  values: string
  /** Long options by exact name; true when they take a value. */
  long: Readonly<Record<string, boolean>>
  /** head/tail accept the numeric form -5. */
  numeric?: boolean
  /** Fewest operands (files, patterns or scripts) the tool needs. */
  operands?: number
}

const SPECS: Readonly<Record<string, Spec>> = {
  grep: {
    flags: 'noicEFlrhwv',
    values: 'ABCme',
    operands: 1,
    long: {
      'ignore-case': false,
      count: false,
      'extended-regexp': false,
      'fixed-strings': false,
      'files-with-matches': false,
      recursive: false,
      'no-filename': false,
      'word-regexp': false,
      'invert-match': false,
      'only-matching': false,
      'line-number': false,
      'max-count': true,
      regexp: true,
      'after-context': true,
      'before-context': true,
      context: true,
    },
  },
  head: { flags: '', values: 'nc', numeric: true, long: { lines: true, bytes: true } },
  tail: { flags: '', values: 'nc', numeric: true, long: { lines: true, bytes: true } },
  sort: {
    flags: 'nru',
    values: 'kt',
    long: { 'numeric-sort': false, reverse: false, unique: false, key: true },
  },
  uniq: { flags: 'cdu', values: '', long: {} },
  wc: { flags: 'lcw', values: '', long: { lines: false, bytes: false, words: false } },
  cut: { flags: '', values: 'dfc', long: { delimiter: true, fields: true, characters: true } },
  tr: { flags: 'dsc', values: '', long: {} },
  sed: { flags: 'nEr', values: '', operands: 1, long: {} },
  awk: { flags: '', values: 'F', operands: 1, long: {} },
  base64: { flags: 'd', values: 'w', long: { decode: false } },
  cat: { flags: '', values: '', operands: 1, long: {} },
  printf: { flags: '', values: '', operands: 1, long: {} },
  date: { flags: 'uIR', values: 'd', long: { utc: false } },
  sha256sum: { flags: '', values: '', long: {} },
  shasum: { flags: '', values: 'a', long: {} },
}

export interface Parsed {
  problems: string[]
  operands: string[]
  /** grep -e/--regexp: the first operand is a file, not the pattern. */
  pattern: boolean
}

function longOption(tool: string, spec: Spec, args: readonly string[], index: number): string {
  const [name = ''] = (args[index] ?? '').slice(2).split('=')
  return name in spec.long
    ? ''
    : `${tool}: a opção --${name} não é permitida (use só ${listOf(spec)})`
}

function listOf(spec: Spec): string {
  const short = [...spec.flags, ...spec.values].map((char) => '-' + char)
  return (
    [...short, ...Object.keys(spec.long).map((name) => '--' + name)].join(' ') || 'nenhuma opção'
  )
}

function shortCluster(tool: string, spec: Spec, arg: string): string {
  if (spec.numeric && /^-\d+$/.test(arg)) return ''
  for (const char of arg.slice(1)) {
    if (spec.flags.includes(char)) continue
    if (spec.values.includes(char)) return ''
    return `${tool}: a opção -${char} não é permitida (use só ${listOf(spec)})`
  }
  return ''
}

function takesNext(spec: Spec, arg: string): boolean {
  if (arg.startsWith('--')) return spec.long[arg.slice(2)] === true
  const first = [...arg.slice(1)].findIndex((char) => spec.values.includes(char))
  return first >= 0 && first === arg.length - 2
}

function isOperand(arg: string): boolean {
  return arg === '-' || !arg.startsWith('-')
}

function optionProblem(tool: string, spec: Spec, args: readonly string[], index: number): string {
  const arg = args[index] ?? ''
  return arg.startsWith('--') ? longOption(tool, spec, args, index) : shortCluster(tool, spec, arg)
}

function parse(tool: string, spec: Spec, args: readonly string[]): Parsed {
  const result: Parsed = { problems: [], operands: [], pattern: false }
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? ''
    if (arg === '--') continue
    if (isOperand(arg)) {
      result.operands.push(arg)
      continue
    }
    const problem = optionProblem(tool, spec, args, index)
    if (problem) result.problems.push(problem)
    if (tool === 'grep' && /^(?:-[A-Za-z]*e|--regexp)/.test(arg)) result.pattern = true
    if (takesNext(spec, arg)) index++
  }
  return result
}

const AWK_BANNED = /\b(?:system|getline|close|fflush|ENVIRON)\b|@/

/** True when a print or printf that starts at `from` redirects or pipes its output. */
function redirects(code: string, from: number): boolean {
  let depth = 0
  for (let at = from; at < code.length; at++) {
    const char = code[at] ?? ''
    if (char === '(') depth++
    else if (char === ')') depth--
    else if (depth > 0) continue
    else if (';}\n'.includes(char)) return false
    else if (char === '|' && code[at + 1] === '|') at++
    else if ((char === '>' || char === '|') && code[at + 1] !== '=') return true
  }
  return false
}

/** awk programs may print to stdout only: no redirection, pipe, command, file or env access. */
function awkProgramProblems(program: string): string[] {
  const code = program.replace(/"(?:\\.|[^"\\])*"/g, '""')
  if (AWK_BANNED.test(code)) return ['awk não pode usar system, getline, close, fflush nem ENVIRON']
  const bad = [...code.matchAll(/\bprintf?\b/g)].some((found) =>
    redirects(code, found.index + found[0].length),
  )
  return bad
    ? ['awk: print/printf com > ou | grava ou executa; para comparar use $3 > 100 fora do print']
    : []
}

const SED_SCRIPT = /^(?:\d+(?:,\d+)?p|\$p|s(.)(?:(?!\1).)*\1(?:(?!\1).)*\1[gpiI0-9]*)$/

function scriptProblems(tool: string, parsed: Parsed): string[] {
  const script = parsed.operands[0] ?? ''
  if (tool === 'awk') return awkProgramProblems(script)
  if (tool === 'sed' && !SED_SCRIPT.test(script))
    return [
      'sed só aceita um comando s/a/b/ ou Np (opções -n -E -r); para o resto use grep, cut ou awk',
    ]
  if (tool === 'printf' && /%[-+ 0#]*\d{4,}/.test(script))
    return ['printf com largura enorme trava o roteiro']
  return []
}

/** The operands (files, patterns, scripts) and the problems of one text tool call. */
export function toolOptions(tool: string, args: readonly string[]): Parsed | undefined {
  const spec = SPECS[tool]
  if (!spec) return undefined
  const parsed = parse(tool, spec, args)
  const needed = (spec.operands ?? 0) - (parsed.pattern ? 1 : 0)
  if (parsed.operands.length < needed)
    parsed.problems.push(`${tool} precisa de ${tool === 'cat' ? 'um arquivo' : 'um argumento'}`)
  if (tool === 'cat' && parsed.operands.includes('-'))
    parsed.problems.push('cat precisa de um arquivo da pasta atual, não da entrada padrão')
  if (tool === 'uniq' && parsed.operands.length > 1)
    parsed.problems.push('uniq com dois arquivos grava o segundo; remova')
  if (!parsed.problems.length) parsed.problems.push(...scriptProblems(tool, parsed))
  return parsed
}
