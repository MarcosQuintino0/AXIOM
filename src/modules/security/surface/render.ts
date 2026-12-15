import type { SinkHit, SurfaceMap } from './types.js'

export interface RenderLimits {
  routes: number
  perKind: number
  files: number
}

export const defaultLimits: RenderLimits = { routes: 70, perKind: 6, files: 15 }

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

function groupByKind(sinks: readonly SinkHit[]) {
  const groups = new Map<string, SinkHit[]>()
  for (const sink of sinks) groups.set(sink.kind, [...(groups.get(sink.kind) ?? []), sink])
  return [...groups.entries()].sort(
    ([, left], [, right]) =>
      right.reduce((sum, hit) => sum + hit.weight, 0) -
      left.reduce((sum, hit) => sum + hit.weight, 0),
  )
}

function routeSection(map: SurfaceMap, limit: number): string[] {
  const shown = map.routes.slice(0, limit)
  const open = map.routes.filter((route) => route.auth.length === 0).length
  return [
    `## Rotas (${map.routes.length} no total, ${open} sem controle de acesso detectado; ${shown.length} de maior risco abaixo)`,
    '`!` = nenhum controle de acesso detectado no código da rota. Confirme lendo o handler e o middleware global.',
    ...shown.map(
      (route) =>
        `${route.auth.length ? '·' : '!'} ${route.method} ${route.path} — ${route.file}:${route.line} ${route.handler}` +
        (route.auth.length ? ' [' + route.auth.join(', ') + ']' : ''),
    ),
  ]
}

function sinkSection(map: SurfaceMap, perKind: number): string[] {
  const lines = [
    '## Pontos sensíveis por classe (apenas candidatos; cada um exige leitura e teste)',
  ]
  for (const [kind, hits] of groupByKind(map.sinks)) {
    lines.push(`### ${KIND_TITLES[kind] ?? kind} (${hits.length})`)
    const top = [...hits].sort((left, right) => right.weight - left.weight).slice(0, perKind)
    lines.push(...top.map((hit) => `- ${hit.file}:${hit.line} — ${hit.label}: \`${hit.snippet}\``))
  }
  return lines
}

function dependencySection(map: SurfaceMap): string[] {
  if (!map.dependencies.length) return []
  return [
    '## Dependências',
    ...map.dependencies.map(
      (dep) =>
        `- ${dep.file} (${dep.ecosystem}): ${dep.direct} diretas, ${dep.dev} de desenvolvimento, ` +
        (dep.lockfile ? 'com lockfile' : 'SEM lockfile') +
        (dep.risky.length ? '; atenção: ' + dep.risky.join(', ') : ''),
    ),
  ]
}

/** Render the map as compact Markdown for an agent: ranked, bounded and free of secrets. */
export function renderSurface(map: SurfaceMap, limits: RenderLimits = defaultLimits): string {
  const languages = Object.entries(map.languages)
    .map(([name, count]) => `${name}:${count}`)
    .join(' ')
  const lines = [
    `# Mapa da superfície de ataque — ${map.files} arquivos (${languages}) em ${map.elapsedMs} ms`,
    ...(map.truncated
      ? ['Aviso: a leitura foi limitada pelo teto de arquivos; indique pastas menores.']
      : []),
    '## Arquivos prioritários (leia primeiro)',
    ...map.ranked
      .slice(0, limits.files)
      .map(
        (item, index) =>
          `${index + 1}. ${item.file} — ${item.score} pts, ${item.routes} rotas; ${item.kinds.join(', ') || 'sem sinais'}`,
      ),
    ...routeSection(map, limits.routes),
  ]
  if (map.graphql.length)
    lines.push(
      '## GraphQL',
      ...map.graphql
        .slice(0, 60)
        .map(
          (op) =>
            `- ${op.operation}.${op.name}(${op.args}) — ${op.file}:${op.line} ${op.source}${op.auth.length ? ' ' + op.auth.join(' ') : ' [sem diretiva de acesso]'}`,
        ),
    )
  lines.push(...sinkSection(map, limits.perKind))
  if (map.secrets.length)
    lines.push(
      '## Segredos candidatos (valores mascarados)',
      ...map.secrets.slice(0, 15).map((hit) => `- ${hit.file}:${hit.line} — \`${hit.snippet}\``),
    )
  lines.push(...dependencySection(map))
  const controls = Object.entries(map.controls)
  if (controls.length)
    lines.push(
      '## Controles de proteção vistos (possíveis armadilhas: confirme antes de reportar)',
      controls.map(([name, count]) => `${name} (${count})`).join('; '),
    )
  return lines.join('\n') + '\n'
}
