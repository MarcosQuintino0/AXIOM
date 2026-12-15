import type { Finding, FindingsFile, SecurityMission } from '../../contracts/security.js'
import { hasLiteralSecret } from './mask.js'
import { placeholderReasons, unsafeReasons } from './poc-rules.js'
import { scanFile, scanScript, type ScanState } from './poc-scan.js'
import { DEFAULT_RESTORE } from './report/library.js'

export interface RequestSpec {
  method: string
  url: string
  headers?: Record<string, string>
  body?: string
}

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

const REQUEST_FILE = /--pedido[ =]+["']?([\w./\\-]+)/g
const SCRIPT_CALL =
  /(?:^|[\s;|&(])(?:bash|sh|python3?|node|pwsh|powershell(?:\.exe)?(?:\s+-File)?|ruby|php|source|\.)\s*(?:\.[\\/]|\s)?([\w./\\-]+\.(?:sh|py|js|mjs|cjs|ps1|rb|php))\b|(?:^|[\s;|&(])\.[\\/]([\w.-]+)/g

function namesIn(text: string, pattern: RegExp): string[] {
  return [...text.matchAll(pattern)].flatMap((match) => match.slice(1).filter(Boolean))
}

function baseName(path: string): string {
  return path.replaceAll('\\', '/').replace(/^\.?\//, '')
}

function missingScripts(command: string, available: ReadonlySet<string>): string[] {
  const names = [...namesIn(command, SCRIPT_CALL), ...namesIn(command, REQUEST_FILE)].map((name) =>
    baseName(name.replace(/^[.\\/]+/, '')),
  )
  return [...new Set(names)]
    .filter((name) => /\.\w+$/.test(name) && !available.has(name))
    .map(
      (name) =>
        `o arquivo ${name} não está em arquivos; inclua-o em poc.arquivos ({nome, conteudo}) ou em preparacao.arquivos`,
    )
}

function textProblems(command: string, allowPersonalLogin: boolean): string[] {
  return [
    ...unsafeReasons(command).map((reason) => `o comando ${reason}`),
    ...placeholderReasons(command).map((reason) => `o comando ${reason}`),
    ...(hasLiteralSecret(command, allowPersonalLogin)
      ? [
          'o comando traz uma credencial literal; guarde-a em uma variável de preparacao e use $NOME',
        ]
      : []),
  ]
}

function newState(base: ScanState, files: ReadonlySet<string>): ScanState {
  return { ...base, files, env: new Map(base.env), defined: new Set(base.defined), problems: [] }
}

function preparationProblems(file: FindingsFile, mission: SecurityMission) {
  const names = new Set(file.preparacao.arquivos.map((item) => baseName(item.nome)))
  const defined = new Set(file.preparacao.variaveis.map((item) => item.nome))
  const base: ScanState = { mission, files: names, env: new Map(), defined, problems: [] }
  const problems: string[] = []
  for (const item of file.preparacao.variaveis) {
    const own = newState({ ...base, defined: new Set(defined) }, names)
    own.env = base.env
    scanScript(item.bash, own)
    const other = newState(own, names)
    if (item.powershell) scanScript(item.powershell, other)
    const found = [...own.problems, ...other.problems, ...textProblems(item.bash, true)]
    problems.push(...found.map((text) => `preparacao ${item.nome}: ${text}`))
  }
  for (const script of file.preparacao.arquivos) {
    const own = newState(base, names)
    scanFile(script.nome, script.conteudo, own)
    const found = [...own.problems, ...unsafeReasons(script.conteudo)]
    problems.push(...found.map((text) => `preparacao ${script.nome}: ${text}`))
  }
  return { problems, base }
}

function findingProblems(finding: Finding, file: FindingsFile, base: ScanState): string[] {
  const own = [...file.preparacao.arquivos, ...finding.poc.arquivos].map((item) =>
    baseName(item.nome),
  )
  const files = new Set(own)
  const state = newState(base, files)
  const problems: string[] = []
  for (const script of finding.poc.arquivos) {
    scanFile(script.nome, script.conteudo, state)
    for (const reason of unsafeReasons(script.conteudo))
      state.problems.push(`${script.nome}: o script ${reason}`)
  }
  finding.poc.passos.forEach((step, index) => {
    if (!step.comando) return
    const before = state.problems.length
    scanScript(step.comando, state)
    state.problems.push(
      ...textProblems(step.comando, false),
      ...missingScripts(step.comando, files),
    )
    problems.push(...state.problems.splice(before).map((text) => `passo ${index + 1}: ${text}`))
  })
  for (const endpoint of finding.endpoints.filter((item) =>
    /^(?:[a-z]+:\/\/|[\w-]+(?:\.[\w-]+)+)/i.test(item),
  )) {
    const check = newState(state, files)
    scanScript('curl ' + endpoint, check)
    problems.push(...check.problems.map((text) => `endpoint ${endpoint}: ${text}`))
  }
  return [
    ...restoreProblems(finding),
    ...[...problems, ...state.problems].map((text) => `${finding.id} ${text}`),
  ]
}

const STATE_CHANGE =
  /-X\s*(?:POST|PUT|PATCH|DELETE)\b|--request[ =]+(?:POST|PUT|PATCH|DELETE)\b|\s-d\s|\s--data|\s--json\b|\s-F\s|\s--form\b|-Method\s+(?:Post|Put|Patch|Delete)\b/i
const SESSION_URL = /login|signin|sign-in|token|\/auth|session/i

function changesState(finding: Finding): boolean {
  const mutatingPedido = finding.poc.arquivos.some((file) =>
    /"method"\s*:\s*"(?:POST|PUT|PATCH|DELETE)"/i.test(file.conteudo),
  )
  const mutatingStep = finding.poc.passos.some(
    (step) =>
      step.comando !== undefined &&
      STATE_CHANGE.test(step.comando) &&
      !SESSION_URL.test(step.comando),
  )
  return mutatingStep || mutatingPedido
}

function restoreProblems(finding: Finding): string[] {
  if (!changesState(finding) || finding.poc.restauracao !== DEFAULT_RESTORE) return []
  return [
    `${finding.id}: a prova muda dados (POST/PUT/PATCH/DELETE ou rajada); informe poc.restauracao (como desfazer pelo próprio sistema) ou sem_alteracao_persistente com o motivo`,
  ]
}

/** Check every proof: targets in scope, nothing destructive, every variable and file defined. */
export function pocProblems(file: FindingsFile, mission: SecurityMission): string[] {
  const { problems, base } = preparationProblems(file, mission)
  const all = [...problems, ...file.achados.flatMap((item) => findingProblems(item, file, base))]
  return [...new Set(all)]
}

/** Every http(s) address mentioned in a command. */
export function commandUrls(command: string): string[] {
  return [...command.matchAll(/https?:\/\/[^\s"'`<>)\\]+/g)].map((match) =>
    match[0].replace(/[.,;]+$/, ''),
  )
}
