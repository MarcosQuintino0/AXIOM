import { canonicalDigest } from '../../scenario.js'
import { assessFollowUp, type FollowUpProgress } from './follow-up.js'
import { type Facts, type FollowUp, isNormative, parseFacts, type RuleSource } from './input.js'
import { sameReference } from './references.js'

type Hold = 'manual' | 'clarify' | 'investigate' | 'skip' | 'blocked'
type Expected = Exclude<RuleSource['expected'], undefined>
type Decision = Facts['identity'] & { reason: string } & (
    | { decision: Exclude<Hold, 'clarify'>; expected?: never; source?: never }
    | { decision: 'clarify'; followUp?: FollowUpProgress; expected?: never; source?: never }
    | {
        decision: 'automate'
        expected: Expected
        source: string
        entity?: NonNullable<Facts['entity']>
        readback?: { resource: string; initial: Exclude<Expected, null> }
        requiresReview?: true
        derivedExpectation?: true
        resolutionToken?: string
        rulingToken?: string
      }
  )

function hold<T extends Hold>(facts: Facts, decision: T, reason: string) {
  return { ...facts.identity, decision, reason }
}

function reviewedExpectation(current: RuleSource[], ruleRuling: RuleSource | undefined) {
  const known = new Set(current.map((item) => item.expected))
  const missing = known.delete(undefined)
  if (known.size > 1) return 'conflicting-expectations'
  if (current.some((item) => !item.reviewer)) return 'incomplete-review'
  // The ruling can complete the sole original approved rule for this effect.
  if (missing && (!ruleRuling || current.length !== 2)) return 'incomplete-review'
  const first = missing ? ruleRuling : current[0]
  if (first?.expected === undefined) return 'missing-expectation'
  return { expected: first.expected, source: first.ref, origin: first.expectedOrigin }
}

function approvedRuleSources(facts: Facts, ruleRuling?: RuleSource) {
  const sources = ruleRuling ? [...facts.sources, ruleRuling] : facts.sources
  if (!sources.length) return 'missing-rule-source'
  const normative = sources.filter(isNormative)
  if (!normative.length) return 'no-independent-source'
  const inputs = normative.filter((item) => item.status !== 'obsolete')
  if (inputs.some((item) => item.status === 'conflict')) return 'conflicting-rules'
  const current = inputs.filter((item) => item.status === 'approved')
  if (!current.length) return 'no-approved-rule'
  if (current.some((item) => item.revision !== facts.identity.revision)) return 'revision-mismatch'
  return current
}

/** An input reply may complete the calculation, but cannot replace the formula. */
function deferredFormula(current: RuleSource[], ruleRuling?: RuleSource) {
  if (ruleRuling || current.length !== 1) return undefined
  const [source] = current
  return source?.expectedOrigin === 'after-reply' ? source : undefined
}

// A secondary source can require review without making the selected literal a calculation.
function reviewPolicy(current: RuleSource[], calculated: boolean) {
  const requiresReview = current.some(
    (item) => item.expectedOrigin === 'derived' || item.expectedOrigin === 'after-reply',
  )
  return {
    ...(calculated && { derivedExpectation: true as const }),
    ...(requiresReview && { requiresReview: true as const }),
  }
}

function resolveRule(facts: Facts, ruling?: RuleSource) {
  const ruleRuling = facts.gaps.includes('rule') ? ruling : undefined
  const current = approvedRuleSources(facts, ruleRuling)
  if (typeof current === 'string') return current
  const formula = deferredFormula(current, ruleRuling)
  if (ruling && !ruleRuling) current.push(ruling)
  const expectation = reviewedExpectation(current, formula ? ruling : ruleRuling)
  if (typeof expectation === 'string') return expectation
  if (
    facts.sources.some(
      (item) => !isNormative(item) && current.some((rule) => sameReference(rule.ref, item.ref)),
    )
  )
    return 'circular-reference'
  return {
    expected: expectation.expected,
    source: formula?.ref ?? expectation.source,
    ...reviewPolicy(current, formula !== undefined || expectation.origin === 'derived'),
  }
}

function assessBehavior(facts: Facts, expected: Expected, measured?: Facts['observed']) {
  if ([facts.observed, measured].some((value) => value !== undefined && value !== expected))
    return hold(facts, 'investigate', 'rule-contradicted')

  const conflicting = facts.sources.filter(
    (item) =>
      !isNormative(item) &&
      item.revision === facts.identity.revision &&
      item.status !== 'obsolete' &&
      item.expected !== undefined &&
      item.expected !== expected,
  )
  if (conflicting.some((item) => item.kind === 'response' && item.status === 'approved'))
    return hold(facts, 'investigate', 'rule-contradicted')
  if (conflicting.length) return hold(facts, 'clarify', 'unverified-behavior')
  return undefined
}

