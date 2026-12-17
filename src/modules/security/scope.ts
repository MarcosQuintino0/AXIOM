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
const BLOCKED_NAMES = new Set([
  'metadata',
  'metadata.google.internal',
  'instance-data',
  '100.100.100.200',
  '168.63.129.16',
  '0.0.0.0',
  'fd00:ec2::254',
  '::',
])
const SERVICE_PORT_DENYLIST = new Set([
  '21',
  '22',
  '23',
  '25',
  '111',
  '135',
  '139',
  '445',
  '1433',
  '1521',
  '2375',
  '2376',
  '3306',
  '5432',
  '5984',
  '6379',
  '9200',
  '11211',
  '27017',
])

/** Metadata services and link-local addresses, however they are written. */
function isBlockedHost(host: string): boolean {
  let name = host
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
  const mapped = /^::ffff:(.+)$/.exec(name)?.[1]
  if (mapped) {
    const hex = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(mapped)
    name = hex
      ? [
          parseInt(hex[1] ?? '0', 16) >> 8,
          parseInt(hex[1] ?? '0', 16) & 255,
          parseInt(hex[2] ?? '0', 16) >> 8,
          parseInt(hex[2] ?? '0', 16) & 255,
        ].join('.')
      : mapped
  }
  return BLOCKED_NAMES.has(name) || /^169\.254\./.test(name) || /^fe[89ab][0-9a-f]:/.test(name)
}
const NETWORK_NAME = /^[a-z0-9][a-z0-9_.-]{0,62}$/i
const FORBIDDEN_NETWORKS = new Set(['host', 'none', 'bridge', 'default'])
const DATED_REFERENCE = /(?:\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4})/
const GATEWAY_HOST = 'host.docker.internal'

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

function decode(path: string): string {
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

function cleanPath(path: string): string {
  return decode(path)
    .replace(/\/{2,}/g, '/')
    .replace(/\/+$/, '')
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
      path: cleanPath(url.pathname),
    }
  } catch {
    return undefined
  }
}

function isLoopback(host: string): boolean {
  return LOOPBACK.has(host)
}

