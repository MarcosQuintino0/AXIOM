import { isRecord } from '../../contracts/record.js'
import type { SecurityMission } from '../../contracts/security.js'
import {
  joinContinuations,
  splitStatements,
  substitutions,
  tokenize,
  withoutSingleQuotes,
} from './poc-shell.js'
import { assertInScope, ScopeError } from './scope.js'

/** Marks a variable whose value is computed at run time, so it cannot name a target. */
const UNKNOWN = '\u0000'
const MAX_DEPTH = 3

export interface ScanState {
  mission: SecurityMission
  /** Script names a step may run or upload (preparacao.arquivos plus the finding's own). */
  files: ReadonlySet<string>
  env: Map<string, string>
  defined: Set<string>
  problems: string[]
}

const REQUESTERS = /^(?:curl|curl\.exe|wget|invoke-webrequest|iwr|invoke-restmethod|irm)$/i
const RAW_TOOLS =
  /^(?:nc|ncat|netcat|telnet|ssh|scp|sftp|ftp|socat|rsync|dig|nslookup|ping|openssl|eval|git)$/i
const SHELLS = /^(?:bash|sh|zsh|dash|pwsh|powershell|powershell\.exe|cmd|cmd\.exe)$/i
const SHELL_FLAG = /^(?:-c|-Command|\/c)$/i
const INTERPRETERS = /^(?:python3?|node|ruby|php|perl)$/i
const CODE_FLAG = /^(?:-c|-e)$/
const VALUE_OPTIONS =
  /^-(?:H|d|X|u|b|e|F|A|m|c|w|T|x|o|O|-max-time|-connect-timeout|-resolve|-connect-to|-write-out|-retry|-retry-delay|-header|-data|-data-raw|-data-binary|-data-urlencode|-request|-output|-user|-cookie|-cookie-jar|-form|-referer|-user-agent|-upload-file|-max-redirs|-proxy|Headers|Body|Method|OutFile|InFile|ContentType|UserAgent|WebSession|SessionVariable|Credential|TimeoutSec|Proxy|MaximumRedirection)$/i
const DATA_OPTIONS =
  /^(?:-d|-F|-T|--data(?:-raw|-binary|-urlencode)?|--form|--upload-file|-InFile)$/i
const TARGET =
  /^(?:[a-z][a-z0-9+.-]*:\/\/\S*|\$\{?[A-Za-z_]\w*\}?(?:[/:?]\S*)?|(?:localhost|[\w-]+(?:\.[\w-]+)+)(?::\d+)?(?:[/?]\S*)?|[A-Za-z][\w-]*(?::\d+|\/\S*)|\[[0-9a-f:]+\](?::\d+)?(?:\/\S*)?)$/i
const ASSIGNMENT =
  /^(?:export\s+|set\s+|local\s+|readonly\s+)?\$?(?:env:)?([A-Za-z_]\w*)(?::\w+)?\s*=\s*([\s\S]*)$/
