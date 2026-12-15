import type { Candidate, CandidatesFile, Severity } from '../../contracts/security.js'
import { severities } from '../../contracts/security.js'

export interface TriageOptions {
  /** Packages declared only as development dependencies. */
  devOnlyPackages?: ReadonlySet<string>
  /** Maximum number of candidates kept in the short list. */
  limit?: number
  now?: Date
}

const NON_PRODUCTION_PATH =
  /(^|\/)(tests?|__tests__|spec|specs|fixtures?|examples?|samples?|docs?|vendor|node_modules|storybook|e2e|mocks?)(\/|$)|\.(?:test|spec|min)\.|\.md$/i
const STATIC_ASSET = /\.(?:js|css|png|jpe?g|gif|svg|ico|woff2?|ttf|eot|map|webp)(?:\?|$)/i
const HEADER_ALERT =
  /header|cabeçalho|content security policy|\bcsp\b|strict-transport|hsts|x-frame|x-content-type|permissions policy|referrer-policy|cross-origin|server leaks|cookie (?:no httponly|without samesite|without secure)|clickjacking|anti-clickjacking/i
const NOT_MISSING_HEADER =
  /inject|bypass|reflect|smuggl|poison|spoof|overflow|traversal|xss|csrf|ssrf/i
const NOISY_RULES =
  /detect-object-injection|detect-non-literal-fs-filename|detect-possible-timing|unsafe-formatstring|missing-user\b|missing-image-version|no-new-privileges|prefer-|useless|missing-integrity/i
const EXAMPLE_VALUE = /\b(?:example|sample|dummy|changeme|placeholder|fake|lorem)\b|your[_-]|x{4,}/i
const RANK = new Map<Severity, number>(severities.map((severity, index) => [severity, index]))

type NoiseCheck = (item: Candidate, devOnly: ReadonlySet<string>) => string | undefined

const NOISE_CHECKS: readonly NoiseCheck[] = [
  (item) =>
    item.arquivo && NON_PRODUCTION_PATH.test(item.arquivo)
      ? 'arquivo de teste, exemplo, documentação ou de terceiros'
      : undefined,
  (item) =>
    item.endpoint && STATIC_ASSET.test(item.endpoint) && (RANK.get(item.severidade) ?? 0) >= 3
      ? 'recurso estático sem dado sensível'
      : undefined,
  (item) =>
    item.cwe.includes('CWE-798') && EXAMPLE_VALUE.test(item.evidencia)
      ? 'valor com cara de exemplo ou teste'
      : undefined,
  (item, devOnly) => {
    const pkg = /^Dependência vulnerável: (\S+)/.exec(item.titulo)?.[1]
    return pkg && devOnly.has(pkg) ? 'dependência usada só em desenvolvimento' : undefined
  },
  (item) =>
    NOISY_RULES.test(item.regra)
      ? 'regra conhecida por gerar ruído; confirme só se o dado vem do usuário'
      : undefined,
  (item) =>
    item.severidade === 'info' && !item.ferramentas.includes('nmap')
      ? 'informativo sem impacto direto'
      : undefined,
]

function noiseReason(item: Candidate, devOnly: ReadonlySet<string>): string | undefined {
  for (const check of NOISE_CHECKS) {
    const reason = check(item, devOnly)
    if (reason) return reason
  }
  return undefined
}

function worst(items: readonly Candidate[]): Severity {
  return items.reduce<Severity>(
    (best, item) =>
      (RANK.get(item.severidade) ?? 4) < (RANK.get(best) ?? 4) ? item.severidade : best,
    'info',
  )
}

function merge(group: readonly Candidate[], overrides: Partial<Candidate> = {}): Candidate {
  const lead = [...group].sort(
    (a, b) => (RANK.get(a.severidade) ?? 4) - (RANK.get(b.severidade) ?? 4),
  )[0]!
  return {
    ...lead,
    severidade: worst(group),
    ferramentas: [...new Set(group.flatMap((item) => item.ferramentas))],
    cwe: [...new Set(group.flatMap((item) => item.cwe))],
    ocorrencias: group.reduce((sum, item) => sum + item.ocorrencias, 0),
    ...overrides,
  }
}

function groupBy(items: readonly Candidate[], keyOf: (item: Candidate) => string | undefined) {
  const groups = new Map<string, Candidate[]>()
  const rest: Candidate[] = []
  for (const item of items) {
    const key = keyOf(item)
    if (key === undefined) rest.push(item)
    else groups.set(key, [...(groups.get(key) ?? []), item])
  }
  return { groups: [...groups.values()], rest }
}

function mergeDependencies(items: readonly Candidate[]): Candidate[] {
  const { groups, rest } = groupBy(items, (item) =>
    item.titulo.startsWith('Dependência vulnerável:') ? item.evidencia : undefined,
  )
  const merged = groups.map((group) => {
    const ids = group
      .slice(0, 4)
      .map((item) => item.regra)
      .join(', ')
    const title = group[0]!.titulo.replace(/^Dependência vulnerável: /, '')
    return merge(group, {
      titulo: `Dependência vulnerável: ${title} (${group.length} vulnerabilidades)`,
      descricao: `Registros: ${ids}${group.length > 4 ? ' e outros' : ''}. ` + group[0]!.descricao,
      ocorrencias: group.length,
    })
  })
  return [...rest, ...merged]
}

