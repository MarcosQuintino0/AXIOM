import { randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { join } from 'node:path'

import { safeLabel, safeRelative, scopedPath } from '../context/safety.js'
import { isRecord } from '../contracts/planning.js'
import { writeArtifact } from '../core/persistence/artifacts.js'
import { read } from '../core/persistence/json.js'
import { policy } from '../core/policy.js'
import { port } from '../core/server.js'
import { requireThat as check } from '../core/shared/assertions.js'
import { digest } from '../core/shared/hash.js'
import type { Mission, RunContext, RunState } from '../core/types.js'
import { dashboard, snapshot } from './dashboard.js'
import { escapeHtml } from './dashboard/html.js'
import { cost } from './metrics.js'
import { pulse } from './team.js'

type SessionMetrics = ReturnType<typeof cost>
type CenterLive = Awaited<ReturnType<typeof serveCenter>> & { path?: never }
type CenterSnapshot = { path: string; url?: never; server?: never }

type SessionRow = { html: string; metric: SessionMetrics; open: boolean } | { html: string }

const maxSessions = 200
const formatNumber = (value: number | null | undefined) =>
  value == null ? '—' : value.toLocaleString('pt-BR', { maximumFractionDigits: 5 })
const text = (value: unknown) => escapeHtml(safeLabel(value, 300))

async function load(root: string, relative: string): Promise<RunContext> {
  const path = safeRelative(relative, { dot: true })
  check(path, 'Caminho inválido')
  const prefix = path === '.' ? '' : path + '/'
  const mission = read<Mission>(await scopedPath(root, prefix + 'mission.json'))
  const state = read<RunState>(await scopedPath(root, prefix + '.qa/state.json'))
  policy(mission)
  check(digest(JSON.stringify(mission)) === state.missionHash, 'Missão alterada')
  const dir = await scopedPath(root, prefix + '.qa')
  return {
    mission,
    state,
    dir,
    root: join(root, path),
    flush() {
      throw new Error('Read-only session')
    },
  }
}

function sessionActivity({ state }: RunContext, board: ReturnType<typeof pulse>): string {
  const { closed, exploration, comparisons } = state
  const agents = board.active
    .map((assignment) => text(assignment.role) + ' · ' + text(assignment.agent))
    .join(', ')
  const next = board.available[0]?.title ?? board.stopReason ?? 'Planejar riscos'
  return [
    agents && !closed ? `<p>Equipe ativa · ${agents}</p>` : '',
    !closed ? `<p>Próxima decisão · ${text(next)}</p>` : '',
    exploration
      ? `<p>Exploração · ${escapeHtml(exploration.attempts)} tentativas · ${escapeHtml(exploration.reproduced)} divergências reproduzidas</p>`
      : '',
    comparisons?.length
      ? `<p>Comparação mais recente · ${text(comparisons.at(-1)?.status)}</p>`
      : '',
  ].join('')
}

function row(context: RunContext, url: string): SessionRow {
  const { state, mission } = context
  const metric = cost(context)
  const board = pulse(context)
  const flags = [
    !state.closed ? 'ativa' : 'encerrada',
    metric.errors ? 'erros' : '',
    metric.pending ? 'revisão' : '',
  ].join(' ')
  const progress = metric.risks
    ? `<progress aria-label="Riscos verificados" max="${metric.risks}" value="${metric.checked}"></progress>`
    : ''
  const title = text(mission.project ?? mission.ticket?.id ?? 'Investigação')
  const statusClass = state.closed ? 'done' : 'active'
  const status = state.closed ? 'Encerrada' : 'Em andamento'
  return {
    metric,
    open: !state.closed,
    html: [
      `<article data-flags="${flags}"><div class="line"><span>${title} · ${text(mission.version)}</span><b class="${statusClass}">${status}</b></div>`,
      `<h2><a href="${escapeHtml(url)}">${text(mission.prompt)}</a></h2>`,
      `<div class="line"><span>${metric.experiments} experimentos · ${metric.errors} erros técnicos</span><span>${metric.checked} de ${metric.risks} riscos</span></div>`,
      progress,
      `<p>${metric.confirmed} confirmados · ${metric.refuted} refutados · ${metric.pending} a revisar</p>`,
      `<p>${formatNumber(metric.tokens?.total)} tokens · ${formatNumber(metric.tokensPerIssue)} por problema confirmado · ${Math.floor(metric.elapsedMs / 60000)} min</p>`,
      metric.amount === null
        ? ''
        : `<p>${text(metric.currency)} ${formatNumber(metric.amount)} estimados · ${formatNumber(metric.costPerIssue)} por problema</p>`,
      sessionActivity(context, board),
      '</article>',
    ].join(''),
  }
}

async function sessionRows(root: string, paths: string[], route?: string): Promise<SessionRow[]> {
  const rows: SessionRow[] = []
  const seen = new Set<string>()
  for (const [index, relative] of paths.entries()) {
    try {
      const context = await load(root, relative)
      if (seen.has(context.state.id)) continue
      const url = route
        ? route + '/' + index
        : relative.split('/').map(encodeURIComponent).join('/') + '/.qa/dashboard.html'
      const data = row(context, url)
      if (!route) snapshot(context)
      seen.add(context.state.id)
      rows.push(data)
    } catch {
      rows.push({
        html: `<article data-flags="erros"><h2>Sessão ${index + 1} indisponível</h2><p>Confira arquivos, versão da missão e integridade das evidências.</p></article>`,
      })
    }
  }
  return rows
}

function totalsHeader(rows: readonly SessionRow[], live: boolean): string {
  const valid = rows.filter((item) => 'metric' in item)
  const sum = (key: 'confirmed' | 'pending') =>
    valid.reduce((total, item) => total + item.metric[key], 0)
  const measured = valid.filter((item) => item.metric.tokens)
  const tokens = measured.reduce((total, item) => total + (item.metric.tokens?.total ?? 0), 0)
  const card = (value: number | null, label: string) =>
    `<div><strong>${formatNumber(value)}</strong>${label}</div>`
  const source = live ? 'Ao vivo · atualização em 8 s' : 'Registro local'
  return [
    `<header><div class="line"><b>QA INTELLIGENCE</b><span>${source} · ${new Date().toLocaleString('pt-BR')}</span></div>`,
    '<h1>Central de investigações</h1><div class="totals">',
    card(valid.filter((item) => item.open).length, 'Em andamento'),
    card(sum('confirmed'), 'Relatos confirmados'),
    card(sum('pending'), 'A revisar'),
    card(
      measured.length ? tokens : null,
      'Tokens · ' + measured.length + '/' + valid.length + ' sessões medidas',
    ),
    '</div></header>',
  ].join('')
}

async function render(root: string, paths: string[], route?: string): Promise<string> {
  const rows = await sessionRows(root, paths, route)
  return (
    totalsHeader(rows, Boolean(route)) +
    '<section>' +
    rows.map((item) => item.html).join('') +
    '</section>'
  )
}

function document(fragment: string, live: boolean) {
  return (
    '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>QA Intelligence · Central</title><style>' +
    '*{box-sizing:border-box}body{color:#f4f5ff;background:#091522;font:16px/1.5 system-ui;margin:0}main{max-width:1160px;padding:clamp(16px,4vw,52px);margin:auto}h1{font-size:clamp(30px,5vw,54px);letter-spacing:-.045em;line-height:1.05}h2{font-size:1.3rem}a{color:inherit;text-decoration-thickness:1px;text-underline-offset:5px}.line,nav{display:flex;gap:12px;justify-content:space-between;flex-wrap:wrap}.line,p,small{color:#c2cee1}.line b,a:hover,.active{color:#77e4cc}.line b.done{color:#b5ccff}progress{width:100%;height:9px;accent-color:#77e4cc}.totals,section{display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr))}section{grid-template-columns:repeat(auto-fill,minmax(min(100%,380px),1fr));margin:25px 0}article,.totals div{background:#14253b;padding:22px;border:1px solid #294159;border-radius:16px;overflow-wrap:anywhere}strong{display:block;font-size:1.75rem}nav{justify-content:start;margin-bottom:28px}input,select{min-width:0;max-width:100%;background:#14253b;color:white;outline-offset:4px;border:1px solid #57718e;border-radius:8px;padding:10px;font:inherit}input{flex:1}button:focus-visible,a:focus-visible{outline:3px solid #ffc680}small{display:block;margin:16px 0}</style>' +
    '<main><nav><input type="search" aria-label="Buscar missão" placeholder="Buscar projeto ou missão"><select aria-label="Filtrar sessões"><option value="">Todas as sessões</option><option value="ativa">Em andamento</option><option value="encerrada">Encerradas</option><option value="revisão">A revisar</option><option value="erros">Com erro técnico</option></select></nav><div id="content">' +
    fragment +
    '</div><small role="status"></small></main>' +
    '<script>const q=document.querySelector("input"),filter=document.querySelector("select"),note=document.querySelector("small"),content=document.querySelector("#content");function update(){let count=0;for(const el of document.querySelectorAll("article")){el.hidden=!el.dataset.flags.includes(filter.value)||!el.textContent.toLowerCase().includes(q.value.toLowerCase());if(!el.hidden)count++}note.textContent=count+" sessões visíveis. Os totais abrangem todas as sessões disponíveis. Cache incluído."}q.oninput=filter.onchange=update;update();' +
    (live
      ? 'let busy=false;setInterval(async()=>{if(busy)return;busy=true;try{const r=await fetch(location.pathname+"/list");if(!r.ok)throw Error();content.innerHTML=await r.text();update()}catch{note.textContent="Atualização indisponível. Exibindo a última leitura."}finally{busy=false}},8000)'
      : '') +
    '</script></html>'
  )
}

function sessionPath(value: unknown): value is string {
  return typeof value === 'string' && safeRelative(value, { dot: true }) === value
}

function readCenterConfig(config: unknown) {
  check(isRecord(config), 'Liste até 200 pastas relativas autorizadas')
  const { sessions, live = false } = config
  check(
    Array.isArray(sessions) &&
      sessions.length > 0 &&
      sessions.length <= maxSessions &&
      sessions.every(sessionPath),
    'Liste até 200 pastas relativas autorizadas',
  )
  return { sessions, live }
}

async function livePage(root: string, sessions: string[], route: string, url?: string) {
  const index = sessions.findIndex((_, position) => url === route + '/' + position)
  const session = sessions[index]
  if (session) return dashboard(await load(root, session), true)
  if (url === route) return document(await render(root, sessions, route), true)
  if (url === route + '/list') return render(root, sessions, route)
  return undefined
}

async function serveCenter(root: string, sessions: string[]) {
  const route = '/' + randomBytes(24).toString('hex')
  const server = createServer((request, response) => {
    void respond(request, response)
  })
  async function respond(request: IncomingMessage, response: ServerResponse) {
    const origin = '127.0.0.1:' + port(server)
    if (request.method !== 'GET' || request.headers.host !== origin)
      return void response.writeHead(404).end()
    try {
      const page = await livePage(root, sessions, route, request.url)
      if (page === undefined) return void response.writeHead(404).end()
      response
        .writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
          'Content-Security-Policy':
            "default-src 'none'; connect-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
        })
        .end(page)
    } catch {
      response.writeHead(409).end('Sessão indisponível')
    }
  }
  await new Promise<void>((resolve, reject) =>
    server.once('error', reject).listen(0, '127.0.0.1', resolve),
  )
  return { server, url: 'http://127.0.0.1:' + port(server) + route }
}

/** Serve live updates until the caller closes the server. */
export function center(root: string, input: { sessions: string[]; live: true }): Promise<CenterLive>
/** Render the local session index and its dashboard snapshots. */
export function center(
  root: string,
  input: { sessions: string[]; live?: false },
): Promise<CenterSnapshot>
/** Accept CLI input and validate the session paths before loading any mission. */
export function center(root: string, input: unknown): Promise<CenterSnapshot | CenterLive>
export async function center(root: string, input: unknown): Promise<CenterSnapshot | CenterLive> {
  const { sessions, live } = readCenterConfig(input)
  if (live) return serveCenter(root, sessions)
  const path = join(root, 'qa-center.html')
  writeArtifact(path, document(await render(root, sessions), false))
  return { path }
}
