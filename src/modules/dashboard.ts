import { port } from '../core/server.js'
import type { Mission, RunState, RunContext, JsonObject } from '../core/types.js'
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { digest, read, requireThat as check, writeArtifact } from '../core/store.js'
import { redact } from '../context/safety.js'
import { schedule, allRuns } from './planning.js'
import { policy } from './investigation.js'
import { cost } from './metrics.js'
import { pulse } from './team.js'

const h = (v: unknown) =>
  redact(String(v ?? ''))
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const number = (n: number) => n.toLocaleString('pt-BR')
const statuses: Record<string, string> = {
  open: 'Pendente',
  observed: 'Sem asserção',
  checked: 'Verificado na amostra',
  blocked: 'Bloqueado',
  divergence: 'Divergência',
  repeated: 'Recorrente',
  passed: 'Passou',
  failed: 'Falhou',
  error: 'Erro técnico',
  interrupted: 'Em curso ou interrompido',
  confirmed: 'Confirmado',
  refuted: 'Refutado',
  inconclusive: 'Inconclusivo',
}
const tag = (x: string) => '<span class="tag ' + h(x) + '">' + h(statuses[x] ?? x) + '</span>'
const bar = (used: number, max: number) =>
  '<progress value="' + used + '" max="' + max + '"></progress>'
const label = (x: unknown, y: unknown) =>
  '<article><b>' + h(x) + '</b><div>' + h(y) + '</div></article>'