function mergeHeaders(items: readonly Candidate[]): Candidate[] {
  const { groups, rest } = groupBy(items, (item) =>
    item.ferramentas.some((tool) => tool === 'zap' || tool === 'nuclei') &&
    item.severidade !== 'alta' &&
    item.severidade !== 'critica' &&
    HEADER_ALERT.test(item.titulo) &&
    !NOT_MISSING_HEADER.test(item.titulo)
      ? 'headers'
      : undefined,
  )
  const [group] = groups
  if (!group) return [...rest]
  const titles = [...new Set(group.map((item) => item.titulo))].slice(0, 6).join('; ')
  return [
    ...rest,
    merge(group, {
      titulo: 'Cabeçalhos de segurança ausentes ou frágeis',
      severidade: 'baixa',
      regra: 'cabecalhos-http',
      descricao: titles,
    }),
  ]
}

function mergeServices(items: readonly Candidate[]): Candidate[] {
  const { groups, rest } = groupBy(items, (item) =>
    item.ferramentas.includes('nmap') ? 'portas' : undefined,
  )
  const [group] = groups
  if (!group) return [...rest]
  const ports = group.map((item) => item.titulo.replace(/ aberta:/, ':')).join('; ')
  return [
    ...rest,
    merge(group, {
      titulo: 'Serviços de rede expostos',
      regra: 'nmap-portas',
      descricao: ports,
      evidencia: ports,
    }),
  ]
}

function mergeLocations(items: readonly Candidate[]): Candidate[] {
  const { groups, rest } = groupBy(items, (item) =>
    item.arquivo && item.linha !== undefined && !item.titulo.startsWith('Dependência')
      ? `${item.arquivo}:${Math.floor(item.linha / 3)}:${item.categoria}`
      : item.endpoint && !item.arquivo
        ? `${item.endpoint.split('?')[0]}:${item.regra}`
        : undefined,
  )
  return [...rest, ...groups.map((group) => merge(group))]
}

function order(items: Candidate[]): Candidate[] {
  return items.sort(
    (a, b) =>
      (RANK.get(a.severidade) ?? 4) - (RANK.get(b.severidade) ?? 4) ||
      b.ferramentas.length - a.ferramentas.length ||
      b.ocorrencias - a.ocorrencias ||
      a.titulo.localeCompare(b.titulo),
  )
}

/** Merge duplicates, separate noise and keep a short ranked list of candidates worth the agent's time. */
export function triage(raw: readonly Candidate[], options: TriageOptions = {}): CandidatesFile {
  const devOnly = options.devOnlyPackages ?? new Set<string>()
  const noise: Candidate[] = []
  const kept: Candidate[] = []
  for (const item of raw) {
    const reason = noiseReason(item, devOnly)
    if (reason) noise.push({ ...item, ruido: reason })
    else kept.push(item)
  }
  const merged = order(mergeLocations(mergeServices(mergeHeaders(mergeDependencies(kept)))))
  const limit = options.limit ?? 40
  const candidatos = merged
    .slice(0, limit)
    .map((item, index) => ({ ...item, id: 'C' + (index + 1) }))
  return {
    gerado_em: (options.now ?? new Date()).toISOString(),
    candidatos,
    ruido: noise.slice(0, 200).map((item, index) => ({
      ...item,
      id: 'N' + (index + 1),
      evidencia: item.evidencia.slice(0, 80),
    })),
    omitidos: Math.max(0, merged.length - limit),
  }
}

const MAX_LISTED = 34

function describe(item: Candidate): string {
  const place = item.arquivo
    ? ` ${item.arquivo}${item.linha ? ':' + item.linha : ''}`
    : item.endpoint
      ? ' ' + item.endpoint
      : ''
  const count = item.ocorrencias > 1 ? ' x' + item.ocorrencias : ''
  return `${item.id} [${item.severidade}] ${item.titulo}${place} (${item.ferramentas.join('+')}${count})`
}

function tally<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, number> {
  const counts = new Map<string, number>()
  for (const item of items) counts.set(keyOf(item), (counts.get(keyOf(item)) ?? 0) + 1)
  return counts
}

/** Compact text for the agent: counts, the ranked list and why noise was dropped. */
export function summarise(file: CandidatesFile): string {
  const counts = tally(file.candidatos, (item) => item.severidade)
  const header = severities
    .filter((severity) => counts.has(severity))
    .map((severity) => `${counts.get(severity)} ${severity}`)
  const lines = [
    `Candidatos: ${file.candidatos.length} (${header.join(', ') || 'nenhum'}), ruído descartado: ${file.ruido.length}, omitidos por limite: ${file.omitidos}`,
    ...file.candidatos.slice(0, MAX_LISTED).map(describe),
    ...(file.candidatos.length > MAX_LISTED
      ? [
          `+ ${file.candidatos.length - MAX_LISTED} candidatos de menor gravidade em candidatos.json`,
        ]
      : []),
  ]
  const reasons = tally(file.ruido, (item) => item.ruido ?? '?')
  if (reasons.size)
    lines.push('Ruído: ' + [...reasons].map(([reason, count]) => `${count} ${reason}`).join('; '))
  return lines.join('\n')
}
