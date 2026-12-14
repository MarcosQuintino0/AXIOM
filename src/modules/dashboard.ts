import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { join } from 'node:path'

import { writeArtifact } from '../core/persistence/artifacts.js'
import { read } from '../core/persistence/json.js'
import { policy } from '../core/policy.js'
import { port } from '../core/server.js'
import { requireThat as check } from '../core/shared/assertions.js'
import { digest } from '../core/shared/hash.js'
import type { Mission, RunContext, RunState } from '../core/types.js'
import {
  decisionSection,
  evidenceSection,
  impactSection,
  overviewSection,
  readReportPreview,
  reviewSection,
  riskSection,
  teamSection,
} from './dashboard/sections.js'
import { cost } from './metrics.js'
import { allRuns, schedule } from './planning.js'
import { pulse } from './team.js'

const dashboardStyles =
  '<style>body{font:1rem/1.55 system-ui,sans-serif;color:#f4f7ff;background:#0a101c;max-width:1040px;margin:auto;padding:4vw;overflow-wrap:anywhere}header,summary,.line{display:flex;justify-content:space-between;gap:12px;align-items:center;flex-wrap:wrap}header{color:#76ead1;font-weight:700;border-bottom:1px solid #354358;padding-bottom:20px}h1{font-size:clamp(1.65rem,4vw,2.55rem);line-height:1.18;letter-spacing:-.04em}section{margin-top:30px}article,.box{background:#131e2f;padding:18px;border-radius:14px;border:1px solid #2a3b54}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(185px,100%),1fr));gap:13px}article b{font-size:1.55rem;color:#83e8cd}p,small,article div{color:#bdcde2}summary{cursor:pointer;font-weight:600}details{padding:14px 0;border-top:1px solid #314159}progress{width:100%;accent-color:#62e8cb;height:10px}.tag{font-size:.89rem;background:#213858;color:#c7e3ff;border-radius:9px;padding:4px 10px}.passed,.confirmed,.checked{color:#7cf4c9;background:#153c38}.failed,.repeated,.divergence{color:#ffcb95;background:#493421}.error,.blocked{color:#ffb4c3;background:#572339}a{color:#88ceff}summary span:first-child{flex:1;min-width:160px}h2{letter-spacing:-.03em;margin:22px 0 10px}small{font-size:.9rem}p{margin:9px 0}</style>'

/** Render the session dashboard using the saved state and sealed evidence. */
export function dashboard(context: RunContext, live = false): string {
  const { mission, state } = context
  const scheduled = schedule(context)
  const limits = policy(mission)
  const { findings, reviews } = readReportPreview(context)
  const overview = overviewSection(
    context,
    scheduled.left,
    limits,
    allRuns(state),
    findings.length,
    live,
  )
  const stats = cost(context)
  const board = pulse(context)
  return [
    '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>QA Intelligence · Painel local</title>',
    live ? '<meta http-equiv="refresh" content="8">' : '',
    dashboardStyles,
    overview,
    teamSection(state.jobs, stats, board.active.length),
    decisionSection(state, live),
    impactSection(state.analysis, live),
    riskSection(scheduled, state.omitted),
    evidenceSection(context, live),
    reviewSection(context, findings, reviews, live),
    '</main></html>',
  ].join('')
}

/** Write the session dashboard next to the evidence it references. */
export function snapshot(context: RunContext) {
  const path = join(context.dir, 'dashboard.html')
  writeArtifact(path, dashboard(context))
  return { path }
}

function livePage(root: string) {
  const dir = join(root, '.qa')
  const mission = read<Mission>(join(root, 'mission.json'))
  const state = read<RunState>(join(dir, 'state.json'))
  check(digest(JSON.stringify(mission)) === state.missionHash, 'Missão alterada')
  return dashboard(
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
}

/** Serve one session on a loopback port. The caller owns the lifetime of the returned server. */
export async function watch(root: string) {
  const route = '/' + randomBytes(20).toString('hex')
  const server = createServer((request, response) => {
    if (
      request.method !== 'GET' ||
      request.url !== route ||
      request.headers.host !== '127.0.0.1:' + port(server)
    )
      return void response.writeHead(404).end()
    try {
      const page = livePage(root)
      response
        .writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
          'Referrer-Policy': 'no-referrer',
          'Content-Security-Policy':
            "default-src 'none';style-src 'unsafe-inline';frame-ancestors 'none'",
        })
        .end(page)
    } catch {
      response.writeHead(409).end('Sessão indisponível')
    }
  })
  await new Promise<void>((resolve, reject) =>
    server.once('error', reject).listen(0, '127.0.0.1', resolve),
  )
  return { url: 'http://127.0.0.1:' + port(server) + route, server }
}
