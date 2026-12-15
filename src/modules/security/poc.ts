import { resolve } from 'node:path'

import type { Finding, FindingsFile, SecurityMission } from '../../contracts/security.js'
import { commandProblems } from './command-scan.js'
import { hasScriptSecret } from './mask.js'
import {
  fileNameProblems,
  idProblems,
  isBuiltinVariable,
  variableNameProblems,
} from './poc-names.js'
import { unsafeReasons } from './poc-rules.js'
import { requestProblems, scanFile, type ScanState } from './poc-scan.js'
import { isRestoreCommand, restoreLines } from './proof-text.js'
import { referenceProblems } from './references.js'
import { DEFAULT_RESTORE, FINAL_RESET } from './report/library.js'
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

function baseName(path: string): string {
  return path.replaceAll('\\', '/').replace(/^\.?\//, '')
}

/** A secret in a data file is read at run time from the source, never written into it. */
function secretInScript(content: string): string[] {
  return hasScriptSecret(content)
    ? [
        'o arquivo traz um segredo literal; leia-o na hora da fonte ou de uma variável de preparacao',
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
    slept: 0,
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
    state.mission.fontes.some(
      (source) => resolve(value) === resolve(source) || folder(value) === folder(source),
    )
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
    slept: 0,
  }
  const problems: string[] = []
  for (const item of file.preparacao.variaveis) {
    const own = newState({ ...base, defined: new Set(defined) }, names)
    own.env = base.env
    const found = isBuiltinVariable(item.nome)
      ? builtinProblems(item, own)
      : [...variableNameProblems(item.nome), ...commandProblems(item.bash, own, true)]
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

const SECRET_FILE =
  /(?:segredo|secrets?|senha|passw\w*|credencia\w*)[\w-]*\.(?:txt|json|env|pem|key|ini|ya?ml|conf|cfg)\b|(?:^|[\s/"'])\.env\b|\.pem\b/i
const READERS = /^\s*(?:cat|grep|head|tail|sed|cut|base64)\b/

/** A step must not print a secret: read it into a preparacao variable (masked), and never quote it. */
/** A browser step is only a visual confirmation: an HTTP-level curl step must prove the finding. */
function browserOnlyProblems(finding: Finding): string[] {
  const commands = finding.poc.passos.map((step) => step.comando ?? '')
  const browser = commands.some((command) => /\bqa\s+seguranca\s+navegador\b/.test(command))
  const http = commands.some((command) => /(?:^|[|;&\s])curl\s/.test(command))
  return browser && !http
    ? [
        'o achado só tem passo de navegador; acrescente um passo curl que prove no nível HTTP (o payload sem escape no corpo da resposta, ou o cabeçalho Location do redirecionamento) com resultado esperado; o navegador vira confirmação visual opcional',
      ]
    : []
}

function secretPrintProblems(finding: Finding): string[] {
  const reads = finding.poc.passos.flatMap((step, index) =>
    step.comando && READERS.test(step.comando) && SECRET_FILE.test(step.comando)
      ? [
          `passo ${index + 1}: o comando imprime um arquivo que parece guardar um segredo; leia-o em uma variável de preparacao.variaveis (a saída fica mascarada) e use $VARIAVEL no passo`,
        ]
      : [],
  )
  const quoted = [
    ...finding.poc.passos.map((step) => step.resultado_esperado),
    finding.poc.resultado_vulneravel,
    finding.poc.resultado_corrigido,
  ].some((text) => hasScriptSecret(text))
  return [
    ...reads,
    ...(quoted
      ? ['um resultado esperado traz um segredo por extenso; descreva-o sem copiar o valor']
      : []),
  ]
}

function findingProblems(finding: Finding, file: FindingsFile, base: ScanState): string[] {
  const own = [...file.preparacao.arquivos, ...finding.poc.arquivos].map((item) =>
    baseName(item.nome),
  )
  const files = new Set(own)
  const state = newState(base, files)
  const problems: string[] = [
    ...idProblems(finding.id),
    ...secretPrintProblems(finding),
    ...browserOnlyProblems(finding),
  ]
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
    const found = commandProblems(step.comando, state, false)
    problems.push(...found.map((text) => `passo ${index + 1}: ${text}`))
  })
  for (const endpoint of finding.endpoints.filter((item) =>
    /^(?:[a-z]+:\/\/|[\w-]+(?:\.[\w-]+)+)/i.test(item),
  )) {
    const check = newState(state, files)
    problems.push(...requestProblems([endpoint], check))
    problems.push(...check.problems.map((text) => `endpoint ${endpoint}: ${text}`))
  }
  return [
    ...restoreProblems(finding, state, files),
    ...[...problems, ...state.problems].map((text) => `${finding.id} ${text}`),
  ]
}

function restoreSteps(text: string, state: ScanState, files: ReadonlySet<string>) {
  const reset = state.mission.comando_reset?.trim()
  const problems: string[] = []
  if (text.trim() === FINAL_RESET)
    return reset
      ? { problems, runnable: true }
      : { problems: ['restauracao ao_final exige comando_reset na missão'], runnable: false }
  let runnable = Boolean(reset) && text.trim() === reset
  if (text === DEFAULT_RESTORE || runnable) return { problems, runnable }
  for (const line of restoreLines(text)) {
    const result = restoreLine(line, state, files)
    problems.push(...result.problems)
    runnable ||= result.runnable
  }
  return { problems, runnable }
}

/** One restoration line: the reset, a note, or a curl validated like any step. */
function restoreLine(line: string, state: ScanState, files: ReadonlySet<string>) {
  const reset = state.mission.comando_reset?.trim()
  if (reset && line === reset) return { problems: [], runnable: true }
  if (/^Nada a desfazer:/i.test(line)) return { problems: [], runnable: false }
  if (!isRestoreCommand(line))
    return {
      problems: [
        `restauracao: a linha "${line.slice(0, 40)}" não é um curl executável ao sistema nem o comando de reset da missão`,
      ],
      runnable: false,
    }
  const own = newState(state, files)
  const found = commandProblems(line, own, false)
  return {
    problems: found.map((item) => `restauracao: ${item}`),
    runnable: found.length === 0 && own.writes,
  }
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
  const hint = `${finding.id}: a prova muda dados; poc.restauracao precisa de ao menos um passo executável que desfaz a mudança (um curl com -X DELETE/PUT/POST pelo próprio sistema${reset ? ', ou o comando de reset da missão' : ''}), ou informe sem_alteracao_persistente com o motivo se nada persiste. Se a prova só faz POST de leitura (login, consulta GraphQL, teste de webhook, busca), use restauracao: "ao_final"${reset ? '' : ' (exige comando_reset na missão)'}`
  return runnable ? problems : [hint, ...problems]
}

/** Check every proof: targets in scope, nothing destructive, every variable and file defined. */
export function pocProblems(
  file: FindingsFile,
  mission: SecurityMission,
  sources: readonly string[] = [],
): string[] {
  const { problems, base } = preparationProblems(file, mission)
  const all = [
    ...problems,
    ...file.achados.flatMap((item) => findingProblems(item, file, base)),
    ...file.achados.flatMap((item) => referenceProblems(item, sources)),
  ]
  return [...new Set(all)]
}

/** Every http(s) address mentioned in a command. */
export function commandUrls(command: string): string[] {
  return [...command.matchAll(/https?:\/\/[^\s"'`<>)\\]+/g)].map((match) =>
    match[0].replace(/[.,;]+$/, ''),
  )
}

function canonicalRestore(text: string, reset: string | undefined): string {
  if (text === DEFAULT_RESTORE || text.trim() === FINAL_RESET || (reset && text.trim() === reset))
    return text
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
