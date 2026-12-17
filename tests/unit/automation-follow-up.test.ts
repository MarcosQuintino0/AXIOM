import assert from 'node:assert/strict'
import test from 'node:test'

import { planAutomation } from '../../src/modules/automation/decision/index.js'
import { canonicalDigest } from '../../src/modules/scenario.js'

const snapshot = {
  kind: 'snapshot',
  ref: 'results/check-1',
  revision: 'v5',
  status: 'approved',
  expected: false,
}
const source = {
  ...snapshot,
  kind: 'contract',
  ref: 'contracts/C41',
  reviewer: 'Product owner',
}
const ruleWithoutExpectation = { ...source, expected: undefined }
const questions: Record<string, string> = {
  rule: 'Which purchase history and renewal settings qualify for the introductory offer?',
  input: 'How many previous purchases did this customer have at checkout?',
  precondition: 'Is automatic renewal turned off?',
}
const answers = {
  rule: 'The offer requires both zero previous purchases and automatic renewal enabled.',
  input: 'This customer had zero previous purchases at checkout.',
  precondition: 'Automatic renewal is disabled for this case.',
}
type Gap = keyof typeof answers
const gaps: Gap[] = ['rule', 'input', 'precondition']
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
  sources: [snapshot],
  observed: false,
  gaps,
  followUp: { questions },
}

function clarification(input: unknown) {
  const result = planAutomation(input)
  assert.equal(result.decision, 'clarify')
  const { followUp } = result
  assert.ok(followUp)
  assert.ok(!('expected' in result))
  assert.ok(!('source' in result))
  assert.ok(!('resolutionToken' in result))
  return { ...result, followUp }
}

function replyTo(request: unknown, suppliedAnswers: Partial<typeof answers> = answers) {
  return {
    requestToken: clarification(request).followUp.requestToken,
    ref: 'reviews/clarification-1',
    revision: 'v5',
    reviewer: 'Business analyst',
    status: 'approved',
    answers: suppliedAnswers,
  }
}

function withRuling(
  overrides: Record<string, unknown> & { gaps?: Gap[] } = {},
  expected: unknown = false,
) {
  const requestedGaps = overrides.gaps ?? original.gaps
  const scopedQuestions = Object.fromEntries(requestedGaps.map((gap) => [gap, questions[gap]]))
  const scopedAnswers = Object.fromEntries(requestedGaps.map((gap) => [gap, answers[gap]]))
  const request = { ...original, ...overrides, followUp: { questions: scopedQuestions } }
  const reply = replyTo(request, scopedAnswers)
  const answered = { ...request, followUp: { questions: scopedQuestions, reply } }
  const { replyToken } = clarification(answered).followUp
  assert.ok(replyToken)
  const ruling = {
    replyToken,
    kind: 'decision',
    ref: 'decisions/eligibility-review',
    revision: 'v5',
    reviewer: 'Quality lead',
    status: 'approved',
    expected,
  }
  return { ...request, followUp: { ...answered.followUp, ruling } }
}

test('requests carry all gaps and tokens ignore property order and reply or ruling data', () => {
  const { followUp } = clarification(original)
  assert.deepEqual(followUp, {
    requestToken: 'question1-' + canonicalDigest(original),
    questions,
    pending: original.gaps,
  })
  assert.match(followUp.requestToken, /^question1-[a-f0-9]{64}$/u)

  const reorderedQuestions = Object.fromEntries(Object.entries(questions).reverse())
  const reorderedRequest = Object.fromEntries(Object.entries(original).reverse())
  const reply = replyTo(original)
  const { followUp: reordered } = clarification({
    ...reorderedRequest,
    followUp: { questions: reorderedQuestions, reply },
  })
  assert.equal(reordered.requestToken, followUp.requestToken)
  assert.deepEqual(reordered.pending, [])
  assert.match(reordered.replyToken ?? '', /^reply1-[a-f0-9]{64}$/u)
  assert.equal(reordered.replyToken, 'reply1-' + canonicalDigest(reply))
})

