import type { Finding, FindingsFile, SecurityMission } from '../../contracts/security.js'
import { hasLiteralSecret, hasScriptSecret } from './mask.js'
import {
  fileNameProblems,
  idProblems,
  isBuiltinVariable,
  variableNameProblems,
} from './poc-names.js'
import { placeholderReasons, unsafeReasons } from './poc-rules.js'
import { scanFile, scanScript, type ScanState } from './poc-scan.js'
import { isRestoreCommand, restoreLines } from './proof-text.js'
import { DEFAULT_RESTORE } from './report/library.js'
import { assertInScope, ScopeError } from './scope.js'
import { canonicalCommand } from './shell-grammar.js'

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

/** BASE and FONTES come from the mission: the only accepted text is the literal the CLI wrote. */
function builtinProblems(item: { nome: string; bash: string }, state: ScanState): string[] {
  const value = new RegExp(`^export ${item.nome}='([^']*)'$`).exec(item.bash.trim())?.[1]
  if (value === undefined) return [`${item.nome} vem da missão; não redefina`]
  state.env.set(item.nome, value)
  if (item.nome === 'BASE') return baseProblems(value, state.mission)
  const folder = (text: string) =>
    text
      .replaceAll('\\', '/')
      .replace(/^\.?\//, '')
      .replace(/\/$/, '')
  const known =
    state.mission.fontes.length === 0 ||
    state.mission.fontes.some((source) => folder(value).endsWith(folder(source)))
  return known ? [] : [`${item.nome} deve ser uma das fontes da missão`]
}

function baseProblems(value: string, mission: SecurityMission): string[] {
  try {
    assertInScope(value, mission)
    return []
  } catch (error) {
    if (error instanceof ScopeError) return error.reasons.map((reason) => `BASE: ${reason}`)
    throw error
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
    const found = isBuiltinVariable(item.nome)
      ? builtinProblems(item, own)
      : [...variableNameProblems(item.nome), ...commandProblems(item.bash, own, names, 'prep')]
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
    const found = commandProblems(step.comando, state, files, 'step')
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

/**
 * The one validation every command goes through before it can reach the report or provas.sh. The
 * command is parsed into the small grammar and re-serialized first, so everything below checks the
 * canonical text that is also what gets rendered and run.
 */
function commandProblems(
  command: string,
  state: ScanState,
  files: ReadonlySet<string>,
  mode: 'prep' | 'step',
): string[] {
  const canonical = canonicalCommand(command, mode === 'prep')
  if (canonical.problems.length) return [...placeholderReasons(command), ...canonical.problems]
  const before = state.problems.length
  scanScript(canonical.text, state)
  state.problems.push(
    ...textProblems(canonical.text, mode === 'prep'),
    ...missingScripts(canonical.text, files),
  )
  return state.problems.splice(before)
}

function restoreSteps(text: string, state: ScanState, files: ReadonlySet<string>) {
  const reset = state.mission.comando_reset?.trim()
  const problems: string[] = []
  let runnable = Boolean(reset) && text.trim() === reset
  if (text === DEFAULT_RESTORE || runnable) return { problems, runnable }
  for (const line of restoreLines(text)) {
    if (reset && line === reset) runnable = true
    else if (/^Nada a desfazer:/i.test(line)) continue
    else if (isRestoreCommand(line)) {
      const own = newState(state, files)
      const found = commandProblems(line, own, files, 'step')
      problems.push(...found.map((item) => `restauracao: ${item}`))
      runnable ||= found.length === 0 && own.writes
    } else
      problems.push(
        `restauracao: a linha "${line.slice(0, 40)}" não é um curl executável ao sistema nem o comando de reset da missão`,
      )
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

function canonicalRestore(text: string, reset: string | undefined): string {
  if (text === DEFAULT_RESTORE || (reset && text.trim() === reset)) return text
  return restoreLines(text)
    .map((line) => {
      const canonical = isRestoreCommand(line) ? canonicalCommand(line, false) : undefined
      return canonical && !canonical.problems.length ? canonical.text : line
    })
    .join('\n')
}

/**
 * The findings with every command replaced by its canonical re-serialization. Call it only after
 * pocProblems found nothing: the report and provas.sh then contain what the validator understood.
 * Agent-written PowerShell is dropped; the reader is told to use Git Bash.
 */
export function canonicalFindings(file: FindingsFile, mission: SecurityMission): FindingsFile {
  const fix = (text: string, assign: boolean) => {
    const canonical = canonicalCommand(text, assign)
    return canonical.problems.length ? text : canonical.text
  }
  return {
    ...file,
    preparacao: {
      ...file.preparacao,
      variaveis: file.preparacao.variaveis.map((item) => ({
        ...item,
        bash: isBuiltinVariable(item.nome) ? item.bash : fix(item.bash, true),
        powershell: undefined,
      })),
    },
    achados: file.achados.map((finding) => ({
      ...finding,
      poc: {
        ...finding.poc,
        passos: finding.poc.passos.map((step) =>
          step.comando === undefined ? step : { ...step, comando: fix(step.comando, false) },
        ),
        restauracao: canonicalRestore(finding.poc.restauracao, mission.comando_reset?.trim()),
      },
    })),
  }
}
