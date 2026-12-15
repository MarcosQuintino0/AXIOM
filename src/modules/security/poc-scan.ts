import { isRecord } from '../../contracts/record.js'
import type { SecurityMission } from '../../contracts/security.js'
import { browserScriptProblems, parseBrowserScript } from './browser-check.js'
import { burstLimit, parseBurstSpec } from './burst.js'
import { codeProblems } from './poc-code.js'
import { curlArguments, isSafeWritePath } from './poc-curl.js'
import { isSessionLogin, variableNameProblems } from './poc-names.js'
import {
  afterLeadingSubstitution,
  joinContinuations,
  QUOTED,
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
  /** Set when a scanned request, pedido or roteiro can change data on the target. */
  mutating: boolean
  /** Set by any request that can change data, even a login: used to judge a restoration step. */
  writes: boolean
}

const CURL = /^curl$/
const TEXT_TOOLS = new Set(
  'echo printf grep sed awk jq cut tr head tail sort uniq wc cat base64 sha256sum shasum date seq sleep test [ export cd true false exit'.split(
    ' ',
  ),
)
const KEYWORDS = new Set('for foreach case done fi esac'.split(' '))
const INTERPRETERS = /^(?:node|python3?)$/i
const ASSIGNMENT =
  /^(?:export\s+|set\s+|local\s+|readonly\s+)?\$?(?:env:)?([A-Za-z_]\w*)(?::\w+)?\s*=\s*([\s\S]*)$/