test('an approved partial reply only leaves unanswered gaps pending', () => {
  const reply = replyTo(original, { input: answers.input, rule: ' ' })
  const result = clarification({
    ...original,
    followUp: { questions, reply },
  })
  assert.equal(result.reason, 'unresolved:rule,precondition')
  assert.deepEqual(result.followUp.pending, ['rule', 'precondition'])
  assert.equal(result.followUp.requestToken, reply.requestToken)
  assert.ok(!('replyToken' in result.followUp))
})

test('absent and blank questions are diagnosed even before a response', () => {
  for (const incomplete of [{ input: questions.input }, { ...questions, precondition: ' \t ' }]) {
    const request = { ...original, followUp: { questions: incomplete } }
    const initial = clarification(request)
    assert.equal(initial.reason, 'follow-up-question-required')
    assert.deepEqual(initial.followUp.pending, original.gaps)

    const reply = replyTo(request, { input: answers.input })
    const result = clarification({ ...request, followUp: { questions: incomplete, reply } })
    assert.equal(result.reason, 'follow-up-question-required')
    assert.deepEqual(result.followUp.pending, ['rule', 'precondition'])
    assert.equal(result.followUp.requestToken, reply.requestToken)
    assert.ok(!('replyToken' in result.followUp))
  }
})

test('questions outside the requested gaps are diagnosed before and after a reply', () => {
  const outside = { ...questions, observation: 'Where is the flag shown?' }
  const request = { ...original, followUp: { questions: outside } }
  const initial = clarification(request)
  const reply = replyTo(request, { input: answers.input })
  const answered = clarification({ ...request, followUp: { questions: outside, reply } })

  assert.equal(initial.reason, 'follow-up-question-out-of-scope')
  assert.equal(answered.reason, initial.reason)
  assert.equal(answered.followUp.requestToken, initial.followUp.requestToken)
  assert.deepEqual(answered.followUp.questions, outside)
  assert.deepEqual(answered.followUp.pending, original.gaps)
  assert.ok(!('replyToken' in answered.followUp))
})

test('out-of-scope answers keep the reply pending with a distinct reason', () => {
  const reply = replyTo(original, { input: answers.input })
  const result = clarification({
    ...original,
    followUp: {
      questions,
      reply: { ...reply, answers: { ...reply.answers, observation: 'The flag is enabled.' } },
    },
  })

  assert.equal(result.reason, 'follow-up-answer-out-of-scope')
  assert.deepEqual(result.followUp.pending, original.gaps)
  assert.equal(result.followUp.requestToken, reply.requestToken)
  assert.ok(!('replyToken' in result.followUp))
})

test('matching tokens and a ruling never authorize out-of-scope questions or answers', () => {
  const complete = withRuling({ sources: [] })
  assert.equal(planAutomation(complete).decision, 'automate')
  const { followUp, ...request } = complete
  for (const [field, reason] of [
    ['questions', 'follow-up-question-out-of-scope'],
    ['answers', 'follow-up-answer-out-of-scope'],
  ] as const) {
    const written =
      field === 'questions' ? { ...questions, observation: 'Which label?' } : questions
    const supplied = field === 'answers' ? { ...answers, observation: 'Inactive' } : answers
    const requestToken =
      'question1-' + canonicalDigest({ ...request, followUp: { questions: written } })
    const reply = { ...followUp.reply, requestToken, answers: supplied }
    const ruling = { ...followUp.ruling, replyToken: 'reply1-' + canonicalDigest(reply) }
    const result = clarification({ ...request, followUp: { questions: written, reply, ruling } })
    assert.equal(result.reason, reason)
    assert.equal(result.followUp.requestToken, requestToken)
    assert.deepEqual(result.followUp.pending, gaps)
    assert.ok(!('replyToken' in result.followUp))
  }
})

