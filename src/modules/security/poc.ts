import type { Finding, FindingsFile, SecurityMission } from '../../contracts/security.js'
import { hasLiteralSecret, hasScriptSecret } from './mask.js'
import { fileNameProblems, idProblems, variableNameProblems } from './poc-names.js'
import { placeholderReasons, unsafeReasons } from './poc-rules.js'
import { scanFile, scanScript, type ScanState } from './poc-scan.js'
import { isRestoreCommand, restoreLines } from './proof-text.js'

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
  return parts.join(' ') + ' -UseBasicParsing -MaximumRedirection 0'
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

/** A secret the proof needs is read at run time, never written into a script. */
function secretInScript(content: string): string[] {
  return hasScriptSecret(content)
    ? [
        'o script traz um segredo literal; leia-o na hora da fonte (SEGREDO=$(grep -o ... "$FONTES/arquivo")) ou de uma variável de preparacao',
      ]
    : []
}

function newState(base: ScanState, files: ReadonlySet<string>): ScanState {
  return {
    ...base,
    files,
    env: new Map(base.env),
    defined: new Set(base.defined),
    problems: [],
    mutating: false,
    writes: false,
  }
}

function preparationProblems(file: FindingsFile, mission: SecurityMission) {
  const names = new Set(file.preparacao.arquivos.map((item) => baseName(item.nome)))
  const defined = new Set(file.preparacao.variaveis.map((item) => item.nome))
  const base: ScanState = {
    mission,
    files: names,
    env: new Map(),
    defined,
    problems: [],
    mutating: false,
    writes: false,
  }
  const problems: string[] = []
  for (const item of file.preparacao.variaveis) {
    const own = newState({ ...base, defined: new Set(defined) }, names)
    own.env = base.env
    own.problems.push(...commandProblems(item.bash, own, names, true))
    problems.push(
      ...variableNameProblems(item.nome).map((text) => `preparacao ${item.nome}: ${text}`),
    )
    const other = newState(own, names)
    if (item.powershell) scanScript(item.powershell, other)
    const found = [...own.problems, ...other.problems]
    problems.push(...found.map((text) => `preparacao ${item.nome}: ${text}`))
  }
  for (const script of file.preparacao.arquivos) {
    const own = newState(base, names)
    scanFile(script.nome, script.conteudo, own)
    const found = [
      ...fileNameProblems(script.nome),
      ...own.problems,
      ...unsafeReasons(script.conteudo),
      ...secretInScript(script.conteudo),
    ]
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
  const problems: string[] = [...idProblems(finding.id)]
  for (const script of finding.poc.arquivos) {
    state.problems.push(...fileNameProblems(script.nome))
    scanFile(script.nome, script.conteudo, state)
    for (const reason of unsafeReasons(script.conteudo))
      state.problems.push(`${script.nome}: o script ${reason}`)
    for (const reason of secretInScript(script.conteudo))
      state.problems.push(`${script.nome}: ${reason}`)
  }
  finding.poc.passos.forEach((step, index) => {
    if (!step.comando) return
    const found = commandProblems(step.comando, state, files, false)
    problems.push(...found.map((text) => `passo ${index + 1}: ${text}`))
  })
  for (const endpoint of finding.endpoints.filter((item) =>
    /^(?:[a-z]+:\/\/|[\w-]+(?:\.[\w-]+)+)/i.test(item),
  )) {
    const check = newState(state, files)
    scanScript('curl ' + endpoint, check)
    problems.push(...check.problems.map((text) => `endpoint ${endpoint}: ${text}`))
  }
  return [
    ...restoreProblems(finding, state, files),
    ...[...problems, ...state.problems].map((text) => `${finding.id} ${text}`),
  ]
}

/** The one validation every command goes through before it can reach the report or provas.sh. */
function commandProblems(
  command: string,
  state: ScanState,
  files: ReadonlySet<string>,
  allowPersonalLogin: boolean,
): string[] {
  const before = state.problems.length
  scanScript(command, state)
  state.problems.push(
    ...textProblems(command, allowPersonalLogin),
    ...missingScripts(command, files),
  )
  return state.problems.splice(before)
}

function restoreSteps(text: string, state: ScanState, files: ReadonlySet<string>) {
  const reset = state.mission.comando_reset?.trim()
  const problems: string[] = []
  let runnable = false
  for (const line of restoreLines(text)) {
    if (reset && line === reset) runnable = true
    else if (isRestoreCommand(line)) {
      const own = newState(state, files)
      const found = commandProblems(line, own, files, false)
      problems.push(...found.map((item) => `restauracao: ${item}`))
      runnable ||= found.length === 0 && own.writes
    }
  }
  return { problems, runnable }
}

/**
 * Every restoration command is validated like any step, changing data or not. A proof that
 * changes data needs at least one that undoes it: a curl that writes, or the mission reset.
 */
function restoreProblems(finding: Finding, state: ScanState, files: ReadonlySet<string>): string[] {
  const text = finding.poc.restauracao
  const reset = state.mission.comando_reset?.trim()
  const { problems, runnable } = restoreSteps(text, state, files)
  if (!state.mutating) return problems
  if (/^Nada a desfazer:/i.test(text))
    return [
      `${finding.id}: a prova muda dados, então sem_alteracao_persistente não vale; informe poc.restauracao com um curl que desfaz a mudança${reset ? ' ou o comando de reset da missão' : ''}`,
      ...problems,
    ]
  const hint = `${finding.id}: a prova muda dados; poc.restauracao precisa de ao menos um passo executável que desfaz a mudança (um curl com -X DELETE/PUT/POST pelo próprio sistema${reset ? ', ou o comando de reset da missão' : ''}), ou informe sem_alteracao_persistente com o motivo se nada persiste`
  return runnable ? problems : [hint, ...problems]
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
