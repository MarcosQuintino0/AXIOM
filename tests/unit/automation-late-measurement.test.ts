import assert from 'node:assert/strict'
import test from 'node:test'

import { planAutomation } from '../../src/modules/automation/decision/index.js'
import { canonicalDigest } from '../../src/modules/scenario.js'

const rule = {
  kind: 'contract',
  ref: 'docs/eligibility.md#threshold',
  revision: 'v5',
  status: 'approved',
  reviewer: 'Product owner',
  expected: 3,
}
const response = { ...rule, kind: 'response', ref: 'captures/approved.json#count' }
const questions = { rule: 'Does the threshold include the complimentary item?' }
const original = {
  id: 'API-41',
  product: 'rental',
  criterion: 'C41',
  revision: 'v5',
  layer: 'backend',
  subject: 'eligibility',
  authorization: 'lab',
  feasibility: 'repeatable',
  value: 'critical',
  sources: [rule, response],
  observed: 3,
  gaps: ['rule'],
  followUp: { questions },
}

function clarification(input: unknown) {
  const result = planAutomation(input)
  assert.equal(result.decision, 'clarify')
  assert.ok(result.followUp)
  assert.ok(!('expected' in result))
  assert.ok(!('source' in result))
  assert.ok(!('resolutionToken' in result))
  return { ...result, followUp: result.followUp }
}

function answeredRequest(overrides: Partial<typeof original> & { duplicateOf?: string } = {}) {
  const request = { ...original, ...overrides }
  const { requestToken } = clarification(request).followUp
  const reply = {
    requestToken,
    ref: 'Business analyst reply',
    revision: request.revision,
    reviewer: 'Business analyst',
    status: 'approved',
    answers: { rule: 'Include the complimentary item in the threshold.' },
  }
  return { ...request, followUp: { questions, reply } }
}

type Answered = ReturnType<typeof answeredRequest>
type Scalar = string | number | boolean | null

function attachMeasurement(answered: Answered, observed: Scalar) {
  const { requestToken, revision } = answered.followUp.reply
  const measurement = { requestToken, ref: 'captures/later.json#count', revision, observed }
  return { ...answered, followUp: { ...answered.followUp, measurement } }
}

function attachRuling<T extends Answered>(answered: T) {
  const { replyToken } = clarification(answered).followUp
  assert.ok(replyToken)
  const ruling = { ...rule, ref: 'reviews/ruling.md#count', reviewer: 'Quality lead', replyToken }
  return { ...answered, followUp: { ...answered.followUp, ruling } }
}

test('a late measurement preserves the request and binds the entire reported measurement to the reply', () => {
  const answered = answeredRequest()
  const { reply } = answered.followUp
  const legacy = clarification(answered).followUp
  const measured = attachMeasurement(answered, 0)
  const { measurement } = measured.followUp
  const result = clarification(measured)
  assert.equal(result.reason, 'follow-up-ruling-required')
  assert.equal(result.followUp.requestToken, reply.requestToken)
  assert.deepEqual(result.followUp.questions, questions)
  assert.deepEqual(result.followUp.pending, [])
  assert.equal(legacy.requestToken, 'question1-' + canonicalDigest(original))
  assert.equal(legacy.replyToken, 'reply1-' + canonicalDigest(reply))
  assert.equal(result.followUp.replyToken, 'reply1-' + canonicalDigest({ reply, measurement }))

  const { observed, revision, ref, requestToken } = measurement
  assert.deepEqual(
    clarification({
      ...measured,
      followUp: { questions, reply, measurement: { observed, revision, ref, requestToken } },
    }),
    result,
  )
})

test('a matching late measurement leaves the expected value and source with the current rule', () => {
  const measured = attachMeasurement(answeredRequest(), 3)
  const completed = attachRuling(measured)
  const { replyToken } = completed.followUp.ruling
  const submitted = structuredClone(completed)
  const legacy = planAutomation(attachRuling(answeredRequest()))
  const result = planAutomation(completed)
  assert.equal(legacy.decision, 'automate')
  assert.equal(result.decision, 'automate')
  assert.equal(result.expected, 3)
  assert.equal(result.source, rule.ref)
  assert.equal(result.resolutionToken, replyToken)
  assert.ok(result.rulingToken)
  assert.notEqual(result.rulingToken, legacy.rulingToken)
  assert.deepEqual(completed, submitted)
})

test('a confirmed contradiction in either measurement requires investigation even for a duplicate with a favorable response', () => {
  for (const [originalObserved, lateObserved] of [
    [0, 3],
    [3, 0],
    [3, null],
    [3, '3'],
    [0, 1],
  ] as const) {
    const answered = answeredRequest({
      observed: originalObserved,
      value: 'duplicate',
      duplicateOf: 'API-40',
    })
    const result = planAutomation(attachRuling(attachMeasurement(answered, lateObserved)))
    assert.equal(result.decision, 'investigate')
    assert.equal(result.reason, 'rule-contradicted')
    assert.ok(!('expected' in result))
    assert.ok(!('source' in result))
    assert.ok(!('resolutionToken' in result))
  }
})