test('a draft reply is identified while approval is still pending', () => {
  const reply = replyTo(original, { input: answers.input })
  const result = clarification({
    ...original,
    followUp: { questions, reply: { ...reply, status: 'draft' } },
  })
  assert.equal(result.reason, 'follow-up-reply-draft')
  assert.deepEqual(result.followUp.pending, original.gaps)
  assert.equal(result.followUp.requestToken, reply.requestToken)
  assert.ok(!('replyToken' in result.followUp))
})

test('changes in request content invalidate a submitted reply', () => {
  const complete = withRuling()
  const edited = [
    { id: 'API-42' },
    { product: 'other' },
    { revision: 'v6' },
    { criterion: 'C42' },
    { observed: null },
    { observed: true },
    { sources: [{ ...snapshot, expected: true }] },
    { sources: [snapshot, source] },
    { gaps: ['rule'] },
    { followUp: { ...complete.followUp, questions: { ...questions, rule: 'What changed?' } } },
  ]
  for (const edit of edited) {
    const { followUp } = clarification({ ...complete, ...edit })
    assert.notEqual(followUp.requestToken, complete.followUp.reply.requestToken)
    assert.equal(followUp.replyToken, undefined)
    assert.ok(followUp.pending.length > 0)
  }
})

test('requires an approved same-revision reply with a reviewer and original written reference', () => {
  for (const kind of ['snapshot', 'implementation', 'response']) {
    const request = { ...original, sources: [{ ...snapshot, kind }] }
    const reply = replyTo(request)
    for (const edit of [
      { revision: 'v4' },
      { revision: undefined },
      { ref: snapshot.ref.toUpperCase() },
      { requestToken: 'another-question' },
      { reviewer: '  ' },
    ]) {
      const result = clarification({
        ...request,
        followUp: { questions, reply: { ...reply, ...edit } },
      })
      assert.equal(result.reason, 'unresolved:rule,input,precondition')
      assert.deepEqual(result.followUp.pending, original.gaps)
      assert.ok(!('replyToken' in result.followUp))
    }
  }
})

test('an approved complete reply leaves the rule open until an independent ruling arrives', () => {
  const complete = withRuling()
  const { reply, ruling } = complete.followUp
  const originalRequest = { ...original, sources: [snapshot, source] }
  const originalRuling = withRuling({ sources: originalRequest.sources })
  for (const edit of [
    { status: 'draft' },
    { ref: reply.ref },
    { ref: snapshot.ref },
    { revision: 'v4' },
    { revision: undefined },
    { reviewer: reply.reviewer.toLowerCase() },
    { reviewer: '  ' },
    { replyToken: 'reply1-old' },
    { expected: undefined },
  ]) {
    const result = clarification({
      ...complete,
      followUp: { questions, reply, ruling: { ...ruling, ...edit } },
    })
    assert.equal(result.reason, 'follow-up-ruling-required')
    assert.deepEqual(result.followUp.pending, [])
    assert.equal(result.followUp.replyToken, ruling.replyToken)
  }
  const sameNormativeRef = clarification({
    ...originalRuling,
    followUp: {
      ...originalRuling.followUp,
      ruling: { ...originalRuling.followUp.ruling, ref: source.ref },
    },
  })
  assert.equal(sameNormativeRef.reason, 'follow-up-ruling-required')
  const noRuling = clarification({ ...complete, followUp: { questions, reply } })
  assert.equal(noRuling.reason, 'follow-up-ruling-required')
})

test('changes to the approved reply invalidate a ruling without changing the request token', () => {
  const complete = withRuling()
  const { reply, ruling } = complete.followUp
  const changed = { ...reply, answers: { ...answers, input: 'A person with a trial account.' } }
  const result = clarification({ ...complete, followUp: { questions, reply: changed, ruling } })
  assert.equal(result.followUp.requestToken, reply.requestToken)
  assert.notEqual(result.followUp.replyToken, ruling.replyToken)
  assert.equal(result.reason, 'follow-up-ruling-required')
})

