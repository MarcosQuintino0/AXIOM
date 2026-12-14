import {
  type CoverageGap,
  type CoverageLedger,
  type CoverageReview,
  isRecord,
} from '../contracts/planning.js'
import { requireThat as check } from '../core/shared/assertions.js'
import { combinations } from './combinations.js'
import {
  type GapReporter,
  hypothesisGaps,
  riskGaps,
  ruleGaps,
  type Schedule,
} from './coverage-review/gaps.js'
import {
  addEntries,
  collections,
  type CoverageContext,
  emptyLedger,
  record,
} from './coverage-review/ledger.js'
import { runGaps } from './coverage-review/run-gaps.js'
import {
  type CoverageSnapshot,
  type EvidenceReader,
  evidenceReader,
  snapshot,
} from './coverage-review/snapshot.js'
import { schedule } from './planning.js'

const MAX_RECOMMENDATIONS = 8
const REPEATED_HINT_PENALTY = 8
const MAX_HINT_PENALTY = 24
const DEFERRED_PENALTY = 100
const PRIORITY_BOOST = 15

type RankedGap = CoverageGap & { rank: number }

interface Review {
  ledger: CoverageLedger
  view: CoverageSnapshot
  getEvidence: EvidenceReader
  automatic: boolean
  scheduled: Schedule
  runs: CoverageContext['state']['runs']
}

/** Return coverage totals derived from sealed evidence and the ledger. */
export function coverageCounts(ctx: CoverageContext) {
  return snapshot(ctx.state.coverage ?? emptyLedger(), evidenceReader(ctx)).counts
}

/** Read or update the session's coverage map, or calculate matrix coverage. */
export function coverageMap(ctx: CoverageContext, input: unknown) {
  if (isRecord(input) && Object.hasOwn(input, 'matrix')) {
    check(
      Object.keys(input).length === 1,
      'Consulte a matriz separadamente do registro de evidências',
    )
    return combinations(input.matrix)
  }
  check(
    isRecord(input) &&
      Object.keys(input).every((key) => collections.some((collection) => collection === key)),
    'Informe rules, hypotheses, decisions ou links',
  )
  const editing = Object.keys(input).length > 0
  if (editing) check(!ctx.state.closed, 'Sessão encerrada')
  const ledger = structuredClone(ctx.state.coverage ?? emptyLedger())
  const getEvidence = evidenceReader(ctx)
  const added = addEntries(ctx, ledger, input, getEvidence)
  const view = snapshot(ledger, getEvidence)
  if (editing) {
    ctx.state.coverage = ledger
    return { added, counts: view.counts }
  }
  return { ...ledger, links: view.links, stages: view.rules, counts: view.counts }
}

function rankedReporter({ ledger, automatic, runs }: Review, gaps: RankedGap[]): GapReporter {
  return ({ kind, subject, rank, next, ...fields }) => {
    const decision = ledger.decisions.findLast(
      (item) => item.subject === subject && item.action !== 'approve' && !item.appliedTo,
    )
    const postponed = decision?.action === 'defer' || decision?.action === 'discard'
    const repeats = automatic
      ? ledger.reviews.filter(
          (review) =>
            review.automatic &&
            review.next?.kind === kind &&
            review.next.subject === subject &&
            review.throughRun !== runs.at(-1)?.id,
        ).length
      : 0
    gaps.push({
      kind,
      subject,
      next,
      ...fields,
      ...(decision ? { decision: decision.id } : {}),
      rank:
        rank -
        Math.min(repeats * REPEATED_HINT_PENALTY, MAX_HINT_PENALTY) +
        (postponed ? -DEFERRED_PENALTY : decision?.action === 'prioritize' ? PRIORITY_BOOST : 0),
      postponed,
    })
  }
}

function collectGaps(review: Review) {
  const { ledger, view, getEvidence, automatic, runs } = review
  const { cases, flows, omitted } = review.scheduled
  const gaps: RankedGap[] = []
  const flag = rankedReporter(review, gaps)
  if (!ledger.rules.length && !flows)
    flag({
      kind: 'no-rules',
      subject: 'map',
      rank: automatic ? 4 : 45,
      next: 'Registre uma expectativa verificável e sua fonte para a próxima área de maior impacto.',
    })
  if (flows?.next) {
    const probe = flows.next
    flag({ kind: 'effect-gap', subject: probe.risk, rank: 46, next: probe.reason, probe })
  }

  riskGaps(cases, view, getEvidence, flag)
  ruleGaps(ledger, view, flag)
  hypothesisGaps(ledger, view, flag)
  runGaps({ runs, cases, automatic, view, getEvidence, flag })
  if (omitted?.criteria || omitted?.impact)
    flag({
      kind: 'omitted-risks',
      subject: 'plan',
      rank: 42,
      next: 'Revise os critérios ou riscos de impacto omitidos na fila automática e registre os que se aplicam.',
      omitted,
    })

  return gaps
}

function recordReview(
  { ledger, view, scheduled: { left }, automatic, runs }: Review,
  gaps: RankedGap[],
) {
  const totals = Object.fromEntries(
    [...new Set(gaps.map((item) => item.kind))].map((kind) => [
      kind,
      gaps.filter((item) => item.kind === kind).length,
    ]),
  )
  const priorities = gaps
    .sort((first, second) => second.rank - first.rank)
    .slice(0, MAX_RECOMMENDATIONS)
    .map(({ rank: _rank, ...item }) => item)
  const next = left.stop
    ? null
    : (priorities.find(
        (item) =>
          !item.postponed &&
          (!automatic || !['no-rules', 'unmapped-experiment'].includes(item.kind)),
      ) ?? null)
  record(ledger.reviews, 'V', (entry) => ({
    ...entry,
    ...(automatic ? { automatic: true } : {}),
    budget: left,
    counts: view.counts,
    totals,
    priorities,
    next,
    remainingGaps: gaps.length - priorities.length,
    throughRun: runs.at(-1)?.id ?? null,
    throughDecision: ledger.decisions.at(-1)?.id ?? null,
  }))

  const review = ledger.reviews.at(-1)
  check(review, 'Revisão ausente do registro')
  return review
}

function compactReview(review: CoverageReview) {
  // Keep the full audit trail in map. Repeated recommendations should not
  // consume the same context on every pass through a short investigation.
  return {
    ...review,
    priorities: review.priorities.map(
      ({ kind, subject, assertions, signals, rule, postponed }) => ({
        kind,
        subject,
        assertions,
        signals,
        rule,
        postponed: postponed || undefined,
      }),
    ),
  }
}

/** Record and prioritize gaps in the current functional evidence. */
export function critic(
  ctx: CoverageContext,
  { automatic = false, scheduled }: { automatic?: boolean; scheduled?: Schedule } = {},
) {
  const ledger = structuredClone(ctx.state.coverage ?? emptyLedger())
  const getEvidence = evidenceReader(ctx)
  const view = snapshot(ledger, getEvidence)

  const request: Review = {
    ledger,
    view,
    getEvidence,
    automatic,
    scheduled: scheduled ?? schedule(ctx),
    runs: ctx.state.runs,
  }
  const review = recordReview(request, collectGaps(request))
  ctx.state.coverage = ledger
  return ctx.mission.output === 'compact' ? compactReview(review) : review
}