const LOOP_VARIABLE =
  /\bfor\s+\$?([A-Za-z_]\w*)\s+in\b|\bforeach\s*\(\s*\$([A-Za-z_]\w*)|\bread\s+(?:-\w+\s+)*([A-Za-z_]\w*)/g
const REFERENCE = /\$(?:env:)?(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/g
const BUILTINS = new Set(
  'HOME PATH PWD USER OLDPWD IFS RANDOM HOSTNAME SHELL PSScriptRoot env null true false _ args input PSItem Error Matches LASTEXITCODE ProgressPreference ErrorActionPreference'.split(
    ' ',
  ),
)
const REDIRECT = /^(?:\d+|&)?(>>?|<<<?|<)(.*)$/
const SAFE_PATH_TOOLS = new Set('cat head tail sort uniq wc cut'.split(' '))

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
  const plain = raw.replace(/\$\([^)]*\)|`[^`]*`/g, 'x')
  const target = expand(plain, state.env)
    .replace(/[.,;)]+$/, '')
    .replace(/^(https?:\/\/[^/?#$]+)\$/i, '$1/$')
  if (/\\/.test(target) || /^[a-z][a-z0-9+.-]*:\/\/[^/]*@/i.test(target))
    return [`o alvo ${raw} traz \\ ou usuário@ no endereço, o que esconde o destino real`]
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(target) && !/^https?:\/\//i.test(target))
    return [`o alvo ${raw} não usa http nem https`]
  const authority = /^(?:[a-z][a-z0-9+.-]*:\/\/)?([^/?#]*)/i.exec(target)?.[1] ?? ''
  if (authority.includes('$'))
    return [
      `o alvo ${raw} usa uma variável sem endereço literal; defina em preparacao, por exemplo BASE='http://host:porta'`,
    ]
  if (!/^https?:\/\//i.test(target) && !authority)
    return [`o alvo ${raw} não parece um endereço; use $BASE/caminho ou a URL completa`]
  try {
    assertInScope(target.replace(REFERENCE, 'x'), state.mission)
    return []
  } catch (error) {
    if (!(error instanceof ScopeError)) throw error
    return [...error.reasons]
  }
}

const NO_TARGET = 'não encontrei o endereço da requisição; use a URL literal ou $BASE/caminho'

function requestProblems(args: readonly string[], state: ScanState): string[] {
  const reading = curlArguments(args, state.files)
  const targets = reading.targets.filter((item) => item !== '')
  const missing = targets.length ? [] : [NO_TARGET]
  if (reading.mutating) state.writes = true
  if (reading.mutating && !isSessionLogin(targets, reading.method)) state.mutating = true
  return [
    ...reading.problems,
    ...missing,
    ...targets.flatMap((item) => targetProblems(item, state)),
  ]
}

interface Split {
  words: string[]
  problems: string[]
}

/** Separate redirections from words and check where they read and write. */
function splitRedirects(tokens: readonly string[]): Split {
  const words: string[] = []
  const problems: string[] = []
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index] ?? ''
    const found = REDIRECT.exec(token)
    if (!found) {
      words.push(token.replace(QUOTED, ''))
      continue
    }
    const operator = found[1] ?? ''
    const inline = found[2] ?? ''
    const path = inline || (tokens[index + 1] ?? '')
    if (!inline) index++
    if (operator.startsWith('<<'))
      problems.push(
        'heredoc e herestring (<<, <<<) não são permitidos; ponha o conteúdo em arquivos',
      )
    else if (!isSafeWritePath(path))
      problems.push(
        `o redirecionamento ${operator} ${path} sai da pasta atual; use um nome simples (out.json) ou /dev/null`,
      )
  }
  return { words, problems }
}

const NODE_FILE = /\.(?:mjs|cjs|js)$/
const PYTHON_FILE = /\.py$/

function interpreterProblems(program: string, rest: readonly string[], state: ScanState): string[] {
  const file = (rest[0] ?? '').replace(/^\.\//, '')
  const wanted = /^node$/i.test(program) ? NODE_FILE : PYTHON_FILE
  if (file && !file.startsWith('-') && state.files.has(file))
    return wanted.test(file)
      ? []
      : [
          `${program} só roda ${/^node$/i.test(program) ? '.mjs, .cjs ou .js' : '.py'}; renomeie ${file}`,
        ]
  if (file && !file.startsWith('-'))
    return [
      `o arquivo ${file} não está em arquivos; declare-o em poc.arquivos ou preparacao.arquivos`,
    ]
  return [
    `${program} só roda arquivos declarados em arquivos (${program} nome.ext); para código embutido (-c, -e) ponha o script em arquivos`,
  ]
}

function safeLimit(state: ScanState): number | string[] {
  try {
    return burstLimit(state.mission, parseBurstSpec({ url: 'http://x/' }))
  } catch (error) {
    if (!(error instanceof ScopeError)) throw error
    return [...error.reasons]
  }
}

function rajadaProblems(rest: readonly string[], state: ScanState): string[] {
  const problems: string[] = []
  const limit = safeLimit(state)
  if (typeof limit !== 'number') return limit
  const file = /--pedido[ =]*(\S+)/.exec(rest.join(' '))?.[1]?.replace(/^\.\//, '') ?? ''
  if (!file.endsWith('.json') || !state.files.has(file))
    problems.push('--pedido deve ser um arquivo .json declarado em arquivos')
  const count = /--n[ =]*(\S+)/.exec(rest.join(' '))?.[1]
  if (count !== undefined && !(Number(count) >= 1 && Number(count) <= limit))
    problems.push(`--n ${count} excede o limite da missão para a rajada (${limit})`)
  return problems
}

function missionPathProblems(rest: readonly string[]): string[] {
  const mission = /--missao[ =]*(\S+)/.exec(rest.join(' '))?.[1] ?? ''
  return mission && !/^[A-Za-z0-9_][\w.-]*$/.test(mission)
    ? ['--missao deve ser o arquivo da missão na pasta atual (m.json)']
    : []
}

function qaProblems(rest: readonly string[], state: ScanState): string[] {
  if (rest[0] !== 'seguranca')
    return ['só "qa seguranca rajada|navegador" é permitido em passos de prova']
  const unsafeMission = missionPathProblems(rest)
  if (unsafeMission.length) return unsafeMission
  if (rest[1] === 'rajada') return rajadaProblems(rest.slice(2), state)
  if (rest[1] !== 'navegador')
    return ['só "qa seguranca rajada|navegador" é permitido em passos de prova']
  const file = /--roteiro[ =]*(\S+)/.exec(rest.join(' '))?.[1]?.replace(/^\.\//, '') ?? ''
  return file.endsWith('.json') && state.files.has(file)
    ? []
    : ['--roteiro deve ser um arquivo .json declarado em arquivos']
}

function pathProblems(lower: string, rest: readonly string[]): string[] {
  const paths = rest.filter((item) => !item.startsWith('-'))
  const hop = paths.some((item) => /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(item))
  const absolute =
    SAFE_PATH_TOOLS.has(lower) &&
    paths.some((item) => /^(?:\/(?!dev\/null$)|~|[A-Za-z]:[\\/])/.test(item))
  const recursive =
    lower === 'grep' &&
    rest.some((item) => /^-[a-z]*[rR]|^--recursive/.test(item)) &&
    paths.some((item) => item.startsWith('/'))
  return hop || absolute || recursive
    ? [`${lower} lê fora da pasta atual; use caminhos relativos ou $FONTES`]
    : []
}

const AWK_EFFECT = /[>|]|system|getline|close|ENVIRON|@|-f\b|-i\b|--/
const SED_SCRIPT = /^(?:\d+(?:,\d+)?p|\$p|s(.)(?:(?!\1).)*\1(?:(?!\1).)*\1[gpiI0-9]*)$/

/** sed: only -n/-E/-r, one s/// or p command, so no w, e, r, R or W can appear. */
function sedProblems(rest: readonly string[]): string[] {
  const options = rest.filter((item) => item.startsWith('-'))
  const script = rest.find((item) => !item.startsWith('-')) ?? ''
  const ok = options.every((item) => /^-[nEr]+$/.test(item)) && SED_SCRIPT.test(script)
  return ok
    ? []
    : ['sed só aceita -n/-E/-r e um comando s/a/b/ ou Np; para o resto use grep, cut ou awk']
}

function textToolProblems(lower: string, rest: readonly string[]): string[] {
  const paths = pathProblems(lower, rest)
  if (paths.length) return paths
  if (
    lower === 'sort' &&
    rest.some((item) =>
      /^(?:-[a-z]*o|--output|--compress-program|-T|--temporary-directory)/.test(item),
    )
  )
    return ['sort -o/--compress-program/-T gravam ou executam; remova']
  if (lower === 'date' && rest.some((item) => /^(?:-s|--set)/.test(item)))
    return ['date -s altera o relógio; remova']
  if (lower === 'uniq' && rest.filter((item) => !item.startsWith('-')).length > 1)
    return ['uniq com dois arquivos grava o segundo; remova']
  if (lower === 'sed') return sedProblems(rest)
  if (lower === 'awk' && rest.some((item) => AWK_EFFECT.test(item)))
    return ['awk sem > nem | nem system/getline/-f; para gravar ou executar não use awk']
  return []
}

function toolProblems(program: string, rest: readonly string[], state: ScanState): string[] {
  const lower = program.toLowerCase()
  if (lower === 'qa') return qaProblems(rest, state)
  if (INTERPRETERS.test(lower)) return interpreterProblems(program, rest, state)
  const own = ownToolProblems(lower, rest)
  if (own) return own
  return textToolProblems(lower, rest)
}

/** Rules of single tools; undefined when the tool has none of its own. */
function ownToolProblems(lower: string, rest: readonly string[]): string[] | undefined {
  if (lower === 'openssl')
    return /^(?:dgst|base64)$/.test(rest[0] ?? '')
      ? []
      : ['openssl só com dgst ou base64; para conexões use curl']
  if (lower === 'printf' && rest.some((item) => item.startsWith('-v')))
    return ['printf -v atribui variáveis; variáveis só nascem em preparacao.variaveis']
  if (lower !== 'cd') return undefined
  const allowed =
    /^(?:\$\{?FONTES(?:_\d+)?\}?|\$FONTES)/.test(rest[0] ?? '') || isSafeWritePath(rest[0] ?? '')
  return allowed ? [] : ['cd só para $FONTES ou uma pasta relativa']
}

function refusal(program: string): string {
  if (
    /^(?:bash|sh|zsh|dash|pwsh|powershell|cmd|eval|source|\.|exec|env|sudo|xargs|timeout|nohup|unset|set|local|readonly|read|declare|typeset|alias|trap|command|builtin)/i.test(
      program,
    )
  )
    return `${program} não é permitido; ponha o código em um arquivo declarado em arquivos (node arquivo.mjs) ou use curl direto`
  if (
    /^(?:wget|nc|ncat|netcat|telnet|ssh|scp|ftp|socat|dig|host|whois|nslookup|ping|git|pip3?|npm|npx|perl|ruby|php|tee)$/i.test(
      program,
    )
  )
    return `${program} não é permitido; use curl ao alvo da missão (ou node/python3 com arquivo declarado)`
  if (/^(?:curl\.exe|iwr|irm|invoke-webrequest|invoke-restmethod)$/i.test(program))
    return `${program} não é aceito: use curl (no Windows, o Git Bash)`
  return `o programa ${program} não está na lista permitida (curl, utilitários de texto, node/python3 com arquivo declarado); use curl ou ponha o código em arquivos`
}

/** NAME=value words before a command set that command's environment. */
function prefixProblems(words: readonly string[], state: ScanState): void {
  for (const word of words)
    for (const problem of variableNameProblems(word.split('=')[0] ?? '')) add(state, problem)
}

function analyze(tokens: readonly string[], state: ScanState): void {
  const { words, problems } = splitRedirects(tokens)
  for (const problem of problems) add(state, problem)
  const start = words.findIndex((word) => !/^[A-Za-z_]\w*=/.test(word))
  prefixProblems(words.slice(0, start < 0 ? words.length : start), state)
  if (start < 0) return
  const first = words[start] ?? ''
  const program = first.replace(/^[({@!]+/, '').replace(/\)[\w.]*$/, '')
  const rest = words.slice(start + 1)
  if (first.startsWith('(') && rest.length)
    rest[rest.length - 1] = (rest.at(-1) ?? '').replace(/\)(?:\.\w+)*$/, '')
  if (!program || KEYWORDS.has(program)) return
  if (/^\$\w+(?:\.\w+)*$/.test(program) && rest.length === 0) return
  programProblems(program, rest, state)
}

function programProblems(program: string, rest: readonly string[], state: ScanState): void {
  if (/^\$|[\\/]/.test(program))
    return add(
      state,
      `o programa ${program} usa caminho ou variável; use só o nome (curl, grep...)`,
    )
  if (CURL.test(program)) return requestProblems(rest, state).forEach((item) => add(state, item))
  const lower = program.toLowerCase()
  if (!TEXT_TOOLS.has(lower) && !['qa', 'openssl', 'node', 'python', 'python3'].includes(lower))
    return add(state, refusal(program))
  for (const problem of toolProblems(program, rest, state)) add(state, problem)
}

/** The tokens of a command that follows an assignment, or undefined for a plain value. */
function assignedCommand(raw: string): string[] | undefined {
  const text = raw.trim()
  if (text.startsWith('(')) return tokenize(text.slice(1))
  const head = tokenize(text)[0] ?? ''
  if (CURL.test(head)) return tokenize(text)
  const after = afterLeadingSubstitution(text)
  if (after !== undefined) return after ? tokenize(after) : undefined
  const tokens = tokenize(text)
  return tokens.length > 1 ? tokens.slice(1) : undefined
}

function record(statement: string, state: ScanState): string | undefined {
  const match = ASSIGNMENT.exec(statement)
  if (!match) return undefined
  const name = match[1] ?? ''
  const strict = !statement.startsWith('$') || /^\$env:/i.test(statement)
  for (const problem of variableNameProblems(name, strict)) add(state, problem)
  const raw = (match[2] ?? '').trim()
  const computed = /\$\(|`|^\(|\$\{[^}]*[:#%/]/.test(raw)
  const value = expand(tokenize(raw).join(' '), state.env)
  state.defined.add(name)
  state.env.set(name, computed || !value ? UNKNOWN : value)
  return raw
}

function scanStatement(raw: string, state: ScanState, depth: number): void {
  const statement = raw.replace(/^(?:(?:do|then|else|elif|if|while|until|!|\{|\()\s+)+/, '').trim()
  if (!statement || /^(?:done|fi|esac|\}|\))$/.test(statement)) return
  for (const match of statement.matchAll(LOOP_VARIABLE)) {
    const name = match.slice(1).find(Boolean) ?? ''
    state.defined.add(name)
    for (const problem of variableNameProblems(name, false)) add(state, problem)
  }
  checkReferences(ASSIGNMENT.exec(statement)?.[2] ?? statement, state)
  if (depth < MAX_DEPTH)
    for (const inner of substitutions(statement)) scanScript(inner, state, depth + 1)
  const assigned = record(statement, state)
  if (assigned === undefined) return analyze(tokenize(statement), state)
  const command = assignedCommand(assigned)
  if (command) analyze(command, state)
}

/** Check every statement of a shell or PowerShell script, in order, against the mission scope. */
export function scanScript(text: string, state: ScanState, depth = 0): void {
  if (depth > MAX_DEPTH) return
  for (const statement of splitStatements(joinContinuations(text)))
    scanStatement(statement, state, depth)
}

const CODE_FILE = /\.(?:py|pyw|js|mjs|cjs|jsx|ts|mts|cts|tsx|rb|php)$/i

/** Check a helper file: shell scripts as scripts, code files as code, JSON burst specs. */
export function scanFile(name: string, content: string, state: ScanState): void {
  if (CODE_FILE.test(name)) for (const problem of codeProblems(name, content)) add(state, problem)
  else if (name.endsWith('.json')) scanBurstSpec(content, state)
  else if (/\.(?:sh|bash|ps1)$/i.test(name)) scanScript(content, state)
}

function burstProblems(spec: Record<string, unknown>, state: ScanState): string[] {
  const parsed = parseBurstSpec(spec)
  const limit = burstLimit(state.mission, parsed)
  const problems: string[] = []
  if (/^(?:POST|PUT|PATCH|DELETE)$/.test(parsed.method)) state.mutating = true
  if (parsed.n !== undefined && parsed.n > limit)
    problems.push(`o pedido pede n=${parsed.n}; o limite da missão é ${limit}`)
  const text = [parsed.url, parsed.body ?? '', ...Object.values(parsed.headers)].join('\n')
  problems.push(...variableProblems(text, new Set(parsed.variaveis), state))
  return [...problems, ...targetProblems(parsed.url.replaceAll('{i}', '1'), state)]
}

function variableProblems(text: string, names: ReadonlySet<string>, state: ScanState): string[] {
  const problems: string[] = []
  for (const match of text.matchAll(REFERENCE)) {
    const name = match[1] ?? match[2] ?? ''
    if (name !== 'BASE' && !names.has(name))
      problems.push(`o pedido usa $${name} sem listá-la em "variaveis"`)
  }
  for (const name of names)
    if (name !== 'BASE' && !state.defined.has(name))
      problems.push(`o pedido lista a variável ${name}, que não está em preparacao.variaveis`)
  return problems
}

function scanBrowserScript(spec: Record<string, unknown>, state: ScanState): void {
  try {
    const script = parseBrowserScript(spec)
    if (script.passos.some((step) => step.acao === 'fill' || step.acao === 'click'))
      state.mutating = true
    for (const problem of browserScriptProblems(script, state.mission)) add(state, problem)
    for (const name of script.variaveis)
      if (name !== 'BASE' && !state.defined.has(name))
        add(state, `o roteiro lista a variável ${name}, que não está em preparacao.variaveis`)
  } catch (error) {
    add(state, error instanceof Error ? error.message : String(error))
  }
}

function scanBurstRequest(spec: Record<string, unknown>, state: ScanState): void {
  try {
    for (const problem of burstProblems(spec, state)) add(state, problem)
  } catch (error) {
    if (error instanceof ScopeError) for (const reason of error.reasons) add(state, reason)
    else add(state, error instanceof Error ? error.message : String(error))
  }
}

function scanBurstSpec(content: string, state: ScanState): void {
  let spec: unknown
  try {
    spec = JSON.parse(content)
  } catch {
    return
  }
  if (!isRecord(spec)) return
  if (typeof spec['inicio'] === 'string') scanBrowserScript(spec, state)
  else if (typeof spec['url'] === 'string') scanBurstRequest(spec, state)
}