test('removing all declared gaps cannot make a stale follow-up bypass its review', () => {
  const complete = withRuling({ sources: [source] })
  for (const gaps of [undefined, []]) {
    const result = clarification({ ...complete, gaps })
    assert.equal(result.reason, 'follow-up-without-gaps')
    assert.notEqual(result.followUp.requestToken, complete.followUp.reply.requestToken)
    assert.ok(!('replyToken' in result.followUp))
  }
})

test('rulings add an oracle and return the resolution token with an approved repeatable case', () => {
  for (const expected of [false, 0, '']) {
    const complete = withRuling({ observed: expected, sources: [] }, expected)
    const plan = planAutomation(complete)
    const { ref, replyToken } = complete.followUp.ruling
    assert.equal(plan.decision, 'automate')
    assert.equal(plan.expected, expected)
    assert.equal(plan.source, ref)
    assert.equal(plan.resolutionToken, replyToken)
  }
  const complete = withRuling({ sources: [snapshot, source] })
  const plan = planAutomation(complete)
  assert.equal(plan.decision, 'automate')
  assert.equal(plan.source, source.ref)
})

test('an independent ruling supplies the missing expectation for a single open rule', () => {
  const complete = withRuling({ sources: [snapshot, ruleWithoutExpectation], gaps: ['rule'] })
  const { followUp, ...request } = complete
  const answered = {
    ...request,
    followUp: { questions: followUp.questions, reply: followUp.reply },
  }
  assert.equal(clarification(answered).reason, 'follow-up-ruling-required')

  const plan = planAutomation(complete)
  assert.equal(plan.decision, 'automate')
  assert.equal(plan.expected, false)
  assert.equal(plan.source, followUp.ruling.ref)
  assert.equal(plan.resolutionToken, followUp.ruling.replyToken)
  assert.equal(clarification({ ...complete, sources: [snapshot] }).reason, 'unresolved:rule')
})

test('input and precondition replies require an original approved normative source', async (t) => {
  const gapSets: Gap[][] = [['input'], ['precondition'], ['input', 'precondition']]
  for (const gaps of gapSets) {
    for (const [evidence, sources, reason] of [
      ['no sources', [], 'missing-rule-source'],
      ['descriptive evidence', [snapshot], 'no-independent-source'],
      ['a draft rule', [{ ...source, status: 'draft' }], 'no-approved-rule'],
      ['an obsolete rule', [{ ...source, status: 'obsolete' }], 'no-approved-rule'],
    ] as const) {
      await t.test(`${gaps.join(', ')} with ${evidence}`, () => {
        const complete = withRuling({ gaps, sources })
        const result = clarification(complete)
        assert.equal(result.reason, reason)
        assert.deepEqual(result.followUp.pending, [])
        assert.equal(result.followUp.replyToken, complete.followUp.ruling.replyToken)
        assert.ok(!('rulingToken' in result))
      })
    }
  }
})

test('rulings about input or preconditions still have to agree with the established expectation', () => {
  const request = { sources: [source], gaps: ['input', 'precondition'] satisfies Gap[] }
  const complete = withRuling(request)
  assert.partialDeepStrictEqual(planAutomation(complete), {
    decision: 'automate',
    expected: source.expected,
    source: source.ref,
    resolutionToken: complete.followUp.ruling.replyToken,
  })
  assert.equal(clarification(withRuling(request, true)).reason, 'conflicting-expectations')
})

test('a ruling about input or preconditions cannot supply a missing expected value', () => {
  const complete = withRuling({
    sources: [ruleWithoutExpectation],
    gaps: ['input', 'precondition'],
  })
  assert.equal(clarification(complete).reason, 'incomplete-review')
})

