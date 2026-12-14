import type { RunContext, JsonObject } from '../core/types.js'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { read, requireThat as check } from '../core/store.js'
import { allRuns, schedule } from './planning.js'
import { sealed } from './review.js'

export function cost(ctx: RunContext) {
  const { state: s, mission: m, dir } = ctx
  const { left, cases } = schedule(ctx)
  const report = s.closed ? sealed(ctx) : null
  const reviews =
    report && existsSync(join(dir, 'reviews.json'))
      ? read<JsonObject[]>(join(dir, 'reviews.json'))
      : []
  const verdicts = (report?.findings ?? []).map(
    (f) =>
      reviews.findLast((r: JsonObject) => r.reportHash === s.reportHash && r.finding === f.id)
        ?.verdict,
  )
  const confirmed = verdicts.filter((x: string) => x === 'confirmed').length
  const refuted = verdicts.filter((x: string) => x === 'refuted').length
  const latest = reviews
    .filter((r: JsonObject) => r.reportHash === s.reportHash)
    .reduce((a, r) => a.set(r.finding, r), new Map<string, JsonObject>())
  const unique = new Set(
    [...latest.values()].filter((r) => r.verdict === 'confirmed').map((r) => r.issue ?? r.finding),
  ).size
  const u = left.usage
  const rates = m.pricing
  const output = (s.usage ?? []).reduce((n: number, x: JsonObject) => n + x.output, 0)
  const fresh = u ? u.uncachedAndOutput - output : null
  let amount = null
  if (rates) {
    check(
      /^[A-Z]{3}$/.test(rates.currency) &&
        ['input', 'cached', 'output'].every(
          (k) => Number.isFinite(rates[k]) && rates[k] >= 0 && rates[k] < 1e9,
        ),
      'Tarifas por milhão inválidas',
    )
    if (u && fresh !== null)
      amount = (rates.input * fresh + rates.cached * u.cached + rates.output * output) / 1e6
  }
  const runs = allRuns(s)
  return {
    tokens: u ? { ...u, fresh, output } : null,
    amount,
    currency: rates?.currency ?? null,
    tokensPerIssue: unique && u ? u.total / unique : null,
    costPerIssue: unique && amount !== null ? amount / unique : null,
    confirmed,
    distinct: unique,
    refuted,
    pending: verdicts.length - confirmed - refuted,
    precision: confirmed + refuted ? confirmed / (confirmed + refuted) : null,
    reviewed: confirmed + refuted,
    issuesGroupedBy: 'issue ou ID local quando ausente',
    elapsedMs: Math.max(0, Date.parse(s.closed ?? new Date().toISOString()) - Date.parse(s.opened)),
    experiments: runs.length,
    errors: runs.filter((r) => ['error', 'interrupted'].includes(r.status)).length,
    steps: runs.reduce((n, r) => n + r.steps, 0),
    risks: cases.length,
    checked: cases.filter((c: JsonObject) =>
      ['checked', 'divergence', 'repeated'].includes(c.status),
    ).length,
    unmeasuredAgents: [
      ...new Set(
        (s.jobs ?? [])
          .filter((t: JsonObject) => !s.usage?.some((u: JsonObject) => u.agent === t.agent))
          .map((t: JsonObject) => t.agent),
      ),
    ],
    duplicatesAvoided: (s.jobs ?? []).filter((j: JsonObject) => j.status === 'duplicate').length,
    commands: s.events.length,
    commandErrors: s.events.filter((x) => x.status === 'error').length,
  }
}