function urlProblems(text: string): string[] {
  const authority = text.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').split('/')[0] ?? ''
  const bare = text.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
  const isRange =
    /[*{}]|\[\d|\d-\d+(:|$)|\.\.\.|,/.test(authority) ||
    /^\d{1,3}(?:\.\d{1,3}){3}\/\d{1,2}$/.test(bare)
  if (isRange) return ['alvo com curinga, faixa ou CIDR não é aceito: ' + text]
  const endpoint = parseEndpoint(text)
  if (!endpoint || !['http', 'https'].includes(endpoint.scheme))
    return ['URL inválida (use http:// ou https:// com host e porta): ' + text]
  if (isBlockedHost(endpoint.host))
    return ['endereço de metadados ou link-local é proibido: ' + text]
  if (PRODUCTION.test(endpoint.host)) return ['o alvo parece produção, o que é proibido: ' + text]
  return []
}

function hostMapping(mission: SecurityMission, original: Endpoint, target: Endpoint) {
  const sameHost = target.host === original.host
  const gateway = target.host === GATEWAY_HOST && isLoopback(original.host)
  const service =
    Boolean(mission.rede_docker) &&
    /^[a-z0-9][a-z0-9_-]*$/.test(target.host) &&
    !LOOPBACK.has(target.host)
  return { direct: sameHost || gateway, allowed: sameHost || gateway || service }
}

/** Why a container-side address does not map to the in-scope URL at the same position. */
export function containerTargetProblems(
  mission: SecurityMission,
  index: number,
  url: string,
): string[] {
  const original = parseEndpoint(mission.urls[index] ?? '')
  const target = parseEndpoint(url)
  if (!original || !target || !['http', 'https'].includes(target.scheme))
    return ['alvo do contêiner inválido: ' + url]
  if (isBlockedHost(target.host)) return ['alvo do contêiner em faixa proibida: ' + url]
  const mapping = hostMapping(mission, original, target)
  const wrong = [
    [
      !mapping.allowed,
      'o alvo do contêiner não corresponde a urls (mesmo host, host.docker.internal ou serviço da rede_docker)',
    ],
    [mapping.direct && target.port !== original.port, 'o alvo do contêiner muda a porta'],
    [target.path !== original.path, 'o alvo do contêiner muda o caminho'],
    [
      !mapping.direct && SERVICE_PORT_DENYLIST.has(target.port),
      'o alvo do contêiner usa a porta de um serviço que não é web',
    ],
  ] as const
  return wrong
    .filter(([bad]) => bad)
    .map(([, reason]) => reason + ': ' + url + ' vs ' + mission.urls[index])
}

/** URL the scanner container should use. Loopback services are reached through the host gateway. */
export function containerTarget(
  mission: SecurityMission,
  index: number,
): { url: string; gateway: boolean } {
  const given = mission.urls_container?.[index]
  if (given) return { url: given, gateway: parseEndpoint(given)?.host === GATEWAY_HOST }
  const url = new URL(mission.urls[index] ?? '')
  const loopback = isLoopback(url.hostname)
  if (loopback) url.hostname = GATEWAY_HOST
  return { url: url.toString().replace(/\/$/, ''), gateway: loopback }
}

function containerProblems(mission: SecurityMission): string[] {
  const list = mission.urls_container ?? []
  if (list.length && list.length !== mission.urls.length)
    return ['urls_container deve ter o mesmo número de itens que urls']
  return list.flatMap((url, index) => containerTargetProblems(mission, index, url))
}

function networkProblems(mission: SecurityMission): string[] {
  const network = mission.rede_docker
  if (network === undefined) return []
  return NETWORK_NAME.test(network) && !FORBIDDEN_NETWORKS.has(network.toLowerCase())
    ? []
    : [
        'rede_docker deve ser o nome de uma rede de laboratório (não host, none, bridge nem container:): ' +
          network,
      ]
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

function authorizationProblems(mission: SecurityMission): string[] {
  const reference = mission.autorizacao_escrita
  return reference && !DATED_REFERENCE.test(reference)
    ? ['autorizacao_escrita deve citar a referência e a data (AAAA-MM-DD)']
    : []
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

/** Exclusions must be a path or a URL; a bare word would silently exclude nothing. */
function exclusionProblems(mission: SecurityMission): string[] {
  return mission.exclusoes
    .filter((entry) => !entry.startsWith('/') && !/^https?:\/\/[^/]+/i.test(entry))
    .map(
      (entry) =>
        `exclusao "${entry}" não é um caminho (/admin) nem uma URL (http://host:porta/admin)`,
    )
}

/** List every reason the mission must be refused. An empty list means the mission may start. */
export function missionProblems(mission: SecurityMission, now: Date = new Date()): string[] {
  return [
    ...periodProblems(mission, now),
    ...hostProblems(mission),
    ...authorizationProblems(mission),
    ...containerProblems(mission),
    ...networkProblems(mission),
    ...productionNameProblems(mission),
    ...exclusionProblems(mission),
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
  const path = target.path.toLowerCase()
  return mission.exclusoes.some((entry) => {
    if (entry.startsWith('/')) {
      const prefix = cleanPath(entry).toLowerCase()
      return path === prefix || path.startsWith(prefix + '/')
    }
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

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Path part of every exclusion, in the same form the scope guard compares. */
export function exclusionPaths(mission: SecurityMission): string[] {
  return mission.exclusoes
    .map((entry) => (entry.startsWith('/') ? cleanPath(entry) : (parseEndpoint(entry)?.path ?? '')))
    .filter(Boolean)
}

/** Case-insensitive URL regexes for scanners that crawl, valid for any host the container uses. */
export function exclusionPatterns(mission: SecurityMission): string[] {
  return mission.exclusoes.map((entry) => {
    const endpoint = entry.startsWith('/') ? undefined : parseEndpoint(entry)
    const path = endpoint ? endpoint.path : cleanPath(entry)
    if (endpoint && !path && !isLoopback(endpoint.host))
      return '(?i)^https?://' + escapeRegex(endpoint.host) + '(?::' + endpoint.port + ')?(?:/.*)?$'
    return '(?i)^https?://[^/]+' + escapeRegex(path) + '(?:[/?#].*)?$'
  })
}

/** Add http:// when the operator wrote host:port, so every stage sees the same URL. */
export function normalizeUrl(text: string): string {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : 'http://' + text
}