const LOOP_VARIABLE =
  /\bfor\s+\$?([A-Za-z_]\w*)\s+in\b|\bforeach\s*\(\s*\$([A-Za-z_]\w*)|\bread\s+(?:-\w+\s+)*([A-Za-z_]\w*)/g
const REFERENCE = /\$(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/g
const BUILTINS = new Set(
  'HOME PATH PWD USER OLDPWD IFS RANDOM HOSTNAME SHELL PSScriptRoot env null true false _ args input PSItem Error Matches LASTEXITCODE ProgressPreference ErrorActionPreference'.split(
    ' ',
  ),
)
const CODE_CALL =
  /(?:fetch|urlopen|urlretrieve|requests\.\w+|axios(?:\.\w+)?|got(?:\.\w+)?|https?\.(?:get|request)|file_get_contents|Request|\.get|\.post|\.put|\.delete|\.request)\(\s*[frb]?["'`](https?:\/\/[^"'`]+)["'`]/g

function add(state: ScanState, message: string): void {
  if (!state.problems.includes(message)) state.problems.push(message)
}

function expand(text: string, env: ReadonlyMap<string, string>): string {
  return text.replace(REFERENCE, (all, braced?: string, bare?: string) => {
    const value = env.get(braced ?? bare ?? '')
    return value === undefined || value === UNKNOWN ? all : value
  })
}

function checkReferences(statement: string, state: ScanState): void {
  for (const match of withoutSingleQuotes(statement).matchAll(REFERENCE)) {
    const name = match[1] ?? match[2] ?? ''
    if (BUILTINS.has(name) || state.defined.has(name)) continue
    add(
      state,
      `a variável $${name} não está definida: declare-a em preparacao.variaveis com o comando que a obtém (por exemplo o login que devolve o token) ou atribua antes, como ${name}=$(...)`,
    )
  }
}

/** Why one request target is not acceptable. Payload text is never passed here. */
function targetProblems(raw: string, state: ScanState): string[] {
  const target = expand(raw, state.env).replace(/[.,;]+$/, '')
  if (/\\/.test(target) || /^[a-z][a-z0-9+.-]*:\/\/[^/]*@/i.test(target))
    return [`o alvo ${raw} traz \\ ou usuário@ no endereço, o que esconde o destino real`]
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(target) && !/^https?:\/\//i.test(target))
    return [`o alvo ${raw} não usa http nem https`]
  const authority = /^(?:[a-z][a-z0-9+.-]*:\/\/)?([^/?#]*)/i.exec(target)?.[1] ?? ''
  if (authority.includes('$'))
    return [
      `o alvo ${raw} usa uma variável sem endereço literal; defina em preparacao, por exemplo BASE='http://host:porta'`,
    ]
  try {
    assertInScope(target.replace(REFERENCE, 'x'), state.mission)
    return []
  } catch (error) {
    if (!(error instanceof ScopeError)) throw error
    return [...error.reasons]
  }
}

function localFileProblems(option: string, value: string, state: ScanState): string[] {
  if (!DATA_OPTIONS.test(option)) return []
  const name = /(?:^|=)@(.+)$/.exec(value)?.[1]
  if (!name || name === '-') return []
  const base = name.replaceAll('\\', '/').replace(/^\.\//, '')
  return state.files.has(base)
    ? []
    : [
        `${option} envia o arquivo local ${name}; coloque-o em arquivos ou envie texto no próprio comando`,
      ]
}

function outputProblems(option: string, value: string): string[] {
  if (!/^(?:-o|-O|--output|-OutFile)$/i.test(option)) return []
  const safe =
    /^(?:\/dev\/null|NUL|\$null)$/i.test(value) || !/^(?:[/~]|[A-Za-z]:|.*\.\.)/.test(value)
  return safe
    ? []
    : [`${option} grava em ${value}; use /dev/null ou um nome simples na pasta atual`]
}

interface Reading {
  problems: string[]
  skip: number
  target?: string | undefined
}

const PROXY_PROBLEM = 'o comando usa proxy, o que desvia o destino; remova o proxy'
const REDIRECT_PROBLEM =
  'o comando segue redirecionamentos (-L), que podem sair do escopo; remova -L ou use --max-redirs 0'

function networkOption(args: readonly string[], arg: string): Reading | undefined {
  if (/^(?:-x|--proxy(?:=.*)?|-Proxy)$/.test(arg)) return { problems: [PROXY_PROBLEM], skip: 1 }
  if (!/^(?:-L|--location|--location-trusted)$/.test(arg)) return undefined
  const stops = args.includes('--max-redirect=0') || args.join(' ').includes('--max-redirs 0')
  return { problems: stops ? [] : [REDIRECT_PROBLEM], skip: 0 }
}

function readArgument(args: readonly string[], index: number, state: ScanState): Reading {
  const arg = args[index] ?? ''
  const value = args[index + 1] ?? ''
  const inline = /^(?:--url|-Uri)=(.+)$/i.exec(arg)
  if (inline) return { problems: [], skip: 0, target: inline[1] }
  if (/^(?:--url|-Uri)$/i.test(arg)) return { problems: [], skip: 1, target: value }
  const network = networkOption(args, arg)
  if (network) return network
  if (arg.startsWith('--') && arg.includes('=')) {
    const [name = '', ...rest] = arg.split('=')
    return { problems: localFileProblems(name, rest.join('='), state), skip: 0 }
  }
  if (VALUE_OPTIONS.test(arg))
    return {
      problems: [...localFileProblems(arg, value, state), ...outputProblems(arg, value)],
      skip: 1,
    }
  const target = !arg.startsWith('-') && TARGET.test(arg) ? arg : undefined
  return { problems: [], skip: 0, target }
}

const NO_TARGET =
  'não encontrei o endereço da requisição; use a URL literal ou $BASE/caminho (sem xargs, crases ou entrada de outro comando)'

function requestProblems(args: readonly string[], state: ScanState): string[] {
  const problems: string[] = []
  const targets: string[] = []
  for (let i = 0; i < args.length; i++) {
    const reading = readArgument(args, i, state)
    problems.push(...reading.problems)
    if (reading.target) targets.push(reading.target)
    i += reading.skip
  }
  if (!targets.length) problems.push(NO_TARGET)
  return [...problems, ...targets.flatMap((target) => targetProblems(target, state))]
}

function codeProblems(code: string, state: ScanState): string[] {
  return [...code.matchAll(CODE_CALL)].flatMap((match) => targetProblems(match[1] ?? '', state))
}

function rawToolProblem(word: string, next: string): string | undefined {
  if (!RAW_TOOLS.test(word)) return undefined
  if (word === 'git' && !/^(?:clone|fetch|pull|ls-remote|push)$/.test(next)) return undefined
  if (word === 'openssl' && next !== 's_client') return undefined
  return `o comando usa ${word}, que abre conexões fora de curl/wget; use curl ao alvo da missão`
}

function scanTokens(tokens: readonly string[], state: ScanState, depth: number): void {
  const words = tokens.map((token) => token.replace(/^[({@]+/, '').replace(/^.*[\\/]/, ''))
  for (let i = 0; i < words.length; i++) {
    const word = words[i] ?? ''
    const next = tokens[i + 1] ?? ''
    const code = tokens.slice(i + 2).join(' ')
    if (SHELLS.test(word) && SHELL_FLAG.test(next)) return scanScript(code, state, depth + 1)
    if (INTERPRETERS.test(word) && CODE_FLAG.test(next))
      return codeProblems(code, state).forEach((item) => add(state, item))
    const raw = rawToolProblem(word, next)
    if (raw) return add(state, raw)
    if (REQUESTERS.test(word))
      return requestProblems(tokens.slice(i + 1), state).forEach((item) => add(state, item))
  }
}

function record(statement: string, state: ScanState): string | undefined {
  const match = ASSIGNMENT.exec(statement)
  if (!match) return undefined
  const name = match[1] ?? ''
  const raw = (match[2] ?? '').trim()
  const computed = /\$\(|`|^\(|\$\{[^}]*[:#%/]/.test(raw)
  const value = expand(tokenize(raw).join(' '), state.env)
  state.defined.add(name)
  state.env.set(name, computed || !value ? UNKNOWN : value)
  return raw
}

function scanStatement(raw: string, state: ScanState, depth: number): void {
  const statement = raw.replace(/^(?:(?:do|then|else|elif|\{|\()\s+)+/, '').trim()
  if (!statement || /^(?:done|fi|esac|\}|\))$/.test(statement)) return
  for (const match of statement.matchAll(LOOP_VARIABLE))
    state.defined.add(match.slice(1).find(Boolean) ?? '')
  checkReferences(statement, state)
  if (depth < MAX_DEPTH)
    for (const inner of substitutions(statement)) scanScript(inner, state, depth + 1)
  const rest = record(statement, state)
  scanTokens(tokenize(rest ?? statement), state, depth)
}

/** Check every statement of a shell or PowerShell script, in order, against the mission scope. */
export function scanScript(text: string, state: ScanState, depth = 0): void {
  if (depth > MAX_DEPTH) return
  for (const statement of splitStatements(joinContinuations(text)))
    scanStatement(statement, state, depth)
}

const CODE_FILE = /\.(?:py|js|mjs|cjs|ts|rb|php)$/i

/** Check a helper file: shell scripts as scripts, code files for request calls, JSON burst specs. */
export function scanFile(name: string, content: string, state: ScanState): void {
  if (CODE_FILE.test(name)) {
    for (const problem of codeProblems(content, state)) add(state, problem)
  } else if (name.endsWith('.json')) scanBurstSpec(content, state)
  else scanScript(content, state)
}

function scanBurstSpec(content: string, state: ScanState): void {
  let spec: unknown
  try {
    spec = JSON.parse(content)
  } catch {
    return
  }
  if (!isRecord(spec) || typeof spec['url'] !== 'string') return
  for (const problem of targetProblems(spec['url'].replaceAll('{i}', '1'), state))
    add(state, problem)
  const declared = spec['variaveis']
  for (const name of Array.isArray(declared) ? declared : [])
    if (typeof name === 'string' && name !== 'BASE' && !state.defined.has(name))
      add(state, `o pedido lista a variável ${name}, que não está em preparacao.variaveis`)
}
