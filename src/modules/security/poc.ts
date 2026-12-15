import type { FindingsFile, SecurityMission } from '../../contracts/security.js'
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
    /\bhydra\b|\bmedusa\b|\bsqlmap\b|\bmetasploit\b|\bmsfconsole\b|--os-shell|--dump|\bncrack\b/i,
    'usa ferramenta de ataque ou extração',
  ],
  [
    /\bnc\s+-l|\/dev\/tcp|bash\s+-i|reverse|\bcrontab\b|schtasks|New-Service|authorized_keys/i,
    'cria persistência ou conexão reversa',
  ],
]
const URL_IN_TEXT = /https?:\/\/[^\s"'`<>)\\]+/g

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

/** Every http(s) address a command would contact. */
export function commandUrls(command: string): string[] {
  return [...command.matchAll(URL_IN_TEXT)].map((match) => match[0].replace(/[.,;]+$/, ''))
}

function urlProblems(command: string, mission: SecurityMission): string[] {
  const problems: string[] = []
  for (const url of commandUrls(command)) {
    try {
      assertInScope(url, mission)
    } catch (error) {
      if (!(error instanceof ScopeError)) throw error
      problems.push(...error.reasons)
    }
  }
  return problems
}

/** Check each proof step: it must stay in scope and avoid destructive or high-volume commands. */
export function pocProblems(file: FindingsFile, mission: SecurityMission): string[] {
  const steps = file.achados.flatMap((finding) =>
    finding.poc.passos.map((step, index) => ({
      where: `${finding.id} passo ${index + 1}`,
      command: step.comando,
    })),
  )
  return steps.flatMap(({ where, command }) => {
    if (!command) return []
    const reasons = unsafeReasons(command).map((reason) => `${where}: o comando ${reason}`)
    return [...reasons, ...urlProblems(command, mission).map((reason) => `${where}: ${reason}`)]
  })
}
