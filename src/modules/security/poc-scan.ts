import { isRecord } from '../../contracts/record.js'
import type { SecurityMission } from '../../contracts/security.js'
import { browserScriptProblems, parseBrowserScript } from './browser-check.js'
import { burstLimit, parseBurstSpec } from './burst.js'
import { curlArguments, isSafeWritePath, powershellArguments } from './poc-curl.js'
import {
  afterLeadingSubstitution,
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

const CURL = /^(?:curl|curl\.exe)$/i
const POWERSHELL_REQUEST = /^(?:invoke-webrequest|iwr|invoke-restmethod|irm)$/i
const TEXT_TOOLS = new Set(
  'echo printf grep sed awk jq cut tr head tail sort uniq wc cat base64 sha256sum shasum date seq sleep test [ [[ export set cd true false read exit unset local readonly write-output write-host select-object convertfrom-json convertto-json start-sleep where-object foreach-object measure-object select-string out-null get-date'.split(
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
const DANGEROUS_CODE =
  /child_process|subprocess|os\.system|\beval\s*\(|\bexec(?:Sync|File)?\s*\(|\bspawn|popen|\bFunction\s*\(|__import__|require\(\s*['"](?:net|dgram|tls|http2?s?|dns)['"]|(?:from|import)\s+(?:socket|urllib|http)\b/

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
  const target = expand(plain, state.env).replace(/[.,;)]+$/, '')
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

function requestProblems(word: string, args: readonly string[], state: ScanState): string[] {
  const reading = CURL.test(word)
    ? curlArguments(args, state.files)
    : powershellArguments(args, state.files)
  const targets = reading.targets.filter((item) => item !== '')
  const missing = targets.length ? [] : [NO_TARGET]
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
      words.push(token)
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

function interpreterProblems(program: string, rest: readonly string[], state: ScanState): string[] {
  const file = (rest[0] ?? '').replace(/^\.\//, '')
  if (file && !file.startsWith('-') && state.files.has(file)) return []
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

function qaProblems(rest: readonly string[], state: ScanState): string[] {
  if (rest[0] !== 'seguranca')
    return ['só "qa seguranca rajada|navegador" é permitido em passos de prova']
  if (rest[1] === 'rajada') return rajadaProblems(rest.slice(2), state)
  if (rest[1] !== 'navegador')
    return ['só "qa seguranca rajada|navegador" é permitido em passos de prova']
  const file = /--roteiro[ =]*(\S+)/.exec(rest.join(' '))?.[1]?.replace(/^\.\//, '') ?? ''
  return file.endsWith('.json') && state.files.has(file)
    ? []
    : ['--roteiro deve ser um arquivo .json declarado em arquivos']
}

function textToolProblems(lower: string, rest: readonly string[]): string[] {
  if (lower === 'sed' && rest.some((item) => /^(?:-[a-z]*i|--in-place|-f|--file)/.test(item)))
    return ['sed não pode editar arquivos (-i) nem ler scripts (-f)']
  if (
    lower === 'awk' &&
    rest.some((item) => /system\s*\(|getline|print[f]?\s*>|\|\s*["']/.test(item))
  )
    return ['awk não pode executar comandos nem gravar arquivos']
  return []
}

function toolProblems(program: string, rest: readonly string[], state: ScanState): string[] {
  const lower = program.toLowerCase()
  if (lower === 'qa') return qaProblems(rest, state)
  if (lower === 'openssl')
    return /^(?:dgst|base64)$/.test(rest[0] ?? '')
      ? []
      : ['openssl só com dgst ou base64; para conexões use curl']
  if (INTERPRETERS.test(lower)) return interpreterProblems(program, rest, state)
  const text = textToolProblems(lower, rest)
  if (text.length) return text
  if (lower === 'cd')
    return /^(?:\$\{?FONTES(?:_\d+)?\}?|\$FONTES)/.test(rest[0] ?? '') ||
      isSafeWritePath(rest[0] ?? '')
      ? []
      : ['cd só para $FONTES ou uma pasta relativa']
  return []
}

function refusal(program: string): string {
  if (
    /^(?:bash|sh|zsh|dash|pwsh|powershell|cmd|eval|source|\.|exec|env|sudo|xargs|timeout|nohup)/i.test(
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
  return `o programa ${program} não está na lista permitida (curl, utilitários de texto, node/python3 com arquivo declarado); use curl ou ponha o código em arquivos`
}

function analyze(tokens: readonly string[], state: ScanState): void {
  const { words, problems } = splitRedirects(tokens)
  for (const problem of problems) add(state, problem)
  const start = words.findIndex((word) => !/^[A-Za-z_]\w*=/.test(word))
  if (start < 0) return
  const first = words[start] ?? ''
  const program = first.replace(/^[({@!]+/, '').replace(/\)[\w.]*$/, '')
  const rest = words.slice(start + 1)
  if (!program || KEYWORDS.has(program)) return
  if (/^\$|[\\/]/.test(program))
    return add(
      state,
      `o programa ${program} usa caminho ou variável; use só o nome (curl, grep...)`,
    )
  if (CURL.test(program) || POWERSHELL_REQUEST.test(program))
    return requestProblems(program, rest, state).forEach((item) => add(state, item))
  const lower = program.toLowerCase()
  if (!TEXT_TOOLS.has(lower) && !['qa', 'openssl', 'node', 'python', 'python3'].includes(lower))
    return add(state, refusal(program))
  for (const problem of toolProblems(program, rest, state)) add(state, problem)
}

/** The tokens of a command that follows an assignment, or undefined for a plain value. */
function assignedCommand(raw: string): string[] | undefined {
  const text = raw.trim()
  if (text.startsWith('(')) return tokenize(text.slice(1))
  const after = afterLeadingSubstitution(text)
  if (after !== undefined) return after ? tokenize(after) : undefined
  const tokens = tokenize(text)
  return tokens.length > 1 ? tokens.slice(1) : undefined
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
  const statement = raw.replace(/^(?:(?:do|then|else|elif|if|while|until|!|\{|\()\s+)+/, '').trim()
  if (!statement || /^(?:done|fi|esac|\}|\))$/.test(statement)) return
  for (const match of statement.matchAll(LOOP_VARIABLE))
    state.defined.add(match.slice(1).find(Boolean) ?? '')
  checkReferences(statement, state)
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

const CODE_FILE = /\.(?:py|js|mjs|cjs|ts|rb|php)$/i

function scanCode(name: string, content: string, state: ScanState): void {
  for (const url of content.match(/https?:\/\/[^\s"'`)<>\\]+/g) ?? [])
    for (const problem of targetProblems(url, state)) add(state, `${name}: ${problem}`)
  const danger = DANGEROUS_CODE.exec(content)?.[0]
  if (danger)
    add(
      state,
      `${name}: o script usa ${danger.trim()}; scripts só fazem requisições com fetch (node) ou requests (python) a um alvo vindo de variável de ambiente`,
    )
  if (/\bfetch\s*\(/.test(content) && !/redirect\s*:\s*['"]manual['"]/.test(content))
    add(state, `${name}: use fetch(url, { redirect: 'manual' }) para não sair do escopo`)
  if (/\brequests\./.test(content) && !/allow_redirects\s*=\s*False/.test(content))
    add(state, `${name}: use requests com allow_redirects=False`)
}

/** Check a helper file: shell scripts as scripts, code files as code, JSON burst specs. */
export function scanFile(name: string, content: string, state: ScanState): void {
  if (CODE_FILE.test(name)) scanCode(name, content, state)
  else if (name.endsWith('.json')) scanBurstSpec(content, state)
  else if (/\.(?:sh|bash|ps1)$/i.test(name)) scanScript(content, state)
}

function burstProblems(spec: Record<string, unknown>, state: ScanState): string[] {
  const parsed = parseBurstSpec(spec)
  const limit = burstLimit(state.mission, parsed)
  const problems: string[] = []
  if (parsed.n !== undefined && parsed.n > limit)
    problems.push(`o pedido pede n=${parsed.n}; o limite da missão é ${limit}`)
  const text = [parsed.url, parsed.body ?? '', ...Object.values(parsed.headers)].join('\n')
  const names = new Set(parsed.variaveis)
  for (const match of text.matchAll(REFERENCE)) {
    const name = match[1] ?? match[2] ?? ''
    if (name !== 'BASE' && !names.has(name))
      problems.push(`o pedido usa $${name} sem listá-la em "variaveis"`)
  }
  for (const name of names)
    if (name !== 'BASE' && !state.defined.has(name))
      problems.push(`o pedido lista a variável ${name}, que não está em preparacao.variaveis`)
  return [...problems, ...targetProblems(parsed.url.replaceAll('{i}', '1'), state)]
}

function scanBrowserScript(spec: Record<string, unknown>, state: ScanState): void {
  try {
    const script = parseBrowserScript(spec)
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
