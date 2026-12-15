import type {
  Finding,
  FindingsFile,
  Preparation,
  SecurityMission,
} from '../../contracts/security.js'
import { hasLiteralSecret } from './mask.js'
import { assertInScope, ScopeError } from './scope.js'

export interface RequestSpec {
  method: string
  url: string
  headers?: Record<string, string>
  body?: string
}

const DESTRUCTIVE: readonly [RegExp, string][] = [
  [/\brm\s+-[a-z]*r|\bdel\s+\/|Remove-Item\s+.*-Recurse|\bformat\s+[a-z]:/i, 'apaga arquivos'],
  [
    /\b(?:drop|truncate)\s+(?:table|database)|\bdelete\s+from\b(?!.*\bwhere\b)/i,
    'apaga dados do banco',
  ],
  [
    /xargs\s+-P|\bab\s+-n|\bwrk\b|\bhey\b|\bslowloris|\bhping|\bsiege\b|\bwhile\s+(?:true|\$true|:)|for\s*\(\s*;;|seq\s+1\s+\d{3,}|\{1\.\.\d{3,}\}|1\.\.\d{3,}/i,
    'gera carga ou laço longo',
  ],
  [
    /\|\s*(?:ba|z)?sh\b|\brm\s+--recursive|\bdd\s+if=|\bpython3?\s+-c\b|\bnode\s+-e\b|Invoke-Expression|\biex\b|\bmkfs|\bshutdown\b/i,
    'executa código arbitrário ou altera o sistema',
  ],
  [
    /\bhydra\b|\bmedusa\b|\bsqlmap\b|\bmetasploit\b|\bmsfconsole\b|--os-shell|--dump|\bncrack\b/i,
    'usa ferramenta de ataque ou extração',
  ],
  [
    /\bnc\s+-l|\/dev\/tcp|bash\s+-i|reverse|\bcrontab\b|schtasks|New-Service|authorized_keys/i,
    'cria persistência ou conexão reversa',
  ],
]

/** Shell variables keep real credentials out of the report. */
function quote(text: string): string {
  return text.includes("'") ? '"' + text.replaceAll('"', '\\"') + '"' : "'" + text + "'"
}

/** Build a copy-and-paste curl command. Values like $TOKEN_A stay as variables. */
export function curlCommand(spec: RequestSpec): string {
  const parts = ['curl', '-sS', '-i', '-X', spec.method.toUpperCase()]
  for (const [name, value] of Object.entries(spec.headers ?? {}))
    parts.push('-H', '"' + name + ': ' + value + '"')
  if (spec.body !== undefined) parts.push('--data', quote(spec.body))
  parts.push(quote(spec.url))
  return parts.join(' ')
}

/** Build the PowerShell equivalent with Invoke-WebRequest. */
export function powershellCommand(spec: RequestSpec): string {
  const headers = Object.entries(spec.headers ?? {}).map(
    ([name, value]) => `'${name}' = "${value}"`,
  )
  const parts = [`Invoke-WebRequest -Method ${spec.method.toUpperCase()} -Uri '${spec.url}'`]
  if (headers.length) parts.push(`-Headers @{ ${headers.join('; ')} }`)
  if (spec.body !== undefined) parts.push(`-Body '${spec.body.replaceAll("'", "''")}'`)
  return parts.join(' ') + ' -UseBasicParsing'
}

/** Reasons a command must not appear in a proof of concept. Empty means acceptable. */
function unsafeReasons(command: string): string[] {
  return DESTRUCTIVE.filter(([pattern]) => pattern.test(command)).map(([, reason]) => reason)
}

const TOKEN = /"(?:\\.|[^"\\])*"|'[^']*'|\S+/g
const REQUESTERS = /^(?:curl|curl\.exe|wget|invoke-webrequest|iwr|invoke-restmethod|irm)$/i
const RAW_SOCKETS = /(?:^|[\s;|&(])(?:nc|ncat|netcat|telnet|ssh|scp|sftp|ftp|socat)\s/i
const SEPARATORS = new Set(['|', '||', '&&', ';', '&'])
/** Options whose next token is data (body, header, method), never the request target. */
const VALUE_OPTIONS =
  /^-(?:H|d|X|o|u|b|e|F|A|T|m|c|O|x|w|-max-time|-connect-timeout|-proxy|-resolve|-connect-to|-write-out|-retry|-header|-data|-data-raw|-data-binary|-data-urlencode|-request|-output|-user|-cookie|-form|-referer|-user-agent|Headers|Body|Method|OutFile|ContentType|UserAgent|WebSession|SessionVariable|Credential)$/i
const TARGET_START =
  /^(?:[a-z][a-z0-9+.-]*:\/\/\S+|\$\{?[A-Za-z_]\w*\}?(?:[/:?]\S*)?|(?:localhost|[\w-]+(?:\.[\w-]+)+)(?::\d+)?(?:[/?]\S*)?|\[[0-9a-f:]+\](?::\d+)?(?:\/\S*)?)$/i
const BUILTIN_VARIABLES = new Set(
  'HOME PATH PWD USER OLDPWD IFS RANDOM HOSTNAME SHELL PSScriptRoot env null true false _ args input PSItem Error Matches LASTEXITCODE ProgressPreference ErrorActionPreference'.split(
    ' ',
  ),
)
const REFERENCE = /\$(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/g
const ASSIGNMENT = /(?:^|[\s;(])(?:export\s+|set\s+)?\$?([A-Za-z_]\w*)(?::\w+)?\s*=/g
const FOR_VARIABLE = /\bfor\s+\$?([A-Za-z_]\w*)\s+in\b|\bforeach\s*\(\s*\$([A-Za-z_]\w*)/g
const SCRIPT_CALL =
  /(?:^|[\s;|&(])(?:bash|sh|python3?|node|pwsh|powershell(?:\.exe)?(?:\s+-File)?|ruby|php|source|\.)\s*(?:\.[\\/]|\s)?([\w./\\-]+\.(?:sh|py|js|mjs|cjs|ps1|rb|php))\b|(?:^|[\s;|&(])\.[\\/]([\w.-]+)/g

function tokens(command: string): string[] {
  return (command.match(TOKEN) ?? []).map((token) => token.replace(/^(["'])(.*)\1$/s, '$2'))
}

/** The URLs a command asks to contact: request targets only, not payload text. */
function requestTargets(command: string): string[] {
  const found: string[] = []
  let active = false
  let skip = false
  for (const token of tokens(command)) {
    if (SEPARATORS.has(token)) active = false
    else if (REQUESTERS.test(token)) active = true
    else if (!active) continue
    else if (skip) skip = false
    else if (/^(?:--url|-Uri)$/i.test(token)) skip = false
    else if (VALUE_OPTIONS.test(token)) skip = true
    else if (TARGET_START.test(token)) found.push(token.replace(/[.,;]+$/, ''))
  }
  return found
}

function namesIn(text: string, pattern: RegExp): string[] {
  return [...text.matchAll(pattern)].flatMap((match) => match.slice(1).filter(Boolean))
}

function definedNames(texts: readonly string[]): Set<string> {
  return new Set(
    texts.flatMap((text) => [...namesIn(text, ASSIGNMENT), ...namesIn(text, FOR_VARIABLE)]),
  )
}

function literalValues(texts: readonly string[]): Map<string, string> {
  const values = new Map<string, string>()
  for (const text of texts)
    for (const match of text.matchAll(
      /(?:^|[\s;(])\$?([A-Za-z_]\w*)\s*=\s*["']?(https?:\/\/[^\s"']+)/g,
    ))
      if (match[1] && match[2]) values.set(match[1], match[2])
  return values
}

function resolveTarget(target: string, values: ReadonlyMap<string, string>): string | undefined {
  const reference = /^\$\{?([A-Za-z_]\w*)\}?(.*)$/s.exec(target)
  if (!reference) return target
  const base = values.get(reference[1] ?? '')
  return base === undefined ? undefined : base + (reference[2] ?? '')
}

function targetProblems(
  command: string,
  mission: SecurityMission,
  values: ReadonlyMap<string, string>,
): string[] {
  const raw = RAW_SOCKETS.test(command)
    ? ['o comando abre uma conexão direta (nc, ssh, ftp...); use curl ao alvo da missão']
    : []
  return [
    ...raw,
    ...requestTargets(command).flatMap((target) => targetCheck(target, mission, values)),
  ]
}

function targetCheck(
  target: string,
  mission: SecurityMission,
  values: ReadonlyMap<string, string>,
): string[] {
  if (/\\/.test(target) || /^[a-z][a-z0-9+.-]*:\/\/[^/]*@/i.test(target))
    return ['o alvo ' + target + ' contém \\ ou usuário@ no endereço, o que esconde o destino real']
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(target) && !/^https?:\/\//i.test(target))
    return ['o alvo ' + target + ' não usa http ou https']
  const url = resolveTarget(target, values)
  if (url === undefined)
    return [`o alvo ${target} usa uma variável sem endereço literal na preparação`]
  try {
    assertInScope(url, mission)
    return []
  } catch (error) {
    if (!(error instanceof ScopeError)) throw error
    return [...error.reasons]
  }
}

function undefinedVariables(command: string, defined: ReadonlySet<string>): string[] {
  const used = namesIn(command, REFERENCE).filter(
    (name) => !BUILTIN_VARIABLES.has(name) && !defined.has(name),
  )
  return [...new Set(used)].map(
    (name) => `a variável $${name} não foi definida na preparação nem antes`,
  )
}

function missingScripts(command: string, available: ReadonlySet<string>): string[] {
  const names = namesIn(command, SCRIPT_CALL).map((name) =>
    name.replace(/^[.\\/]+/, '').replaceAll('\\', '/'),
  )
  return [...new Set(names)]
    .filter((name) => /\.\w+$/.test(name) && !available.has(name))
    .map((name) => `o script ${name} não está em arquivos`)
}

function baseName(path: string): string {
  return path.replaceAll('\\', '/').replace(/^\.?\//, '')
}

function findingProblems(
  finding: Finding,
  preparation: Preparation,
  mission: SecurityMission,
  values: ReadonlyMap<string, string>,
): string[] {
  const scripts = new Set(
    [...preparation.arquivos, ...finding.poc.arquivos].map((file) => baseName(file.nome)),
  )
  const defined = new Set(preparation.variaveis.map((item) => item.nome))
  const problems: string[] = []
  const commands = finding.poc.passos.flatMap((step, index) =>
    step.comando ? [{ step: index + 1, command: step.comando }] : [],
  )
  const earlier: string[] = []
  for (const { step, command } of commands) {
    earlier.push(command)
    const known = new Set([...defined, ...definedNames(earlier)])
    const found = [
      ...unsafeReasons(command).map((reason) => `o comando ${reason}`),
      ...(hasLiteralSecret(command)
        ? ['o comando traz uma credencial literal; use uma variável definida em preparacao']
        : []),
      ...targetProblems(command, mission, values),
      ...undefinedVariables(command, known),
      ...missingScripts(command, scripts),
    ]
    problems.push(...found.map((item) => `${finding.id} passo ${step}: ${item}`))
  }
  for (const endpoint of finding.endpoints.filter((item) =>
    /^(?:[a-z]+:\/\/|[\w-]+(?:\.[\w-]+)+)/i.test(item),
  ))
    problems.push(
      ...targetCheck(endpoint, mission, values).map((item) => `${finding.id} endpoint: ${item}`),
    )
  for (const file of finding.poc.arquivos)
    problems.push(
      ...unsafeReasons(file.conteudo).map(
        (reason) => `${finding.id} arquivo ${file.nome}: o script ${reason}`,
      ),
    )
  return problems
}

/** Check proofs: targets in scope, no destructive commands, every variable and script defined. */
export function pocProblems(file: FindingsFile, mission: SecurityMission): string[] {
  const { preparacao } = file
  const values = literalValues([
    ...preparacao.variaveis.flatMap((item) => [item.bash, item.powershell]),
    ...file.achados.flatMap((finding) => finding.poc.passos.map((step) => step.comando ?? '')),
  ])
  const preparationProblems = [
    ...preparacao.variaveis.flatMap((item) =>
      [item.bash, item.powershell].flatMap((command) =>
        unsafeReasons(command).map((reason) => `preparação ${item.nome}: o comando ${reason}`),
      ),
    ),
    ...preparacao.arquivos.flatMap((script) =>
      unsafeReasons(script.conteudo).map(
        (reason) => `preparação ${script.nome}: o script ${reason}`,
      ),
    ),
  ]
  return [
    ...preparationProblems,
    ...file.achados.flatMap((finding) => findingProblems(finding, preparacao, mission, values)),
  ]
}

/** Every http(s) address mentioned in a command. */
export function commandUrls(command: string): string[] {
  return [...command.matchAll(/https?:\/\/[^\s"'`<>)\\]+/g)].map((match) =>
    match[0].replace(/[.,;]+$/, ''),
  )
}
