import { canonicalDigest, conditionKey } from '../../scenario.js'
import { type Facts, type FollowUp, isNormative, type RuleSource } from './input.js'
import { sameReference } from './references.js'

export type FollowUpProgress = Pick<FollowUp, 'requestToken' | 'questions'> & {
  pending: Facts['gaps']
  replyToken?: string
}

type FollowUpIssue =
  | 'follow-up-question-out-of-scope'
  | 'follow-up-question-required'
  | 'follow-up-answer-out-of-scope'
  | 'follow-up-reply-draft'
  | 'invalid-follow-up-measurement'

type FollowUpAssessment =
  | { progress: FollowUpProgress; ruling?: never; reason?: FollowUpIssue }
  | { progress: FollowUpProgress & { replyToken: string }; ruling: RuleSource; reason?: never }

function matchesFollowUpReference(first: string, second: string) {
  return sameReference(first, second, 'normalized')
}

function outsideScope(gaps: Facts['gaps'], fields: object) {
  return Object.keys(fields).some((gap) => !gaps.some((requested) => requested === gap))
}

function acceptedReply(facts: Facts, followUp: FollowUp) {
  const { reply, requestToken } = followUp
  if (reply?.status !== 'approved' || !reply.reviewer) return undefined
  if (reply.requestToken !== requestToken || reply.revision !== facts.identity.revision)
    return undefined
  if (
    facts.sources.some(
      (item) => !isNormative(item) && matchesFollowUpReference(item.ref, reply.ref),
    )
  )
    return undefined
  return { ...reply, reviewer: reply.reviewer }
}

function approvedRuling(
  facts: Facts,
  ruling: FollowUp['ruling'],
  reply: NonNullable<ReturnType<typeof acceptedReply>>,
  replyToken: string,
) {
  if (ruling?.status !== 'approved' || !ruling.reviewer) return undefined
  if (ruling.replyToken !== replyToken || ruling.revision !== facts.identity.revision)
    return undefined
  if (
    ruling.expected === undefined ||
    conditionKey(ruling.reviewer) === conditionKey(reply.reviewer)
  )
    return undefined
  if (
    matchesFollowUpReference(ruling.ref, reply.ref) ||
    facts.sources.some((item) => matchesFollowUpReference(ruling.ref, item.ref))
  )
    return undefined
  return {
    kind: ruling.kind,
    ref: ruling.ref,
    revision: ruling.revision,
    reviewer: ruling.reviewer,
    status: ruling.status,
    expected: ruling.expected,
  }
}

function validMeasurement(facts: Facts, followUp: FollowUp, replyRef: string) {
  const { measurement, requestToken, ruling } = followUp
  if (!measurement) return true
  const { ref, revision } = measurement
  return (
    measurement.requestToken === requestToken &&
    revision === facts.identity.revision &&
    !matchesFollowUpReference(ref, replyRef) &&
    (!ruling || !matchesFollowUpReference(ref, ruling.ref)) &&
    !facts.sources.some((item) => matchesFollowUpReference(ref, item.ref))
  )
}

function answeredGap(reply: ReturnType<typeof acceptedReply>, gap: Facts['gaps'][number]) {
  const answer = reply?.answers[gap]
  return typeof answer === 'string' ? Boolean(answer.trim()) : answer !== undefined
}

/** Verify the clarification chain before introducing a distinct normative record. */
export function assessFollowUp(facts: Facts, followUp: FollowUp): FollowUpAssessment {
  const { requestToken, questions, measurement } = followUp
  const unanswered = { requestToken, questions, pending: facts.gaps }
  if (outsideScope(facts.gaps, questions))
    return { progress: unanswered, reason: 'follow-up-question-out-of-scope' }
  if (followUp.reply && outsideScope(facts.gaps, followUp.reply.answers))
    return { progress: unanswered, reason: 'follow-up-answer-out-of-scope' }

  const reply = acceptedReply(facts, followUp)
  const pending = facts.gaps.filter((gap) => !questions[gap]?.trim() || !answeredGap(reply, gap))
  const progress = { requestToken, questions, pending }
  if (facts.gaps.some((gap) => !questions[gap]?.trim()))
    return { progress, reason: 'follow-up-question-required' }
  if (followUp.reply?.status === 'draft') return { progress, reason: 'follow-up-reply-draft' }
  if (!reply || pending.length) return { progress }
  if (!validMeasurement(facts, followUp, reply.ref))
    return { progress, reason: 'invalid-follow-up-measurement' }
  const replyToken = 'reply1-' + canonicalDigest(measurement ? { reply, measurement } : reply)
  const ruling = approvedRuling(facts, followUp.ruling, reply, replyToken)
  const answered = { ...progress, replyToken }
  return ruling ? { progress: answered, ruling } : { progress: answered }
}