const time = (ms: number) => Math.floor(ms / 60000) + ' min ' + Math.floor((ms / 1000) % 60) + ' s'
export function dashboard(ctx: RunContext, live = false) {
  const { state: s, mission: m, dir } = ctx
  const { cases, next, lanes, left } = schedule(ctx)
  const limit = policy(m)
  const reviews = existsSync(join(dir, 'reviews.json')) ? read(join(dir, 'reviews.json')) : []
  const report = join(dir, 'report.json')
  if (s.closed) check(digest(readFileSync(report)) === s.reportHash, 'Relatório alterado')
  const end = s.closed ? Date.parse(s.closed) : Date.now()
  const findings = s.closed ? read(report).findings : []
  const analysis = s.analysis
  const actions = limit.maxSteps - left.steps
  const total = allRuns(s).length
  const err = allRuns(s).filter((r) => r.status === 'error').length
  const tested = cases.filter((c: JsonObject) =>
    ['checked', 'divergence', 'repeated'].includes(c.status),
  ).length
  const output = [
    '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>QA Intelligence · Painel local</title>',
    live ? '<meta http-equiv="refresh" content="8">' : '',
    '<style>body{font:1rem/1.55 system-ui,sans-serif;color:#f4f7ff;background:#0a101c;max-width:1040px;margin:auto;padding:4vw;overflow-wrap:anywhere}header,summary,.line{display:flex;justify-content:space-between;gap:12px;align-items:center;flex-wrap:wrap}header{color:#76ead1;font-weight:700;border-bottom:1px solid #354358;padding-bottom:20px}h1{font-size:clamp(1.65rem,4vw,2.55rem);line-height:1.18;letter-spacing:-.04em}section{margin-top:30px}article,.box{background:#131e2f;padding:18px;border-radius:14px;border:1px solid #2a3b54}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(185px,100%),1fr));gap:13px}article b{font-size:1.55rem;color:#83e8cd}p,small,article div{color:#bdcde2}summary{cursor:pointer;font-weight:600}details{padding:14px 0;border-top:1px solid #314159}progress{width:100%;accent-color:#62e8cb;height:10px}.tag{font-size:.89rem;background:#213858;color:#c7e3ff;border-radius:9px;padding:4px 10px}.passed,.confirmed,.checked{color:#7cf4c9;background:#153c38}.failed,.repeated,.divergence{color:#ffcb95;background:#493421}.error,.blocked{color:#ffb4c3;background:#572339}a{color:#88ceff}summary span:first-child{flex:1;min-width:160px}h2{letter-spacing:-.03em;margin:22px 0 10px}small{font-size:.9rem}p{margin:9px 0}</style>',
    '<header>QA Intelligence <span>' +
      (s.closed
        ? 'Investigação encerrada'
        : live
          ? 'Em acompanhamento'
          : 'Registro da investigação') +
      (live ? ' · atualização a cada 8 s' : '') +
      '</span></header>',
    '<main><h1>' +
      h(m.prompt) +
      '</h1><p>' +
      h(m.version) +
      ' · ' +
      time(end - Date.parse(s.opened)) +
      ' · ' +
      (m.mode === 'ticket' ? 'Chamado' : 'Exploração') +
      '</p>',
    '<section class="grid">' +
      label(total, 'Experimentos') +
      label(err, 'Erros técnicos') +
      label(findings.length, 'Relatos enviados à revisão') +
      label(left.usage ? number(left.usage.total) : 'Sem medição', 'Tokens informados') +
      '</section>',
    '<section class="box"><h2>Orçamento da missão</h2><div>Planos · ' +
      total +
      ' de ' +
      limit.maxRuns +
      '</div>' +
      bar(total, limit.maxRuns) +
      '<div>Passos planejados · ' +
      actions +
      ' de ' +
      limit.maxSteps +
      '</div>' +
      bar(actions, limit.maxSteps),
    left.usage
      ? '<p>' +
        number(left.usage.cached) +
        ' tokens em cache · ' +
        number(left.usage.uncachedAndOutput) +
        ' de entrada nova e saída</p>'
      : '',
    left.tokens !== null
      ? '<p>' + number(left.tokens) + ' tokens restantes no último registro</p>'
      : '',
    '</section>',
  ]
  const stats = cost(ctx)
  const board = pulse(ctx)
  if (s.jobs?.length || stats.tokens) {
    output.push(
      '<section><h2>Equipe e eficiência</h2><p>' +
        stats.duplicatesAvoided +
        ' repetições evitadas · ' +
        board.active.length +
        ' atribuições ativas</p>',
    )
    if (stats.tokensPerIssue != null)
      output.push(
        '<p>' + number(Math.round(stats.tokensPerIssue)) + ' tokens por problema confirmado</p>',
      )
    if (stats.amount != null)
      output.push(
        '<p>Custo estimado · ' + h(stats.currency) + ' ' + h(stats.amount.toFixed(5)) + '</p>',
      )
    if (stats.unmeasuredAgents.length)
      output.push(
        '<p>Telemetria incompleta · ' + stats.unmeasuredAgents.length + ' agentes sem medição</p>',
      )
    for (const t of s.jobs ?? [])
      output.push(
        '<details><summary>' +
          h(t.id) +
          ' · ' +
          h(t.role) +
          ' · ' +
          h(t.risk) +
          ' · ' +
          h(t.status) +
          '</summary><p>' +
          h(t.agent) +
          ' · ' +
          h(t.model) +
          ' · ' +
          h(t.effort) +
          '</p><p>' +
          h(t.reason) +
          ' · ' +
          h(t.note) +
          ' ' +
          h(t.run) +
          '</p></details>',
      )
    output.push('</section>')
  }
  if (s.intelligence || s.exploration || s.comparisons || s.improvement) {
    output.push('<section><h2>Análises e decisões</h2>')
    for (const [cmd, g] of Object.entries<JsonObject>(s.intelligence ?? {})) {
      output.push(
        '<p>' +
          h(cmd) +
          ' · ' +
          h(g.nodes) +
          ' itens · ' +
          h(g.edges) +
          ' relações · ' +
          h(g.contradictions) +
          ' contradições · ' +
          h(g.gaps) +
          ' lacunas</p>',
      )
      if (g.stale) output.push('<p>Revisão anterior. Gere a análise novamente.</p>')
      if (g.risks != null) output.push('<p>' + h(g.risks) + ' riscos estimados</p>')
      if (g.candidates != null)
        output.push('<p>' + h(g.candidates) + ' possíveis origens para revisar</p>')
      if (!live && /^intelligence-(graph|predict|diagnose)\.json$/.test(g.artifact))
        output.push('<a href="' + h(g.artifact) + '">Consultar análise</a>')
    }
    const x = s.exploration
    if (x)
      output.push(
        '<p>Exploração · ' +
          h(x.attempts) +
          ' tentativas · ' +
          h(x.reproduced) +
          ' divergências reproduzidas</p>',
        live ? '' : '<a href="exploration.json">Ver decisões e alternativas</a>',
      )
    for (const c of s.comparisons ?? [])
      output.push(
        '<p>' +
          h(c.id) +
          ' · ' +
          h(c.baseline?.version) +
          ' → ' +
          h(c.candidate?.version) +
          ' · ' +
          h(c.status) +
          '</p>',
      )
    if (s.improvement)
      output.push(
        '<p>Aprendizado · ' +
          h(s.improvement.count) +
          ' registros · ' +
          h(s.improvement.status) +
          '</p>',
      )
    output.push('</section>')
  }
  if (analysis)
    output.push(
      '<section><h2>Impacto das mudanças</h2><p>' +
        analysis.changes.length +
        ' arquivos alterados · ' +
        analysis.risks.length +
        ' riscos · ' +
        analysis.gaps.length +
        ' lacunas</p>',
      ...analysis.changes.map(
        (c: JsonObject) =>
          '<p>' + h(c.repository) + ' · ' + h(c.source) + ' (' + h(c.status) + ')</p>',
      ),
      ...analysis.risks.map(
        (r: JsonObject) =>
          '<details><summary><span>' +
          h(r.title) +
          '</span>' +
          h(
            ({ high: 'Alta', medium: 'Média', low: 'Baixa' } as Record<string, string>)[r.priority],
          ) +
          '</summary><p>' +
          h(
            analysis.changes
              .filter((c: JsonObject) => r.changes.includes(c.id))
              .map((c: JsonObject) => c.source)
              .join(', '),
          ) +
          '</p></details>',
      ),
      !live ? '<a href="impact.json">Consultar mapa e indícios técnicos</a>' : '',
      '</section>',
    )
  output.push(
    '<section><h2>Riscos investigados</h2>',
    cases.length
      ? '<p>' +
          tested +
          ' de ' +
          cases.length +
          ' riscos com verificação. Uma amostra não garante cobertura completa.</p>'
      : '<p>Nenhum risco formalizado nesta sessão.</p>',
  )
  if (next)
    output.push(
      '<article>Próximo risco sugerido · ' +
        h(next.title) +
        '<p>' +
        h(next.action) +
        ' · ' +
        lanes.length +
        ' frente(s) sugerida(s)</p></article>',
    )
  if (s.omitted?.criteria || s.omitted?.impact)
    output.push(
      '<p>Fora do planejamento automático · ' +
        h(s.omitted.criteria) +
        ' critérios e ' +
        h(s.omitted.impact) +
        ' riscos de impacto. Revise o recorte manualmente.</p>',
    )
  for (const c of cases)
    output.push(
      '<details><summary><span>' +
        h(c.id) +
        ' · ' +
        h(c.title) +
        '</span>' +
        tag(c.status) +
        '</summary><p>' +
        h(c.reason) +
        '</p><p>' +
        h(c.source) +
        ' · ' +
        h(c.area) +
        ' · ' +
        h(c.runs.join(', ')) +
        '</p></details>',
    )
  output.push('</section><section><h2>Experimentos e evidências</h2>')
  for (const r of [...s.runs].reverse()) {
    const planFile = join(dir, r.id, 'plan.json')
    const plan = digest(readFileSync(planFile)) === r.planHash ? read(planFile) : {}
    const result = join(dir, r.id, 'result.json')
    const intact =
      r.resultHash && existsSync(result) && digest(readFileSync(result)) === r.resultHash
    const page = join(dir, r.id, 'screenshot.png')
    output.push(
      '<details><summary><span>' +
        h(r.id) +
        ' · ' +
        h(r.statement ?? 'Observação inicial') +
        '</span>' +
        tag(r.status) +
        '</summary>',
      '<p>Esperado · ' +
        h(plan.expected) +
        '</p><p>Regra · ' +
        h(plan.source) +
        '</p><p>Alternativa · ' +
        h(plan.alternative) +
        '</p>',
      '<small>' +
        r.steps +
        ' passos previstos · ' +
        (r.replayOf ? 'repetição de ' + h(r.replayOf) : h(r.risks?.join(', '))) +
        '</small>',
      intact
        ? '<p>' + h(read(result).error?.message ?? 'Resultado registrado') + '</p>'
        : '<p>Resultado ausente ou alterado</p>',
      !live && intact
        ? '<a href="' +
            r.id +
            '/result.json">Observações</a> ' +
            (existsSync(page) ? ' · <a href="' + r.id + '/screenshot.png">Captura</a>' : '')
        : '',
      '</details>',
    )
  }
  output.push('</section><section><h2>Revisão</h2>')
  for (const f of findings) {
    const current = reviews.findLast(
      (v: JsonObject) => v.finding === f.id && v.reportHash === s.reportHash,
    )
    const path = join(dir, 'bugs', f.id, 'bug.json')
    const bug = current?.verdict === 'confirmed' && existsSync(path) ? read(path) : null
    const retest = bug?.history.findLast((v: JsonObject) => v.action === 'retest')
    const state = (
      {
        fixed: 'Correção verificada',
        'still-failing': 'Falha persiste',
        'retest-inconclusive': 'Reteste inconclusivo',
        retesting: 'Reteste sem conclusão',
        open: 'Chamado aberto',
      } as Record<string, string>
    )[retest?.status === 'started' ? 'retesting' : bug?.status]
    const automation = bug?.history.findLast((v: JsonObject) => v.action === 'automate')
    output.push(
      '<details><summary><span>' +
        h(f.id) +
        ' · ' +
        h(f.title) +
        '</span>' +
        tag(current?.verdict ?? 'Pendente') +
        '</summary><p>' +
        h(f.observed) +
        '</p><p>' +
        h(current?.reason ?? f.impact) +
        '</p>',
      state
        ? '<p>' +
            state +
            (automation?.status === 'validated' ? ' · Regressão validada' : '') +
            '</p>'
        : '',
      !live && f.guide ? '<a href="' + h(f.id) + '.html">Guia de reprodução</a> ' : '',
      !live && bug ? '<a href="bugs/' + h(f.id) + '/bug.md">Abrir chamado local</a>' : '',
      '</details>',
    )
  }
  if (!live) {
    output.push('<p>')
    for (const [path, text] of [
      ['report.html', 'Relatório da investigação'],
      ['release.md', 'Notas de versão'],
    ] as const)
      if (existsSync(join(dir, path)))
        output.push('<a href="' + path + '">' + text + '</a> &nbsp; ')
    output.push('</p>')
  }
  return output.join('') + '</section></main></html>'
}
export function snapshot(ctx: RunContext) {
  const path = join(ctx.dir, 'dashboard.html')
  writeArtifact(path, dashboard(ctx))
  return { path }
}
/** Serve one session on a loopback port. The caller owns the lifetime of the returned server. */
export async function watch(root: string) {
  const route = '/' + randomBytes(20).toString('hex')
  const dir = join(root, '.qa')
  const server = createServer((req, res) => {
    if (
      req.method !== 'GET' ||
      req.url !== route ||
      req.headers.host !== '127.0.0.1:' + port(server)
    )
      return void res.writeHead(404).end()
    try {
      const mission = read<Mission>(join(root, 'mission.json')),
        state = read<RunState>(join(dir, 'state.json'))
      check(digest(JSON.stringify(mission)) === state.missionHash, 'Missão alterada')
      const page = dashboard(
        {
          state,
          mission,
          dir,
          root,
          flush() {
            throw new Error('Read-only session')
          },
        },
        true,
      )
      res
        .writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
          'Content-Security-Policy':
            "default-src 'none';style-src 'unsafe-inline';frame-ancestors 'none'",
        })
        .end(page)
    } catch {
      res.writeHead(409).end('Sessão indisponível')
    }
  })
  await new Promise<void>((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok))
  return { url: 'http://127.0.0.1:' + port(server) + route, server }
}