function unavailable(facts: Facts) {
  return facts.feasibility === 'unavailable' || facts.feasibility === 'uncontrolled'
}

function pending(facts: Facts, reason: string, followUp?: FollowUpProgress): Decision {
  // Keep the rule discussion open even if the laboratory is not ready yet.
  if (unavailable(facts) && !facts.gaps.includes('rule'))
    return hold(facts, 'blocked', 'uncontrolled-dependency')
  return { ...hold(facts, 'clarify', reason), ...(followUp && { followUp }) }
}

function assessValue(facts: Facts) {
  if (facts.value === 'duplicate') return hold(facts, 'skip', 'covered-by:' + facts.duplicateOf)
  if (facts.value === 'one-off') return hold(facts, 'skip', 'no-repeat-value')
  if (facts.feasibility === 'subjective') return hold(facts, 'manual', 'human-judgment')
  if (unavailable(facts)) return hold(facts, 'blocked', 'uncontrolled-dependency')
  if (facts.feasibility === 'unknown' || facts.value === 'unknown')
    return hold(facts, 'clarify', 'missing-assessment')
  return undefined
}

function pendingReview(rule: ReturnType<typeof resolveRule>) {
  return (
    rule === 'conflicting-rules' ||
    rule === 'conflicting-expectations' ||
    rule === 'incomplete-review'
  )
}

// Only called after the reply and independent ruling have been checked.
function confirmedReadback(facts: Facts) {
  const { readback } = facts
  if (!readback?.initialFrom) return readback
  const answer = facts.followUp?.reply?.answers.precondition
  if (typeof answer !== 'object') throw new Error('Missing confirmed readback precondition')
  return { resource: readback.resource, initial: answer.readbackInitial }
}

function adjudicate(facts: Facts, ruling?: RuleSource, measured?: Facts['observed']): Decision {
  const rule = resolveRule(facts, ruling)
  if (typeof rule !== 'string') {
    const pause = assessBehavior(facts, rule.expected, measured)
    if (pause) return pause
  }
  const pause = assessValue(facts)
  if (pause?.decision === 'skip' && pendingReview(rule)) return hold(facts, 'clarify', rule)
  if (pause) return pause
  if (typeof rule === 'string') return hold(facts, 'clarify', rule)
  const readback = confirmedReadback(facts)
  if (readback?.initial === rule.expected) return hold(facts, 'clarify', 'unchanged-readback')
  return {
    ...facts.identity,
    decision: 'automate',
    reason: 'reviewed-repeatable-effect',
    ...rule,
    ...(facts.entity && { entity: facts.entity }),
    ...(readback && { readback }),
  }
}

function resume(facts: Facts, followUp: FollowUp): Decision {
  const { progress, ruling, reason } = assessFollowUp(facts, followUp)
  if (!ruling) {
    const unresolved = progress.pending.length
      ? 'unresolved:' + progress.pending.join(',')
      : 'follow-up-ruling-required'
    return pending(facts, reason ?? unresolved, progress)
  }
  const decision = adjudicate(facts, ruling, followUp.measurement?.observed)
  if (decision.decision === 'clarify') return { ...decision, followUp: progress }
  if (decision.decision === 'automate') {
    const { kind, ref, revision, reviewer } = ruling
    const resolutionToken = progress.replyToken
    const rulingToken =
      'ruling1-' + canonicalDigest({ kind, ref, revision, reviewer, resolutionToken })
    return { ...decision, resolutionToken, rulingToken }
  }
  return decision
}

/** Decide on a preventive draft, never on product correctness or coverage. */
export function planAutomation(input: unknown): Decision {
  const facts = parseFacts(input)
  if (facts.authorization !== 'lab') return hold(facts, 'blocked', 'lab-not-authorized')
  if (!facts.gaps.length) {
    if (!facts.followUp) return adjudicate(facts)
    const { requestToken, questions } = facts.followUp
    return {
      ...hold(facts, 'clarify', 'follow-up-without-gaps'),
      followUp: { requestToken, questions, pending: [] },
    }
  }
  const reason = 'unresolved:' + facts.gaps.join(',')
  if (facts.gaps.includes('observation')) return hold(facts, 'blocked', reason)
  if (facts.followUp) return resume(facts, facts.followUp)
  return pending(facts, reason)
}
