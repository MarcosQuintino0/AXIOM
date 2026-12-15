import { routeScore } from './rank.js'
import type { SinkHit, SurfaceMap } from './types.js'

export interface RenderLimits {
  routes: number
  files: number
  ranges: number
}

export const defaultLimits: RenderLimits = { routes: 30, files: 12, ranges: 5 }

const MAX_BYTES = 8000
const NOT_PRIORITY =
  /(?:^|\/)(?:seeds?|fixtures?|tests?|__tests__|specs?|mocks?|migrations?|e2e|examples?|docs?|samples?)(?:\/|\.)|\.(?:test|spec)\.|seed|fixture/i

const KIND_TITLES: Readonly<Record<string, string>> = {
  sql: 'Injeção SQL',
  nosql: 'Injeção NoSQL',
  template: 'Templates (SSTI)',
  exec: 'Execução de comandos e código',
  path: 'Arquivos e caminhos',
  ssrf: 'Requisições do servidor (SSRF)',
  deserialization: 'Desserialização',
  xxe: 'XML (XXE)',
  redirect: 'Redirecionamentos',
  xss: 'HTML e XSS',
  proto: 'Poluição de protótipo',
  massassign: 'Atribuição em massa',
  regex: 'Expressões regulares',
  jwt: 'Tokens e JWT',
  'auth-flow': 'Fluxos de autenticação',
  'client-identity': 'Identidade vinda do cliente',
  'object-lookup': 'Busca de objeto por id (IDOR)',
  crypto: 'Criptografia e comparações',
  cookie: 'Cookies e sessão',
  cors: 'CORS',
  forwarded: 'Cabeçalhos de proxy',
  upload: 'Upload',
  webhook: 'Webhooks e assinaturas',
  cache: 'Cache',
  money: 'Dinheiro, saldo e quantidade',
  state: 'Máquina de estados',
  time: 'Tempo e expiração',
  limit: 'Limites e contadores',
  authz: 'Permissões',
  csv: 'Exportações',
  config: 'Configuração',
  race: 'Concorrência (corrida)',
}

function priority(path: string): boolean {
  return !NOT_PRIORITY.test(path)
}

interface Range {
  from: number
  to: number
  kinds: Set<string>
}

/** Merge sinks that sit within a few lines of each other into one range to read. */
function rangesOf(sinks: readonly SinkHit[]): Range[] {
  const sorted = [...sinks].sort((left, right) => left.line - right.line)
  const ranges: Range[] = []
  for (const sink of sorted) {
    const last = ranges.at(-1)
    if (last && sink.line - last.to <= 12) {
      last.to = sink.line + 6
      last.kinds.add(sink.kind)
    } else
      ranges.push({
        from: Math.max(1, sink.line - 4),
        to: sink.line + 8,
        kinds: new Set([sink.kind]),
      })
  }
  return ranges
}

function fileSection(map: SurfaceMap, limits: RenderLimits): string[] {
  const ranked = map.ranked.filter((item) => priority(item.file)).slice(0, limits.files)
  const lines = ['## Arquivos para ler (use offset/limit nos trechos; não leia o arquivo inteiro)']
  for (const item of ranked) {
    const own = map.sinks.filter((sink) => sink.file === item.file)
    const parts = rangesOf(own)
      .slice(0, limits.ranges)
      .map((range) => `L${range.from}-${range.to} ${[...range.kinds].join('+')}`)
    lines.push(`- ${item.file} (${item.score}): ${parts.join('; ') || item.routes + ' rotas'}`)
  }
  return lines
}

function routeSection(map: SurfaceMap, limit: number): string[] {
  const all = map.routes.filter((route) => priority(route.file))
  const open = all.filter((route) => route.auth.length === 0).length
  const sensitive = [...all]
    .filter(
      (route) =>
        route.auth.length === 0 || /[:{<]|admin|export|pay|refund|token|upload/i.test(route.path),
    )
    .sort((left, right) => routeScore(right) - routeScore(left))
    .slice(0, limit)
  const byFile = new Map<string, string[]>()
  for (const route of sensitive) {
    const mark = route.auth.length ? '' : '!'
    byFile.set(route.file, [
      ...(byFile.get(route.file) ?? []),
      `${route.method} ${route.path}${mark} :${route.line}`,
    ])
  }
  return [
    `## Rotas sensíveis (${all.length} no total, ${open} sem controle detectado; "!" = sem controle detectado; confirme no middleware global)`,
    ...[...byFile].map(([file, items]) => `- ${file}: ${items.join(', ')}`),
  ]
}

function signalLine(map: SurfaceMap): string {
  const counts = new Map<string, number>()
  for (const sink of map.sinks.filter((item) => priority(item.file)))
    counts.set(sink.kind, (counts.get(sink.kind) ?? 0) + 1)
  const text = [...counts]
    .sort((left, right) => right[1] - left[1])
    .map(([kind, count]) => `${KIND_TITLES[kind] ?? kind} ${count}`)
  return text.length ? '## Sinais por classe (total)\n' + text.join(', ') : ''
}

function extras(map: SurfaceMap): string[] {
  const lines: string[] = []
  if (map.graphql.length)
    lines.push(
      '## GraphQL (sem diretiva de acesso = "!")',
      map.graphql
        .filter((op) => priority(op.file))
        .slice(0, 25)
        .map((op) => `${op.operation}.${op.name}${op.auth.length ? '' : '!'} ${op.file}:${op.line}`)
        .join('; '),
    )
  const secrets = map.secrets.filter((hit) => priority(hit.file)).slice(0, 6)
  if (secrets.length)
    lines.push(
      '## Segredos candidatos (mascarados)',
      ...secrets.map((hit) => `- ${hit.file}:${hit.line} \`${hit.snippet.slice(0, 60)}\``),
    )
  const weak = map.dependencies.filter((dep) => !dep.lockfile || dep.risky.length)
  if (weak.length)
    lines.push(
      '## Dependências',
      ...weak.map(
        (dep) =>
          `- ${dep.file}: ${dep.lockfile ? '' : 'sem lockfile; '}${dep.risky.slice(0, 3).join(', ')}`,
      ),
    )
  const controls = Object.keys(map.controls)
  if (controls.length) lines.push('## Controles vistos (possíveis armadilhas)', controls.join(', '))
  return lines
}

function build(map: SurfaceMap, limits: RenderLimits): string {
  const languages = Object.entries(map.languages)
    .map(([name, count]) => `${name}:${count}`)
    .join(' ')
  return (
    [
      `# Mapa da superfície — ${map.files} arquivos (${languages})${map.truncated ? ' [limitado pelo teto de arquivos]' : ''}`,
      ...fileSection(map, limits),
      ...routeSection(map, limits.routes),
      signalLine(map),
      ...extras(map),
    ]
      .filter(Boolean)
      .join('\n') + '\n'
  )
}

/** Render the map as Markdown of at most 8 KB: files with line ranges, sensitive routes, signals. */
export function renderSurface(map: SurfaceMap, limits: RenderLimits = defaultLimits): string {
  let current = limits
  let text = build(map, current)
  while (Buffer.byteLength(text) > MAX_BYTES && current.files > 3) {
    current = {
      files: current.files - 1,
      routes: Math.max(5, current.routes - 3),
      ranges: Math.max(2, current.ranges - (current.files % 3 === 0 ? 1 : 0)),
    }
    text = build(map, current)
  }
  return text
}
