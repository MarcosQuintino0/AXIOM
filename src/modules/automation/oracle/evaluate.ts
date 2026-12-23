import { relate, satisfies } from './constraint.js'
import type { Assertion, Reviews, Rule } from './documents.js'
import type { Subject } from './load.js'
import type { Code } from './reasons.js'

/** Everything needed to judge one assertion. */
export interface Context {
  subject: Subject
  reviews: Reviews
  /** Rule revisions whose source file is missing or changed. */
  staleSources: Set<Rule>
}

/** Compare declared names, ignoring case and surrounding spaces. It does not authenticate anyone. */
export function samePerson(declared: string, other: string) {
  return declared.trim().toLowerCase() === other.trim().toLowerCase()
}

function scopeKey(item: { target: string; condition?: string }) {
  return JSON.stringify([item.target, item.condition ?? null])
}

function conflicting(rules: Rule[], rule: Rule, assertion: Assertion) {
  const approved = rules.filter((item) => item.status === 'approved')
  if (approved.filter((item) => item.id === rule.id).length > 1) return true
  const stated = approved
    .flatMap((item) => item.expectations)
    .filter((item) => scopeKey(item) === scopeKey(assertion))
  return stated.some((one) =>
    stated.some((other) => relate(one.constraint, other.constraint) !== 'same'),
  )
}

function ruleProblems({ subject, staleSources }: Context, rule: Rule, assertion: Assertion) {
  const codes: Code[] = []
  if (rule.status === 'draft') codes.push('draft-rule')
  if (rule.status === 'superseded') codes.push('superseded-rule')
  if (rule.approvedBy && samePerson(rule.approvedBy, subject.manifest.author))
    codes.push('self-approved-rule')
  if (staleSources.has(rule)) codes.push('source-changed')
  if (conflicting(subject.rules, rule, assertion)) codes.push('conflicting-rules')
  return codes
}

const RELATIONS = {
  same: undefined,
  weaker: 'weaker-than-rule',
  narrower: 'narrower-than-rule',
  different: 'different-from-rule',
} as const

function authorityReasons(context: Context, assertion: Assertion): Code[] {
  const same = context.subject.rules.filter((item) => item.id === assertion.rule.id)
  if (!same.length) return ['missing-rule']
  const rule = same.find((item) => item.revision === assertion.rule.revision)
  if (!rule) return ['rule-revision-mismatch']
  const codes = ruleProblems(context, rule, assertion)
  if (assertion.criterion !== rule.criterion) codes.push('criterion-mismatch')
  const expectation = rule.expectations.find((item) => item.id === assertion.expectation)
  if (!expectation || scopeKey(expectation) !== scopeKey(assertion))
    return [...codes, 'beyond-rule']
  const code = RELATIONS[relate(assertion.constraint, expectation.constraint)]
  return code ? [...codes, code] : codes
}

const UNSTATED = new Set<Code>(['missing-rule', 'beyond-rule'])

/** A characterization needs no rule, unless an approved rule already states the same target. */
function applicableReasons(context: Context, assertion: Assertion) {
  const codes = authorityReasons(context, assertion)
  const stated = context.subject.rules.some(
    (rule) =>
      rule.status === 'approved' &&
      rule.expectations.some((item) => scopeKey(item) === scopeKey(assertion)),
  )
  if (assertion.purpose === 'acceptance' || stated) return codes
  return codes.filter((code) => !UNSTATED.has(code))
}

function caseReasons({ subject }: Context, assertion: Assertion): Code[] {
  const { inventory, digests } = subject
  if (inventory.problems.some((item) => item.file === assertion.spec)) return ['spec-unreadable']
  const declared = inventory.cases.filter((item) => item.id === assertion.case)
  const codes: Code[] = []
  if (declared.length > 1) codes.push('case-ambiguous')
  else if (declared[0]?.file !== assertion.spec) codes.push('case-not-found')
  else if (declared.some((item) => item.excluded)) codes.push('case-excluded')
  if (!digests.get(assertion.id)) codes.push('file-unavailable')
  return codes
}

function reviewReasons({ subject, reviews }: Context, assertion: Assertion): Code[] {
  const review = reviews.reviews.find((item) => item.assertion === assertion.id)
  if (!review) return ['unreviewed']
  const codes: Code[] = []
  if (samePerson(review.reviewer, subject.manifest.author)) codes.push('self-approval')
  if (review.digest !== subject.digests.get(assertion.id)) codes.push('stale-review')
  if (review.decision === 'reject') codes.push('review-rejected')
  return codes
}

function originReasons({ origin, purpose }: Assertion): Code[] {
  if (origin === 'observation' || origin === 'implementation') return ['expected-from-observation']
  const codes: Code[] = origin === 'inference' ? ['inferred-expectation'] : []
  if (purpose === 'characterization') codes.push('declared-characterization')
  return codes
}

/** Collect the reasons for one assertion; divergence only counts against a supported value. */
export function assertionReasons(context: Context, assertion: Assertion): Code[] {
  const origin = originReasons(assertion)
  const authority = applicableReasons(context, assertion)
  const supported = !authority.length && assertion.origin === 'approved-rule'
  const diverged =
    supported &&
    assertion.observed !== undefined &&
    !satisfies(assertion.constraint, assertion.observed.value)
  return [
    ...origin,
    ...authority,
    ...caseReasons(context, assertion),
    ...reviewReasons(context, assertion),
    ...(diverged ? (['product-divergence'] as const) : []),
  ]
}
