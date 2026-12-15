import type { Intensity, SecurityMission } from '../../contracts/security.js'
import { intensities } from '../../contracts/security.js'

/** Raised for every refusal so callers can tell a policy stop from a crash. */
export class ScopeError extends Error {
  constructor(readonly reasons: readonly string[]) {
    super('Missão recusada:\n- ' + reasons.join('\n- '))
    this.name = 'ScopeError'
  }
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]', '::1'])
const PRODUCTION = /(^|[.\-_/\s])(prod|producao|produção|production|prd|live)([.\-_/\s\d]|$)/i
const MAX_WINDOW_DAYS = 90

/** Minimum intensity each tool needs. Static analysis is "seguro" per the rules of engagement. */
export const toolIntensity: Readonly<Record<string, Intensity>> = {
  semgrep: 'seguro',
  gitleaks: 'seguro',
  trivy: 'seguro',
  'zap-baseline': 'passivo',
  'zap-api': 'ativo',
  nuclei: 'seguro',
  nmap: 'seguro',
}

/** Tools that send traffic to the target and therefore need an in-scope URL. */
export const networkTools: ReadonlySet<string> = new Set([
  'zap-baseline',
  'zap-api',
  'nuclei',
  'nmap',
])

interface Endpoint {
  scheme: string
  host: string
  port: string
  path: string
}

function defaultPort(scheme: string) {
  return scheme === 'https' ? '443' : '80'
}

function parseEndpoint(text: string): Endpoint | undefined {
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : 'http://' + text
  try {
    const url = new URL(withScheme)
    const scheme = url.protocol.replace(':', '')
    return {
      scheme,
      host: url.hostname.toLowerCase(),
      port: url.port || defaultPort(scheme),
      path: url.pathname.replace(/\/+$/, ''),
    }
  } catch {
    return undefined
  }
}

function isLoopback(host: string) {
  return LOOPBACK.has(host)
}

function urlProblems(text: string): string[] {
  const authority = text.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').split('/')[0] ?? ''
  const isRange = /[*?{}]|\[\d|\d-\d+(:|$)|\.\.\.|,/.test(authority) || /\/\d{1,2}$/.test(text)
  if (isRange) return ['alvo com curinga, faixa ou CIDR não é aceito: ' + text]
  const endpoint = parseEndpoint(text)
  if (!endpoint || !['http', 'https'].includes(endpoint.scheme))
    return ['URL inválida (use http:// ou https:// com host e porta): ' + text]
  if (PRODUCTION.test(endpoint.host)) return ['o alvo parece produção, o que é proibido: ' + text]
  return []
}

function containerProblems(mission: SecurityMission): string[] {
  const list = mission.urls_container ?? []
  return list.length && list.length !== mission.urls.length
    ? ['urls_container deve ter o mesmo número de itens que urls']
    : []
}

function periodProblems(mission: SecurityMission, now: Date): string[] {
  const start = Date.parse(mission.periodo.inicio)
  const end = Date.parse(mission.periodo.fim)
  if (Number.isNaN(start) || Number.isNaN(end)) return ['período com data inválida (use ISO 8601)']
  if (end <= start) return ['o fim do período deve ser posterior ao início']
  if (end - start > MAX_WINDOW_DAYS * 86_400_000)
    return ['o período excede ' + MAX_WINDOW_DAYS + ' dias; registre uma autorização mais curta']
  if (now.getTime() > end) return ['a autorização está vencida (' + mission.periodo.fim + ')']
  if (now.getTime() < start)
    return ['a autorização ainda não começou (' + mission.periodo.inicio + ')']
  return []
}

function hostProblems(mission: SecurityMission): string[] {
  const problems: string[] = []
  for (const url of mission.urls) {
    problems.push(...urlProblems(url))
    const host = parseEndpoint(url)?.host
    if (host && !isLoopback(host) && !mission.autorizacao_escrita)
      problems.push('host fora do loopback exige autorizacao_escrita registrada: ' + host)
    if (host && !isLoopback(host) && mission.intensidade === 'ativo' && !mission.permite_ativo)
      problems.push('intensidade ativa fora do loopback exige permite_ativo explícito: ' + host)
  }
  return problems
}

function productionNameProblems(mission: SecurityMission): string[] {
  const named = [mission.alvo.nome, mission.rede_docker ?? '']
  return named.some((text) => PRODUCTION.test(text)) &&
    !/lab|teste|test|staging|homolog/i.test(named.join(' '))
    ? ['o nome do alvo sugere produção; use uma instância de teste']
    : []
}

/** List every reason the mission must be refused. An empty list means the mission may start. */
export function missionProblems(mission: SecurityMission, now: Date = new Date()): string[] {
  return [
    ...periodProblems(mission, now),
    ...hostProblems(mission),
    ...containerProblems(mission),
    ...productionNameProblems(mission),
    ...(intensities.includes(mission.intensidade) ? [] : ['intensidade desconhecida']),
  ]
}

/** Refuse the mission before any execution when authorization is missing, expired or too broad. */
export function assertMission(mission: SecurityMission, now: Date = new Date()): void {
  const problems = missionProblems(mission, now)
  if (problems.length) throw new ScopeError(problems)
}

function covers(base: Endpoint, target: Endpoint) {
  const samePath =
    base.path === '' || target.path === base.path || target.path.startsWith(base.path + '/')
  return base.host === target.host && base.port === target.port && samePath
}

function excluded(mission: SecurityMission, target: Endpoint) {
  return mission.exclusoes.some((entry) => {
    if (entry.startsWith('/')) return target.path === entry || target.path.startsWith(entry + '/')
    const endpoint = parseEndpoint(entry)
    return endpoint !== undefined && covers(endpoint, target)
  })
}

/** Guard every network action: the URL or host:port must be listed and not excluded. */
export function assertInScope(target: string, mission: SecurityMission): void {
  const endpoint = parseEndpoint(target)
  if (!endpoint) throw new ScopeError(['alvo ilegível: ' + target])
  const listed = mission.urls.some((entry) => {
    const base = parseEndpoint(entry)
    return base !== undefined && covers(base, endpoint)
  })
  if (!listed) throw new ScopeError(['fora do escopo da missão: ' + target])
  if (excluded(mission, endpoint)) throw new ScopeError(['alvo excluído pela missão: ' + target])
}

/** Refuse a tool whose minimum intensity exceeds the mission's. */
export function assertToolAllowed(tool: string, mission: SecurityMission): void {
  const needed = toolIntensity[tool]
  if (!needed) throw new ScopeError(['ferramenta desconhecida: ' + tool])
  if (intensities.indexOf(needed) > intensities.indexOf(mission.intensidade))
    throw new ScopeError([
      tool + ' exige intensidade ' + needed + '; a missão permite ' + mission.intensidade,
    ])
}
