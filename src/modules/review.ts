import type { ReportSnapshot } from './report-types.js'
import type { RunContext, JsonObject } from '../core/types.js'
import { join } from 'node:path'
import { readFileSync, existsSync } from 'node:fs'
import { digest, read, requireThat as check, save, now } from '../core/store.js'

/** Read only a closed report whose bytes still match the recorded digest. */
export function sealed({ dir, state }: RunContext) {
  const p = join(dir, 'report.json')
  check(state.closed && digest(readFileSync(p)) === state.reportHash, 'Relato aberto ou alterado')
  return read<ReportSnapshot>(p)
}
// Independent reviewers receive only the information available to a developer.
export function handoff(ctx: RunContext, id: string) {
  const r = sealed(ctx)
  const f = r.findings.find((f) => f.id === id)
  check(f, 'Achado ausente')
  const { title, steps, source, expected, observed, impact } = f
  const ids = [
    ...new Set(
      [f.run, f.replay, ...([steps, observed, source].join(' ').match(/\bE\d+\b/g) ?? [])].filter(
        Boolean,
      ),
    ),
  ]
  const evidence = (r.runs ?? [])
    .filter((run) => ids.includes(run.id))
    .map((run) => ({
      id: run.id,
      plan: run.id + '/plan.json',
      observations: run.id + '/result.json',
      resultHash: run.resultHash,
      at: run.started,
    }))
  return {
    title,
    steps,
    source,
    expected,
    observed,
    impact,
    environment: r.environment,
    version: r.version,
    session: r.id,
    setup:
      ctx.mission?.setup ??
      'Restaurar os dados de início da sessão com o operador antes de repetir as ações.',
    evidenceRoot: '.qa/',
    evidence,
  }
}
/** Append a verdict for the reviewed report revision without modifying the collected evidence. */
export function review(ctx: RunContext, decision: JsonObject) {
  const { finding, verdict, reason, reviewer, reproduction } = decision
  handoff(ctx, finding)
  check(['confirmed', 'refuted', 'inconclusive'].includes(verdict), 'Veredito inválido')
  for (const t of [reason, reviewer, reproduction])
    check(typeof t === 'string' && !!t.trim(), 'Indique revisor, evidência independente e motivo')
  const file = join(ctx.dir, 'reviews.json')
  const previous = existsSync(file) ? read<JsonObject[]>(file) : []
  if (decision.issue !== undefined)
    check(
      typeof decision.issue === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(decision.issue),
      'Identificador de problema inválido',
    )
  const record = {
    ...(decision.issue ? { issue: decision.issue } : {}),
    finding,
    verdict,
    reason,
    reviewer,
    reproduction,
    at: now(),
    reportHash: ctx.state.reportHash,
  }
  save(file, [...previous, record])
  return record
}
export function exportKnowledge(ctx: RunContext, input: JsonObject) {
  const { finding, rule, applies, source, version, expires } = input
  const item = handoff(ctx, finding)
  const previous = read<JsonObject[]>(join(ctx.dir, 'reviews.json')).findLast(
    (d: JsonObject) => d.finding === finding,
  )
  check(
    previous?.verdict === 'confirmed' && previous.reportHash === ctx.state.reportHash,
    'Exige revisão confirmada vigente',
  )
  for (const t of [rule, applies, source, version, expires])
    check(
      typeof t === 'string' && !!t.trim(),
      'Preencha regra, aplicabilidade, origem, versão e validade',
    )
  check(Date.parse(expires) > Date.now(), 'Regra sem validade futura')
  return {
    schema: 1,
    rule,
    applies,
    source,
    version,
    expires,
    reviewer: previous.reviewer,
    provenance: {
      reportHash: ctx.state.reportHash,
      finding,
      title: item.title,
      reviewedAt: previous.at,
    },
  }
}
