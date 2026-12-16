/**
 * Text tools are checked by a short denylist: only the options and programs that write files or
 * run commands are refused. Reading options the list does not know pass.
 */

export interface Parsed {
  problems: string[]
  operands: string[]
  /** grep -e / sed -e: the first operand is a file, not the pattern or script. */
  pattern: boolean
}

type Check = (args: readonly string[], operands: readonly string[]) => string[]

/** True when any short-option cluster of the arguments contains one of the letters. */
function hasShort(args: readonly string[], letters: string): boolean {
  return args.some(
    (arg) => /^-[A-Za-z]/.test(arg) && [...arg.slice(1)].some((char) => letters.includes(char)),
  )
}

function hasLong(args: readonly string[], names: readonly string[]): boolean {
  return args.some((arg) => names.some((name) => arg === name || arg.startsWith(name + '=')))
}

function sortCheck(args: readonly string[]): string[] {
  return hasShort(args, 'o') || hasLong(args, ['--output', '--compress-program'])
    ? ['sort -o/--output/--compress-program gravam ou executam; remova']
    : []
}

const SED_WRITES = /(?:^|[;\n{}!]\s*)(?:[\d$]+(?:,[\d$]+)?|\/[^/]*\/)?\s*[wWeErR]\b/
const SED_FLAGS = /\bs(.)(?:(?!\1).)*\1(?:(?!\1).)*\1[a-zA-Z0-9]*[we]/

function sedCheck(args: readonly string[], operands: readonly string[]): string[] {
  if (hasShort(args, 'if') || hasLong(args, ['--in-place', '--file']))
    return ['sed -i/-f gravam ou leem script; use -n -E e um script s///']
  const scripts = args.flatMap((arg, index) => {
    if (arg === '-e') return [args[index + 1] ?? '']
    return arg.startsWith('--expression=') ? [arg.slice(13)] : []
  })
  const found = scripts.length ? scripts : [operands[0] ?? '']
  return found.some((script) => SED_WRITES.test(script) || SED_FLAGS.test(script))
    ? ['sed com w, W, e, r ou R grava ou executa; use só s///, p ou d']
    : []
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

function awkProgram(args: readonly string[]): string {
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? ''
    if (arg === '-F' || arg === '-v') index++
    else if (!arg.startsWith('-')) return arg
  }
  return ''
}

function awkCheck(args: readonly string[]): string[] {
  if (hasShort(args, 'fi') || hasLong(args, ['--file', '--include', '--source', '--exec']))
    return ['awk -f/-i leem outros programas; escreva o programa na linha']
  const code = awkProgram(args).replace(/"(?:\\.|[^"\\])*"/g, '""')
  if (AWK_BANNED.test(code)) return ['awk não pode usar system, getline, close, fflush nem ENVIRON']
  const bad = [...code.matchAll(/\bprintf?\b/g)].some((found) =>
    redirects(code, found.index + found[0].length),
  )
  return bad ? ['awk: print/printf com > ou | grava ou executa; compare fora do print'] : []
}

const CHECKS: Readonly<Record<string, Check>> = {
  sort: sortCheck,
  sed: sedCheck,
  awk: awkCheck,
  tail: (args) =>
    hasShort(args, 'fF') || hasLong(args, ['--follow']) ? ['tail -f nunca termina; remova'] : [],
  date: (args) =>
    hasShort(args, 's') || hasLong(args, ['--set']) ? ['date -s altera o relógio; remova'] : [],
  xxd: (args, operands) =>
    hasShort(args, 'r') && operands.length > 1
      ? ['xxd -r com arquivo de saída grava arquivos; remova o segundo arquivo']
      : [],
  uniq: (_args, operands) =>
    operands.length > 1 ? ['uniq com dois arquivos grava o segundo; remova'] : [],
  printf: (args, operands) =>
    args.includes('-v') ||
    /%[-+ 0#]*(?:\d{4,}|\*)|%[-+ 0#]*\d*\.(?:\d{4,}|\*)/.test(operands[0] ?? '')
      ? ['printf -v atribui variáveis e larguras enormes travam o roteiro']
      : [],
  openssl: (args) => [
    ...(['s_client', 's_server', 's_time', 'ocsp', 'ts'].includes(args[0] ?? '')
      ? ['openssl abre conexões de rede fora da guarda de escopo; use curl ao alvo da missão']
      : []),
    ...(args.some((arg) => ['-out', '-keyout', '-writerand', '-rand'].includes(arg))
      ? ['openssl -out/-keyout grava arquivos; remova']
      : []),
  ],
}

const VALUE_SHORT: Readonly<Record<string, string>> = {
  grep: 'ABCme',
  head: 'nc',
  tail: 'nc',
  cut: 'dfc',
  sort: 'kt',
  base64: 'w',
  sed: 'e',
}

/** Whether an option consumes the next argument, and whether that argument is a pattern. */
function takesValue(tool: string, arg: string, values: string): 'pattern' | 'value' | undefined {
  if (arg === '--regexp' && tool === 'grep') return 'pattern'
  if (arg.startsWith('--') || !values.includes(arg.at(-1) ?? '#')) return undefined
  return /e$/.test(arg) && ['grep', 'sed'].includes(tool) ? 'pattern' : 'value'
}

/** Split arguments into options and operands; operands are files, patterns and scripts. */
function operandsOf(tool: string, args: readonly string[]): Parsed {
  const values = VALUE_SHORT[tool] ?? ''
  const result: Parsed = { problems: [], operands: [], pattern: false }
  for (let index = 0; index < args.length; index++) {
    const arg = args[index] ?? ''
    if (arg === '--') continue
    if (arg === '-' || !arg.startsWith('-')) {
      result.operands.push(arg)
      continue
    }
    const takes = takesValue(tool, arg, values)
    if (takes === 'pattern') result.pattern = true
    if (takes) index++
  }
  return result
}

/** The operands and the problems of one text tool call; undefined for tools without rules. */
export function toolOptions(tool: string, args: readonly string[]): Parsed {
  const parsed = operandsOf(tool, args)
  const check = Object.hasOwn(CHECKS, tool) ? CHECKS[tool] : undefined
  if (check) parsed.problems.push(...check(args, parsed.operands))
  return parsed
}
