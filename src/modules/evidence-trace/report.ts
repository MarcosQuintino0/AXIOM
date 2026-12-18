import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'

import { assessReviewContinuity, readReviewCheckpoint } from '../../context/review-continuity.js'
import { currentReview } from '../../context/review-verification.js'
import { checkOutput } from '../../core/persistence/artifacts.js'
import { isRecord, requireThat as check } from '../../core/shared/assertions.js'
import type { RunContext } from '../../core/types.js'
import { findingId } from '../lifecycle/evidence.js'
import { handoff, readReviewHistory, type ReviewRecord, sealed } from '../review.js'
import {
  declarations,
  type Evidence,
  label,
  missingEvidence,
  productVersion,
  step,
  type TraceStep,
} from './contract.js'
import type { RunProof } from './runs.js'

type Report = ReturnType<typeof sealed>
type Finding = Report['findings'][number]
const reportFile = '.qa/report.json'
const reviewsFile = '.qa/reviews.json'

function field(entry: unknown, key: string) {
  return isRecord(entry) ? entry[key] : undefined
}

function readReport(ctx: RunContext) {
  checkOutput(join(ctx.dir, 'report.json'))
  const report = sealed(ctx)
  check(report.id === ctx.state.id, 'Report identity differs')
  check(report.environment === ctx.mission.environment, 'Report environment differs')
  check(
    isDeepStrictEqual(productVersion(ctx.mission.version), productVersion(report.version)),
    'Report version differs',
  )
  check(isDeepStrictEqual(report.runs, ctx.state.runs), 'Report references other attempts')
  check(
    isDeepStrictEqual(field(report, 'decisions') ?? [], ctx.state.coverage?.decisions ?? []),
    'Report decisions differ',
  )
  check(field(report, 'closed') === ctx.state.closed, 'Report closing date differs')
  const ids = report.findings.map((item) => item.id)
  check(
    ids.every((id) => findingId.test(id)) && new Set(ids).size === ids.length,
    'Invalid finding IDs',
  )
  return report
}

function readReviews(ctx: RunContext, steps: TraceStep[]) {
  const file = join(ctx.dir, 'reviews.json')
  try {
    checkOutput(file)
    const history = existsSync(file) ? readReviewHistory(file) : []
    const view = assessReviewContinuity(history, readReviewCheckpoint(ctx.dir))
    if (view.status === 'invalid')
      steps.push(step('review', reviewsFile, null, { issues: ['invalid-reviews'] }))
    const allowed = new Set(view.accepted)
    return history.map((entry) => (allowed.has(entry) ? entry : undefined))
  } catch {
    steps.push(step('review', reviewsFile, null, { issues: ['invalid-reviews'] }))
    return []
  }
}

function reviewIssues(entry: ReviewRecord, current: boolean) {
  const valid = [entry.reason, entry.reviewer, entry.reproduction].every((value) => label(value))
  const issues = valid ? [] : ['incomplete-review']
  if (!current) issues.push('review-verification-unavailable')
  return issues
}

function reviewSteps(ctx: RunContext, history: (ReviewRecord | undefined)[], id: string) {
  const latest = history.findLast((entry) => entry?.finding === id)
  const records = history.flatMap((entry, index) => {
    if (
      !entry ||
      entry.finding !== id ||
      entry.reportHash !== ctx.state.reportHash ||
      latest?.reportHash !== ctx.state.reportHash
    )
      return []
    const { reason, reviewer, reproduction, verdict, at } = entry
    const current = currentReview(ctx.reviewEvidence, ctx.state, { ...entry })
    const issues = reviewIssues(entry, current)
    return [
      step('review', reviewsFile + '#/' + index, at, {
        facts: {
          finding: id,
          reviewer: label(reviewer),
          reproduction: label(reproduction),
          verdict: current ? verdict : 'inconclusive',
          assurance: entry.verification
            ? current
              ? 'host-attested-session'
              : 'unavailable'
            : 'declarative',
          reason: label(reason),
        },
        issues,
      }),
    ]
  })
  if (!records.length)
    records.push(
      step('review', reviewsFile, null, {
        facts: { finding: id },
        issues: ['missing-current-review'],
      }),
    )
  return records
}

function findingEvidence(
  ctx: RunContext,
  finding: Finding,
  proofs: Map<string, RunProof>,
  limitations: string[] | null,
) {
  const { id, run, replay } = finding
  const data = handoff(ctx, id)
  const references = [data.steps, data.observed, data.source].join(' ').match(/\bE\d+\b/g) ?? []
  const ids = new Set([run, replay, ...references].filter(Boolean))
  const records = data.evidence.flatMap((ref) => proofs.get(ref.id)?.record ?? [])
  const item: Evidence = {
    finding: id,
    title: label(data.title),
    environment: label(data.environment),
    version: productVersion(data.version),
    origin: label(data.source),
    reproduction: label(data.steps),
    setup: label(ctx.mission.setup) || null,
    expected: label(data.expected),
    observed: label(data.observed),
    impact: label(data.impact),
    alternative: label(field(finding, 'alternative')),
    limitations,
    records,
  }
  const issues = missingEvidence(item)
  if (!run || ids.size !== records.length) issues.push('missing-cited-experiment')
  if (replay && !ctx.state.runs.some((entry) => entry.id === replay && entry.replayOf === run))
    issues.push('invalid-replay-link')
  const main = run && proofs.get(run)
  if (
    main &&
    ![main.plan.hypothesis, main.plan.source, main.plan.expected, main.plan.alternative].every(
      (value) => label(value),
    )
  )
    issues.push('incomplete-hypothesis')
  const event = step('finding', reportFile + '#findings/' + id, ctx.state.closed, {
    facts: { finding: id, run: label(run), replay: label(replay) || null },
    issues,
  })
  return { item, event }
}

/** Match a sealed conclusion to its exact session, cited experiments and current reviews. */
export function traceReport(
  ctx: RunContext,
  proofs: Map<string, RunProof>,
  steps: TraceStep[],
  selected?: string,
): Evidence[] {
  if (!ctx.state.closed) {
    steps.push(step('report', reportFile, null, { issues: ['missing-conclusion'] }))
    return []
  }
  let report: Report
  try {
    report = readReport(ctx)
  } catch {
    steps.push(step('report', reportFile, ctx.state.closed, { issues: ['invalid-report'] }))
    return []
  }
  const limitations = declarations(field(report, 'limitations'))
  const summary = label(field(report, 'summary'))
  const issues: string[] = []
  if (!summary) issues.push('missing-summary')
  if (!limitations) issues.push('missing-limitations')
  const findings = report.findings.filter((item) => !selected || item.id === selected)
  if (selected && !findings.length) issues.push('unknown-finding')
  steps.push(
    step('report', reportFile, ctx.state.closed, { facts: { summary, limitations }, issues }),
  )
  const history = readReviews(ctx, steps)
  return findings.map((finding) => {
    const { item, event } = findingEvidence(ctx, finding, proofs, limitations)
    steps.push(event, ...reviewSteps(ctx, history, finding.id))
    return item
  })
}