test('a known normative conflict stays visible even for an otherwise dispensable task', () => {
  for (const value of [{ value: 'duplicate', duplicateOf: 'API-40' }, { value: 'one-off' }]) {
    const ruling = withRuling({ ...value, sources: [source], gaps: ['precondition'] }, true)
    const conflict = clarification(ruling)
    assert.equal(conflict.reason, 'conflicting-expectations')
    assert.equal(conflict.followUp.replyToken, ruling.followUp.ruling.replyToken)
    const sources = [source, { ...ruleWithoutExpectation, ref: 'contracts/incomplete' }]
    const partial = withRuling({ ...value, sources, gaps: ['precondition'] }, true)
    assert.equal(clarification(partial).reason, 'conflicting-expectations')
    const incomplete = withRuling({ ...value, sources, gaps: ['precondition'] })
    assert.equal(clarification(incomplete).reason, 'incomplete-review')
    const direct = planAutomation({
      ...original,
      ...value,
      gaps: [],
      followUp: undefined,
      sources: [...sources, { ...source, ref: 'contracts/other', expected: true }],
    })
    assert.equal(direct.decision, 'clarify')
    assert.equal(direct.reason, 'conflicting-expectations')
    const disputed = planAutomation({
      ...original,
      ...value,
      gaps: [],
      followUp: undefined,
      sources: [{ ...source, status: 'conflict' }],
    })
    assert.equal(disputed.decision, 'clarify')
    assert.equal(disputed.reason, 'conflicting-rules')
  }
})

test('a ruling cannot resolve a rule while another declared gap is unanswered', () => {
  const complete = withRuling({ sources: [ruleWithoutExpectation] })
  const { followUp } = complete
  const reply = { ...followUp.reply, answers: { rule: answers.rule } }
  const result = clarification({ ...complete, followUp: { ...followUp, reply } })
  assert.equal(result.reason, 'unresolved:input,precondition')
  assert.deepEqual(result.followUp.pending, ['input', 'precondition'])
})

test('a single open rule still needs independent sources and matching behavior', () => {
  const circular = withRuling({
    sources: [ruleWithoutExpectation, { ...snapshot, ref: './' + source.ref }],
  })
  assert.equal(clarification(circular).reason, 'circular-reference')

  const mismatch = planAutomation(withRuling({ sources: [ruleWithoutExpectation], observed: true }))
  assert.equal(mismatch.decision, 'investigate')
  assert.equal(mismatch.reason, 'rule-contradicted')
  assert.ok(!('expected' in mismatch))
})

test('the original normative evidence must still be complete, current and consistent', () => {
  for (const [sources, reason] of [
    [[{ ...source, expected: true }], 'conflicting-expectations'],
    [[{ ...ruleWithoutExpectation, reviewer: undefined }], 'incomplete-review'],
    [[ruleWithoutExpectation, { ...source, ref: 'contracts/other' }], 'incomplete-review'],
    [
      [ruleWithoutExpectation, { ...ruleWithoutExpectation, ref: 'contracts/other' }],
      'incomplete-review',
    ],
    [[{ ...ruleWithoutExpectation, revision: 'v4' }], 'revision-mismatch'],
    [[ruleWithoutExpectation, { ...source, status: 'conflict' }], 'conflicting-rules'],
    [[source, { ...snapshot, ref: source.ref }], 'circular-reference'],
  ] as const) {
    const complete = withRuling({ sources })
    const result = clarification(complete)
    assert.equal(result.reason, reason)
    assert.equal(result.followUp.replyToken, complete.followUp.ruling.replyToken)
  }
})

test('the old behavior and feasibility checks still decide whether to generate', () => {
  for (const [overrides, status, reason] of [
    [{ observed: true }, 'investigate', 'rule-contradicted'],
    [
      { sources: [{ ...snapshot, kind: 'response', expected: true }] },
      'investigate',
      'rule-contradicted',
    ],
    [
      { sources: [{ ...snapshot, kind: 'implementation', expected: true }] },
      'clarify',
      'unverified-behavior',
    ],
    [{ value: 'duplicate', duplicateOf: 'API-40' }, 'skip', 'covered-by:API-40'],
    [{ value: 'one-off' }, 'skip', 'no-repeat-value'],
    [{ feasibility: 'subjective' }, 'manual', 'human-judgment'],
    [{ feasibility: 'uncontrolled' }, 'blocked', 'uncontrolled-dependency'],
    [{ feasibility: 'unknown' }, 'clarify', 'missing-assessment'],
  ] as const) {
    const decision = planAutomation(withRuling(overrides))
    assert.equal(decision.decision, status)
    assert.equal(decision.reason, reason)
    assert.ok(!('expected' in decision))
    assert.ok(!('source' in decision))
    assert.ok(!('resolutionToken' in decision))
  }
})

