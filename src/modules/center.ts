import { port } from '../core/server.js'
import type { Mission, RunState, RunContext, JsonObject } from '../core/types.js'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { digest, read, requireThat as check, writeArtifact } from '../core/store.js'
import { policy } from '../core/policy.js'
import { safeRelative, scopedPath, safeLabel } from '../context/safety.js'
import { cost } from './metrics.js'
import { dashboard } from './dashboard.js'
import { pulse } from './team.js'

const escape = (v: unknown) =>
  String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const number = (n: number | null | undefined) =>
  n == null ? '—' : n.toLocaleString('pt-BR', { maximumFractionDigits: 5 })
const text = (v: unknown) => escape(safeLabel(v, 300))
async function load(root: string, relative: string) {
  const path = safeRelative(relative, { dot: true })
  check(path, 'Caminho inválido')
  const open = async <T>(name: string) =>
    read<T>(await scopedPath(root, (path === '.' ? '' : path + '/') + name))
  const mission = await open<Mission>('mission.json')
  const state = await open<RunState>('.qa/state.json')
  policy(mission)
  check(digest(JSON.stringify(mission)) === state.missionHash, 'Missão alterada')
  const dir = await scopedPath(root, (path === '.' ? '' : path + '/') + '.qa')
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

function row(ctx: RunContext, url: string) {
  const { state: s, mission: m } = ctx
  const metric = cost(ctx)
  const { active, available, stopReason } = pulse(ctx)
  const risk = available[0]
  const agents = active.map((a: JsonObject) => text(a.role) + ' · ' + text(a.agent)).join(', ')
  const flags = [
    !s.closed ? 'ativa' : 'encerrada',
    metric.errors ? 'erros' : '',
    metric.pending ? 'revisão' : '',
  ].join(' ')
  const progress = metric.risks
    ? '<progress aria-label="Riscos verificados" max="' +
      metric.risks +
      '" value="' +
      metric.checked +
      '"></progress>'
    : ''
  const title = text(m.project ?? m.ticket?.id ?? 'Investigação')
  const x = s.exploration
  return {
    metric,
    open: !s.closed,
    html:
      '<article data-flags="' +
      flags +
      '"><div class="line"><span>' +
      title +
      ' · ' +
      text(m.version) +
      '</span><b class="' +
      (s.closed ? 'done' : 'active') +
      '">' +
      (s.closed ? 'Encerrada' : 'Em andamento') +
      '</b></div>' +
      '<h2><a href="' +
      escape(url) +
      '">' +
      text(m.prompt) +
      '</a></h2>' +
      '<div class="line"><span>' +
      metric.experiments +
      ' experimentos · ' +
      metric.errors +
      ' erros técnicos</span><span>' +
      metric.checked +
      ' de ' +
      metric.risks +
      ' riscos</span></div>' +
      progress +
      '<p>' +
      metric.confirmed +
      ' confirmados · ' +
      metric.refuted +
      ' refutados · ' +
      metric.pending +
      ' a revisar</p>' +
      '<p>' +
      number(metric.tokens?.total) +
      ' tokens · ' +
      number(metric.tokensPerIssue) +
      ' por problema confirmado · ' +
      Math.floor(metric.elapsedMs / 60000) +
      ' min</p>' +
      (metric.amount === null
        ? ''
        : '<p>' +
          text(metric.currency) +
          ' ' +
          number(metric.amount) +
          ' estimados · ' +
          number(metric.costPerIssue) +
          ' por problema</p>') +
      (agents && !s.closed ? '<p>Equipe ativa · ' + agents + '</p>' : '') +
      (!s.closed
        ? '<p>Próxima decisão · ' + text(risk?.title ?? stopReason ?? 'Planejar riscos') + '</p>'
        : '') +
      (x
        ? '<p>Exploração · ' +
          escape(x.attempts) +
          ' tentativas · ' +
          escape(x.reproduced) +
          ' divergências reproduzidas</p>'
        : '') +
      (s.comparisons?.length
        ? '<p>Comparação mais recente · ' + text(s.comparisons.at(-1).status) + '</p>'
        : '') +
      '</article>',
  }
}

async function render(root: string, paths: string[], route?: string) {
  const rows = []
  const seen = new Set()
  for (const [i, relative] of paths.entries()) {
    try {
      const ctx = await load(root, relative)
      if (seen.has(ctx.state.id)) continue
      const url = route
        ? route + '/' + i
        : relative.split('/').map(encodeURIComponent).join('/') + '/.qa/dashboard.html'
      const data = row(ctx, url)
      if (!route) writeArtifact(join(ctx.dir, 'dashboard.html'), dashboard(ctx))
      seen.add(ctx.state.id)
      rows.push(data)
    } catch {
      rows.push({
        html:
          '<article data-flags="erros"><h2>Sessão ' +
          (i + 1) +
          ' indisponível</h2><p>Confira arquivos, versão da missão e integridade das evidências.</p></article>',
      })
    }
  }
  const valid = rows.filter((x) => 'metric' in x)
  const sum = (k: 'confirmed' | 'pending') => valid.reduce((n, x) => n + x.metric[k], 0)
  const measured = valid.filter((x) => x.metric.tokens)
  const tokens = measured.reduce((n, x) => n + (x.metric.tokens?.total ?? 0), 0)
  const card = (n: number | null | undefined, label: string) =>
    '<div><strong>' + number(n) + '</strong>' + label + '</div>'
  return (
    '<header><div class="line"><b>QA INTELLIGENCE</b><span>' +
    (route ? 'Ao vivo · atualização em 8 s' : 'Registro local') +
    ' · ' +
    new Date().toLocaleString('pt-BR') +
    '</span></div>' +
    '<h1>Central de investigações</h1><div class="totals">' +
    card(valid.filter((x) => x.open).length, 'Em andamento') +
    card(sum('confirmed'), 'Relatos confirmados') +
    card(sum('pending'), 'A revisar') +
    card(
      measured.length ? tokens : null,
      'Tokens · ' + measured.length + '/' + valid.length + ' sessões medidas',
    ) +
    '</div></header>' +
    '<section>' +
    rows.map((x) => x.html).join('') +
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

/** Render authorized local sessions as a snapshot or serve live updates until the caller closes the server. */
export async function center(root: string, config: JsonObject) {
  const { sessions, live = false } = config
  check(
    Array.isArray(sessions) &&
      sessions.length > 0 &&
      sessions.length <= 200 &&
      sessions.every((p) => safeRelative(p, { dot: true }) === p),
    'Liste até 200 pastas relativas autorizadas',
  )
  if (!live) {
    const path = join(root, 'qa-center.html')
    writeArtifact(path, document(await render(root, sessions), false))
    return { path }
  }
  const route = '/' + randomBytes(24).toString('hex')
  const server = createServer(async (req, res) => {
    const origin = '127.0.0.1:' + port(server)
    if (req.method !== 'GET' || req.headers.host !== origin) return void res.writeHead(404).end()
    const index = sessions.findIndex((_, i) => req.url === route + '/' + i)
    try {
      let page
      if (index >= 0) page = dashboard(await load(root, sessions[index]!), true)
      else if (req.url === route) page = document(await render(root, sessions, route), true)
      else if (req.url === route + '/list') page = await render(root, sessions, route)
      else return void res.writeHead(404).end()
      res
        .writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
          'Content-Security-Policy':
            "default-src 'none'; connect-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
        })
        .end(page)
    } catch {
      res.writeHead(409).end('Sessão indisponível')
    }
  })
  await new Promise<void>((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok))
  return { server, url: 'http://127.0.0.1:' + port(server) + route }
}