test('adding, changing or removing a measurement invalidates the previous ruling', () => {
  const answered = answeredRequest()
  const legacy = attachRuling(answered)
  const measured = attachMeasurement(answered, 3)
  const reviewed = attachRuling(measured)
  const { ruling, measurement } = reviewed.followUp
  for (const stale of [
    { ...measured, followUp: { ...measured.followUp, ruling: legacy.followUp.ruling } },
    { ...answered, followUp: { ...answered.followUp, ruling } },
    {
      ...reviewed,
      followUp: { ...reviewed.followUp, measurement: { ...measurement, observed: 2 } },
    },
    {
      ...reviewed,
      followUp: {
        ...reviewed.followUp,
        measurement: { ...measurement, ref: './' + measurement.ref },
      },
    },
  ]) {
    const result = clarification(stale)
    assert.equal(result.reason, 'follow-up-ruling-required')
    assert.equal(result.followUp.requestToken, answered.followUp.reply.requestToken)
    assert.ok(result.followUp.replyToken)
    assert.notEqual(result.followUp.replyToken, stale.followUp.ruling.replyToken)
  }
})

test('a late measurement must match the original request, current revision and independent evidence references', () => {
  const answered = answeredRequest()
  const measured = attachMeasurement(answered, 3)
  const reviewed = attachRuling(measured)
  const { measurement, ruling } = reviewed.followUp
  for (const edit of [
    { requestToken: 'question1-from-a-different-case' },
    { revision: 'v4' },
    { ref: './docs/archived/../eligibility.md#threshold' },
    { ref: 'captures/.\\approved.json#count' },
    { ref: 'BUSINESS  ANALYST REPLY' },
    { ref: './reviews/ruling.md#count' },
  ]) {
    const result = clarification({
      ...reviewed,
      followUp: { ...reviewed.followUp, measurement: { ...measurement, ...edit } },
    })
    assert.equal(result.reason, 'invalid-follow-up-measurement')
    assert.deepEqual(result.followUp.pending, [])
    assert.equal(result.followUp.requestToken, measurement.requestToken)
    assert.ok(!('replyToken' in result.followUp))
  }

  const caseEdited = clarification({ ...reviewed, id: 'API-42' })
  assert.notEqual(caseEdited.followUp.requestToken, measurement.requestToken)
  assert.ok(!('replyToken' in caseEdited.followUp))

  const distinctAnchor = { ...measurement, ref: ruling.ref.replace('#count', '#Count') }
  const edited = { ...measured, followUp: { ...measured.followUp, measurement: distinctAnchor } }
  assert.ok(clarification(edited).followUp.replyToken)
})

test('a measurement is an exact record with required metadata and a scalar or null observation', () => {
  const measured = attachMeasurement(answeredRequest(), 3)
  const { measurement } = measured.followUp
  for (const invalid of [
    null,
    [],
    {
      ref: measurement.ref,
      revision: measurement.revision,
      requestToken: measurement.requestToken,
    },
    { ...measurement, requestToken: undefined },
    { ...measurement, revision: undefined },
    { ...measurement, ref: ' ' },
    { ...measurement, observed: [] },
    { ...measurement, observed: { value: 3 } },
    { ...measurement, observed: Number.NaN },
    { ...measurement, observed: -0 },
    { ...measurement, observed: 'x'.repeat(2001) },
  ]) {
    assert.throws(
      () =>
        planAutomation({ ...measured, followUp: { ...measured.followUp, measurement: invalid } }),
      /Expected/u,
    )
  }
  assert.throws(
    () =>
      planAutomation({
        ...measured,
        followUp: { ...measured.followUp, measurement: { ...measurement, expected: 3 } },
      }),
    /Unexpected automation field/u,
  )
  for (const observed of [false, '', 0, null]) {
    const result = clarification(attachMeasurement(answeredRequest(), observed))
    assert.ok(result.followUp.replyToken)
  }
})

test('a late measurement cannot answer a question, provide a rule or override an observation gap', () => {
  const request = answeredRequest({ sources: [] })
  const measured = attachMeasurement(request, 0)
  const { measurement, reply } = measured.followUp
  const pending = [
    { followUp: { questions, measurement }, reason: 'unresolved:rule' },
    {
      followUp: { questions, measurement, reply: { ...reply, status: 'draft' } },
      reason: 'follow-up-reply-draft',
    },
    {
      followUp: { questions, measurement, reply: { ...reply, answers: {} } },
      reason: 'unresolved:rule',
    },
  ]
  for (const { followUp, reason } of pending) {
    const result = clarification({ ...measured, followUp })
    assert.equal(result.reason, reason)
    assert.deepEqual(result.followUp.pending, ['rule'])
    assert.ok(!('replyToken' in result.followUp))
  }
  assert.equal(clarification(measured).reason, 'follow-up-ruling-required')
  assert.equal(
    planAutomation({ ...measured, authorization: 'denied' }).reason,
    'lab-not-authorized',
  )
  assert.equal(planAutomation({ ...measured, gaps: [] }).reason, 'follow-up-without-gaps')
  assert.equal(
    planAutomation({ ...measured, gaps: [...measured.gaps, 'observation'] }).reason,
    'unresolved:rule,observation',
  )
})

test('a matching late measurement does not confirm a contradictory original snapshot', () => {
  const snapshot = { ...response, kind: 'snapshot', expected: 2 }
  const answered = answeredRequest({ sources: [rule, snapshot] })
  const measured = attachMeasurement(answered, 3)
  assert.equal(clarification(attachRuling(measured)).reason, 'unverified-behavior')

  const confirmedContradiction = attachMeasurement(answered, 2)
  const result = planAutomation(attachRuling(confirmedContradiction))
  assert.equal(result.decision, 'investigate')
  assert.equal(result.reason, 'rule-contradicted')
})
