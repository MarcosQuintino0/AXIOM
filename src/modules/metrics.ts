import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { intactReferences } from '../context/library-integrity.js'
import { currentReview } from '../context/review-verification.js'
import type { BudgetRemaining } from '../contracts/planning.js'
import { requireThat as check } from '../core/shared/assertions.js'
import type { Mission, RunContext, RunState } from '../core/types.js'
import { allRuns, schedule } from './planning.js'
import { readReviewContinuity, sealed } from './review.js'

function currentDecisions(ctx: RunContext) {
  const { dir, state } = ctx
  const report = state.closed ? sealed(ctx) : null
  const file = join(dir, 'reviews.json')
  const reviews = report && existsSync(file) ? readReviewContinuity(dir).accepted : []
  const latest = new Map(
    reviews
      .filter((review) => review.reportHash === state.reportHash)
      .map((review) => [review.finding, review]),
  )
  const findings = new Map(report?.findings.map((finding) => [finding.id, finding]))
  for (const [id, entry] of latest) {
    const finding = findings.get(id)
    if (
      !finding ||
      (entry.verdict === 'confirmed' && !intactReferences(dir, finding, report?.runs))
    )
      latest.delete(id)
    else if (!currentReview(ctx.reviewEvidence, state, { ...entry })) latest.delete(id)
  }
  return { report, latest }
}

function findingMetrics(ctx: RunContext) {
  const { report, latest } = currentDecisions(ctx)
  const verdicts = (report?.findings ?? []).map(({ id }) => latest.get(id)?.verdict)
  const confirmed = verdicts.filter((verdict) => verdict === 'confirmed').length
  const refuted = verdicts.filter((verdict) => verdict === 'refuted').length
  const distinct = new Set(
    [...latest.values()]
      .filter((review) => review.verdict === 'confirmed')
      .map((review) => (review.issue ? 'issue/' + review.issue : 'finding/' + review.finding)),
  ).size
  const reviewed = confirmed + refuted
  return {
    confirmed,
    distinct,
    refuted,
    pending: verdicts.length - reviewed,
    precision: reviewed ? confirmed / reviewed : null,
    reviewed,
  }
}

function tokenUsage(state: RunState, usage: BudgetRemaining['usage']) {
  if (!usage) return null
  const output = (state.usage ?? []).reduce((total, sample) => total + sample.output, 0)
  return { ...usage, fresh: usage.uncachedAndOutput - output, output }
}

function tokenCost(
  rates: Mission['pricing'],
  tokens: ReturnType<typeof tokenUsage>,
): number | null {
  if (!rates) return null
  check(
    typeof rates.currency === 'string' &&
      /^[A-Z]{3}$/.test(rates.currency) &&
      (['input', 'cached', 'output'] as const).every((key) => {
        const rate = rates[key]
        return Number.isFinite(rate) && rate >= 0 && rate < 1e9
      }),
    'Tarifas por milhão inválidas',
  )
  if (!tokens) return null
  return (
    (rates.input * tokens.fresh + rates.cached * tokens.cached + rates.output * tokens.output) / 1e6
  )
}

function executionMetrics(state: RunState) {
  const runs = allRuns(state)
  return {
    elapsedMs: Math.max(
      0,
      Date.parse(state.closed ?? new Date().toISOString()) - Date.parse(state.opened),
    ),
    experiments: runs.length,
    errors: runs.filter((run) => ['error', 'interrupted'].includes(run.status)).length,
    steps: runs.reduce((total, run) => total + run.steps, 0),
  }
}

function teamMetrics(state: RunState) {
  const measured = new Set(state.usage?.map((sample) => sample.agent))
  const jobs = state.jobs ?? []
  return {
    unmeasuredAgents: [
      ...new Set(jobs.map((job) => job.agent).filter((agent) => !measured.has(agent))),
    ],
    duplicatesAvoided: jobs.filter((job) => job.status === 'duplicate').length,
  }
}

/** Summarize session cost, reviewed issues, completed work, and command outcomes. */
export function cost(ctx: RunContext) {
  const { mission, state } = ctx
  const { left, cases } = schedule(ctx)
  const findings = findingMetrics(ctx)
  const { distinct } = findings
  const tokens = tokenUsage(state, left.usage)
  const amount = tokenCost(mission.pricing, tokens)
  return {
    tokens,
    amount,
    currency: mission.pricing?.currency ?? null,
    tokensPerIssue: distinct && tokens ? tokens.total / distinct : null,
    costPerIssue: distinct && amount !== null ? amount / distinct : null,
    ...findings,
    issuesGroupedBy: 'issue ou ID local quando ausente',
    ...executionMetrics(state),
    risks: cases.length,
    checked: cases.filter((item) => ['checked', 'divergence', 'repeated'].includes(item.status))
      .length,
    ...teamMetrics(state),
    commands: state.events.length,
    commandErrors: state.events.filter((event) => event.status === 'error').length,
  }
}