test('authorization and missing observations block regardless of reply and ruling', () => {
  const complete = withRuling()
  const unauthorized = planAutomation({ ...complete, authorization: 'unknown' })
  assert.equal(unauthorized.decision, 'blocked')
  assert.equal(unauthorized.reason, 'lab-not-authorized')
  const unobserved = planAutomation({
    ...complete,
    gaps: [...original.gaps, 'observation'],
    followUp: { ...complete.followUp, questions: { ...questions, observation: 'Did this run?' } },
  })
  assert.equal(unobserved.decision, 'blocked')
  assert.match(unobserved.reason, /observation/u)
  for (const decision of [unauthorized, unobserved]) {
    assert.ok(!('followUp' in decision))
    assert.ok(!('expected' in decision))
  }
})

test('rejects attempts to put an assertion in the reply or to reclassify behavior as a ruling', () => {
  const { followUp, ...request } = withRuling()
  const { questions, reply, ruling } = followUp
  for (const edit of [
    { reply: { ...reply, expected: 90 } },
    { reply: { ...reply, answers: { input: 90 } } },
    { ruling: { ...ruling, kind: 'response' } },
    { ruling: { ...ruling, expected: { allowed: true } } },
  ]) {
    assert.throws(() =>
      planAutomation({ ...request, followUp: { questions, reply, ruling, ...edit } }),
    )
  }
})

const formula = { ...ruleWithoutExpectation, expectedOrigin: 'after-reply' }

test('an approved formula can await missing inputs without treating the answer as a rule', () => {
  for (const gap of ['input', 'precondition'] as const) {
    const facts = withRuling({ sources: [formula], gaps: [gap] })
    const decision = planAutomation(facts)
    assert.equal(decision.decision, 'automate')
    assert.equal(decision.expected, false)
    assert.equal(decision.requiresReview, true)
    assert.equal(decision.derivedExpectation, true)
    assert.equal(decision.source, formula.ref)
    assert.ok(decision.rulingToken)
    assert.equal(decision.resolutionToken, facts.followUp.ruling.replyToken)
    assert.equal(
      planAutomation({ ...facts, sources: [ruleWithoutExpectation] }).decision,
      'clarify',
    )
    assert.equal(
      planAutomation(withRuling({ sources: [formula], gaps: [gap], observed: true })).decision,
      'investigate',
    )
  }
})

test('a deferred calculation still needs a single current reviewed formula and a separate ruling', () => {
  const scoped: Gap[] = ['input']
  for (const sources of [
    [{ ...formula, reviewer: undefined }],
    [{ ...formula, revision: 'old' }],
    [{ ...formula, status: 'draft' }],
    [{ ...formula, status: 'obsolete' }],
    [{ ...formula, status: 'conflict' }],
    [formula, { ...source, ref: 'other-rule' }],
    [formula, { ...snapshot, ref: formula.ref }],
    [formula, { ...formula, ref: 'another-formula' }],
  ]) {
    assert.equal(planAutomation(withRuling({ sources, gaps: scoped })).decision, 'clarify')
  }
  const prereq = { ...original, sources: [formula], gaps: [], followUp: undefined }
  assert.equal(planAutomation(prereq).decision, 'clarify')
  for (const bad of [
    { ...formula, kind: 'response' },
    { ...formula, expected: false },
  ]) {
    assert.throws(() => planAutomation({ ...prereq, sources: [bad] }), /Expectation origin/)
  }
})
