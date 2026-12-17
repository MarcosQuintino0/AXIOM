import { isRecord } from '../../contracts/record.js'
import type { SecurityMission } from '../../contracts/security.js'
import { browserScriptProblems, parseBrowserScript } from './browser-check.js'
import { burstLimit, parseBurstSpec, parseBurstText } from './burst.js'
import { codeFindings } from './code-scan.js'
import { curlArguments } from './poc-curl.js'
import { isSessionLogin } from './poc-names.js'
import { CALC_NAME, CALC_OPERATIONS } from './report/calc-script.js'
import { assertInScope, ScopeError } from './scope.js'
import { type Parsed, toolOptions } from './tool-options.js'

/** Marks a variable whose value is computed at run time, so it cannot name a target. */
export const UNKNOWN = '\u0000'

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
  /** Seconds of sleep already used by the scanned finding. */
  slept: number
  /** Soft findings: reported, never blocking. Shared by every state of one run. */
  warnings: string[]
  /** Set by a cd into a source folder: nothing may be written until the finding ends. */
  inSources: boolean
  /** Product of the counts of the loops being scanned. */
  factor: number
  /** True while a preparation command is scanned: cd is refused there. */
  preparing: boolean
  /** Depth of for/if blocks being scanned. */
  nest: number
  /** Restoration the tool fills in for a finding (finding id to value). Shared. */
  fixes: Map<string, string>
  /** Literals the preparation itself registers (test passwords...): never flagged as secrets. */
  known: string[]
}

/** The text without the synthetic values the preparation registers. */
export function stripKnown(text: string, state: ScanState): string {
  return state.known.reduce((rest, value) => rest.split(value).join('x'), text)
}

/** Record a warning once. */
export function warn(state: ScanState, message: string): void {
  if (!state.warnings.includes(message)) state.warnings.push(message)
}

const CURL = /^curl$/
const TEXT_TOOLS = new Set(
  'echo printf grep egrep fgrep sed awk cut tr head tail sort uniq wc cat base64 sha256sum shasum md5sum sha1sum sha512sum date seq sleep test [ true false : cd ls pwd jq xxd od rev tac paste nl fold basename dirname openssl'.split(
    ' ',
  ),
)
const INTERPRETERS = /^(?:node|python3?)$/i
const REFERENCE = /\$(?:env:)?(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/g
const SAFE_PATH_TOOLS = new Set(
  'cat head tail sort uniq wc cut grep sed base64 sha256sum shasum awk'.split(' '),
)

/** Record a problem once. */
export function add(state: ScanState, message: string): void {
  if (!state.problems.includes(message)) state.problems.push(message)
}

/** Replace known $NAME references with their literal values. */
export function expand(text: string, env: ReadonlyMap<string, string>): string {
  return text.replace(REFERENCE, (all, braced?: string, bare?: string) => {
    const value = env.get(braced ?? bare ?? '')
    return value === undefined || value === UNKNOWN ? all : value
  })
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

function writesFiles(args: readonly string[]): boolean {
  return args.some((arg, index) => {
    const long = /^--(?:output|cookie-jar|dump-header)(?:=(.*))?$/.exec(arg)
    const short = /^-[A-Za-z]*?[ocD](.*)$/.exec(arg)
    const value = long
      ? (long[1] ?? args[index + 1])
      : short
        ? short[1] || args[index + 1]
        : undefined
    return value !== undefined && !['/dev/null', '-'].includes(value)
  })
}

/** Check the arguments of one curl request: options, targets in scope, mutation. */
export function requestProblems(args: readonly string[], state: ScanState): string[] {
  const reading = curlArguments(args, state.files)
  const targets = reading.targets.filter((item) => item !== '')
  const missing = targets.length ? [] : [NO_TARGET]
  if (reading.mutating) state.writes = true
  if (state.inSources && writesFiles(args))
    reading.problems.push('curl grava arquivo dentro das fontes (depois de cd para elas)')
  if (reading.mutating && !isSessionLogin(targets, reading.method)) state.mutating = true
  return [
    ...reading.problems,
    ...missing,
    ...targets.flatMap((item) => targetProblems(item, state)),
  ]
}

const OPERATIONS: readonly string[] = CALC_OPERATIONS

/** A --chave-arquivo must name a file declared in arquivos, so the helper never reads others. */
function keyFileProblems(rest: readonly string[], state: ScanState): string[] {
  const at = rest.indexOf('--chave-arquivo')
  if (at < 0) return []
  const name = (rest[at + 1] ?? '').replace(/^\.\//, '')
  return state.files.has(name)
    ? []
    : [`--chave-arquivo ${name || '(ausente)'} deve ser um arquivo declarado em arquivos`]
}

const SCRIPT_NAME = /\.(?:mjs|cjs|js|py)$/

/** node/python run qa-calc.mjs, or a script declared in arquivos; both are checked, not trusted. */
/** Arguments of node/python that are URLs go through the same scope check as curl targets. */
function urlArgumentProblems(rest: readonly string[], state: ScanState): string[] {
  return rest
    .filter((arg) => /^[a-z][a-z0-9+.-]*:\/\//i.test(arg))
    .flatMap((arg) => targetProblems(arg, state))
}

function calcProblems(rest: readonly string[], state: ScanState): string[] {
  return OPERATIONS.includes(rest[1] ?? '')
    ? keyFileProblems(rest, state)
    : [`qa-calc.mjs: operação desconhecida; use uma de ${CALC_OPERATIONS.join(', ')}`]
}

/** The arguments after the guard preload the tool adds to node scripts. */
function withoutGuard(all: readonly string[]): readonly string[] {
  const guarded = all[0] === '--import' && /^(?:\.\/)?qa-guard\.mjs$/.test(all[1] ?? '')
  return guarded ? all.slice(2) : all
}

function interpreterProblems(program: string, all: readonly string[], state: ScanState): string[] {
  const rest = withoutGuard(all)
  const first = (rest[0] ?? '').replace(/^\.\//, '')
  const urls = urlArgumentProblems(rest, state)
  if (urls.length) return urls
  if (/^node$/i.test(program) && first === CALC_NAME) return calcProblems(rest, state)
  if (['-e', '-c', '-p'].includes(first)) return inlineProblems(rest[1] ?? '', state)
  if (SCRIPT_NAME.test(first) && state.files.has(first)) return []
  return [
    `${program} só roda qa-calc.mjs ou um script declarado em arquivos (.mjs, .js, .py); declare "${first || 'o script'}" em arquivos`,
  ]
}

function inlineProblems(code: string, state: ScanState): string[] {
  return codeFindings(code, (url) => targetProblems(url, state)).errors
}

/** How many repetitions one loop may make: the burst cap of the mission. */
export function loopLimit(state: ScanState): number {
  const limit = safeLimit(state)
  return typeof limit === 'number' ? limit : 5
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
    problems.push(`--pedido ${file || '(ausente)'} deve ser um arquivo .json declarado em arquivos`)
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
    : [`--roteiro ${file || '(ausente)'} deve ser um arquivo .json declarado em arquivos`]
}

const PATTERN_TOOLS = new Set(['grep', 'sed', 'awk'])
const OUTSIDE = /^(?:\/(?!dev\/null$)|~|\$\{?HOME\}?|[A-Za-z]:[\\/])/

/** Reads must stay in the current folder or $FONTES: no absolute, ~, $HOME or parent paths. */
function pathWarnings(lower: string, parsed: Parsed): string[] {
  if (!SAFE_PATH_TOOLS.has(lower)) return []
  const skip = PATTERN_TOOLS.has(lower) && !parsed.pattern ? 1 : 0
  const paths = parsed.operands.slice(skip)
  const hop = paths.some((item) => /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(item))
  const outside = paths.some((item) => OUTSIDE.test(item))
  return hop || outside
    ? [`${lower} lê fora da pasta atual; prefira caminhos relativos ou "$FONTES/arquivo"`]
    : []
}

/** Option allowlist of a text tool, then reads confined to the folder. */
function textToolProblems(lower: string, rest: readonly string[], state: ScanState): string[] {
  const parsed = toolOptions(lower, rest)
  for (const text of pathWarnings(lower, parsed)) warn(state, text)
  return parsed.problems
}

const REMOTE_PATH = /^(?:\\\\|\/\/[^/]|file:\/\/)/i

function toolProblems(program: string, rest: readonly string[], state: ScanState): string[] {
  const lower = program.toLowerCase()
  if (rest.some((item) => REMOTE_PATH.test(item)))
    return [`${lower} lê um caminho de rede (UNC ou file://); use arquivos locais`]
  if (lower === 'qa') return qaProblems(rest, state)
  if (INTERPRETERS.test(lower)) return interpreterProblems(program, rest, state)
  const own = ownToolProblems(lower, rest, state)
  if (own) return own
  return textToolProblems(lower, rest, state)
}

/** cd stays in the run folder or goes into a source, where nothing may be written afterwards. */
function cdProblems(rest: readonly string[], state: ScanState): string[] {
  if (state.preparing) return ['cd só vale dentro de um passo de achado, não na preparação']
  const target = expand(rest[0] ?? '', state.env)
  const sources = state.mission.fontes.map((source) =>
    source.replaceAll('\\', '/').replace(/\/$/, ''),
  )
  const plain = target.replaceAll('\\', '/')
  const inSource =
    /^\$\{?FONTES/.test(rest[0] ?? '') ||
    sources.some((source) => plain === source || plain.startsWith(source + '/'))
  if (inSource) {
    state.inSources = true
    return /(?:^|\/)\.\.(?:\/|$)/.test(plain) ? ['cd com .. sai da fonte'] : []
  }
  const relative = /^[\w.][\w./-]*$/.test(plain) && !plain.split('/').includes('..')
  return relative && !(rest[0] ?? '').startsWith('$')
    ? []
    : ['cd só para $FONTES ou uma subpasta da pasta atual']
}

/** Rules of single tools; undefined when the tool has none of its own. */
function ownToolProblems(
  lower: string,
  rest: readonly string[],
  state: ScanState,
): string[] | undefined {
  const first = Number(rest[0])
  if (lower === 'sleep') {
    state.slept += first
    if (!(first >= 0) || rest.length !== 1 || first > 10) return ['sleep até 10 segundos']
    return state.slept > 30 ? ['sleep soma mais de 30 segundos no achado'] : []
  }
  if (lower === 'cd') return cdProblems(rest, state)
  if (lower === 'seq')
    return rest.length === 0 ||
      rest.length > 3 ||
      rest.some((item) => !/^\d{1,3}$/.test(item)) ||
      Math.max(...rest.map(Number)) > 50
      ? ['seq só com números até 50']
      : []
  return undefined
}

function refusal(program: string): string {
  if (
    /^(?:bash|sh|zsh|dash|pwsh|powershell|cmd|eval|source|\.|exec|env|sudo|xargs|timeout|nohup|unset|set|local|readonly|read|declare|typeset|alias|trap|command|builtin|exit)/i.test(
      program,
    )
  )
    return `${program} não é permitido; use curl direto ou o auxiliar node qa-calc.mjs`
  if (
    /^(?:wget|nc|ncat|netcat|telnet|ssh|scp|sftp|ftp|socat|dig|host|whois|nslookup|ping|git|pip3?|npm|npx|perl|ruby|php|tee|find|mkdir|rm|mv|cp|touch|kill|sudo)$/i.test(
      program,
    )
  )
    return `${program} não é permitido; use curl ao alvo da missão`
  if (/^(?:curl\.exe|iwr|irm|invoke-webrequest|invoke-restmethod)$/i.test(program))
    return `${program} não é aceito: use curl (no Windows, o Git Bash)`
  return `o programa ${program} não é aceito; use curl, utilitários de texto (grep, awk, cut, head...), node qa-calc.mjs ou um script declarado em arquivos`
}

/** Check one program and its evaluated arguments against the allowlist. */
export function programProblems(program: string, rest: readonly string[], state: ScanState): void {
  if (/^\$|[\\/]/.test(program))
    return add(
      state,
      `o programa ${program} usa caminho ou variável; use só o nome (curl, grep...)`,
    )
  if (CURL.test(program)) return requestProblems(rest, state).forEach((item) => add(state, item))
  const lower = program.toLowerCase()
  if (!TEXT_TOOLS.has(lower) && !['qa', 'node', 'python', 'python3'].includes(lower))
    return add(state, refusal(program))
  for (const problem of toolProblems(program, rest, state)) add(state, problem)
}

/** Check a declared data file: JSON burst and browser specs are validated, the rest is data. */
export function scanFile(name: string, content: string, state: ScanState): void {
  if (name.endsWith('.json')) scanBurstSpec(content, state)
  if (!SCRIPT_NAME.test(name)) return
  const found = codeFindings(content, (url) =>
    targetProblems(url.replace(/^ws(s?):/i, 'http$1:'), state),
  )
  for (const text of found.errors) add(state, `${name}: ${text}`)
  for (const text of found.warnings) warn(state, `${name}: ${text}`)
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
      warn(
        state,
        `o pedido lista a variável ${name}, que não está em preparacao.variaveis; vale se um passo anterior a define e exporta`,
      )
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
    spec = parseBurstText(content)
  } catch (error) {
    if (/"(?:url|method)"/.test(content))
      add(state, error instanceof Error ? error.message : String(error))
    return
  }
  if (!isRecord(spec)) return
  if (typeof spec['inicio'] === 'string') scanBrowserScript(spec, state)
  else if (typeof spec['url'] === 'string' && BURST_KEYS.some((key) => key in spec))
    scanBurstRequest(spec, state)
}

/** A data file with only a url is a payload, not a request: its values are data, not targets. */
const BURST_KEYS = ['method', 'n', 'campos', 'variaveis', 'modo', 'headers']
