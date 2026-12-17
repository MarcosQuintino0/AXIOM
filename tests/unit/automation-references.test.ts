import assert from 'node:assert/strict'
import test from 'node:test'

import { planAutomation } from '../../src/modules/automation/decision/index.js'
import { canonicalDigest } from '../../src/modules/scenario.js'

const rule = {
  kind: 'contract',
  revision: 'v5',
  ref: 'docs/calculo.md#limite',
  status: 'approved',
  reviewer: 'Product owner',
  expected: 0,
}
const observation = { ...rule, kind: 'response' }
const facts = {
  id: 'API-41',
  product: 'rental',
  criterion: 'C41',
  revision: 'v5',
  layer: 'backend',
  subject: 'balance',
  authorization: 'lab',
  feasibility: 'repeatable',
  value: 'critical',
  observed: 0,
}
const questions = { rule: 'When is the balance zero?' }

function clarification(input: unknown) {
  const result = planAutomation(input)
  assert.equal(result.decision, 'clarify')
  assert.ok(result.followUp)
  return result.followUp
}

function answer(sources: (typeof rule)[], ref = 'reviews/clarification-1') {
  const request = { ...facts, sources, gaps: ['rule'], followUp: { questions } }
  const reply = {
    requestToken: clarification(request).requestToken,
    ref,
    revision: facts.revision,
    reviewer: 'Business analyst',
    status: 'approved',
    answers: { rule: 'The balance is zero for new accounts.' },
  }
  return { ...request, followUp: { questions, reply } }
}

function withRuling(answered: ReturnType<typeof answer>, ref: string) {
  const { replyToken } = clarification(answered)
  assert.ok(replyToken)
  const ruling = { ...rule, ref, replyToken }
  return { ...answered, followUp: { ...answered.followUp, ruling } }
}

test('agreeing observations cannot reuse the same relative path as the approved rule', () => {
  for (const [normative, observed] of [
    [rule.ref, './docs/calculo.md#limite'],
    [rule.ref, 'docs\\.\\calculo.md#limite'],
    [rule.ref, 'docs/archive/../calculo.md#limite'],
    [rule.ref, 'docs//calculo.md#limite'],
    ['calculo.md', './calculo.md'],
    ['decisions/3', '.\\decisions\\3'],
    ['decisions/3', 'decisions/./3'],
  ] as const) {
    const result = planAutomation({
      ...facts,
      sources: [
        { ...rule, ref: normative },
        { ...observation, ref: observed },
      ],
    })
    const pair = `${normative} and ${observed}`
    assert.equal(result.decision, 'clarify', pair)
    assert.equal(result.reason, 'circular-reference', pair)
    assert.ok(!('source' in result), pair)
  }
})

const distinctReferences = [
  [rule.ref, './docs/calculo.md#execucao'],
  ['./docs/calculo.md#limite', 'results/calculo.md#limite'],
  [rule.ref, './docs/calculo.md#Limite'],
  [rule.ref, './results/calculo.md#limite'],
  [rule.ref, '../docs/calculo.md#limite'],
  [rule.ref, '/docs/calculo.md#limite'],
  [rule.ref, './Docs/calculo.md#limite'],
  ['docs/calculo.md', './docs/calculo.md#limite'],
  ['decisions/3', 'decisions\\3'],
  ['issue:3', './issue:3'],
  ['https://example.test/docs/calculo.md', 'https://example.test/docs/./calculo.md'],
  ['//example.test/docs/calculo.md', '//example.test/docs/./calculo.md'],
  ['C:\\docs\\calculo.md', 'C:/docs/calculo.md'],
  ['docs/calculo.md?rev=5', './docs/calculo.md?rev=5'],
] as const

test('distinct evidence origins and anchors leave the approved rule in place', () => {
  for (const [normative, observed] of distinctReferences) {
    const result = planAutomation({
      ...facts,
      sources: [
        { ...rule, ref: normative },
        { ...observation, ref: observed },
      ],
    })
    assert.equal(result.decision, 'automate', `${normative} and ${observed}`)
    assert.equal(result.source, normative)
  }
})

test('a follow-up reply cannot repeat an observation under an equivalent path', () => {
  const answered = answer([observation], '.\\docs\\calculo.md#limite')
  const result = planAutomation(answered)
  assert.equal(result.decision, 'clarify')
  assert.equal(result.reason, 'unresolved:rule')
  assert.deepEqual(result.followUp?.pending, ['rule'])
  assert.equal(result.followUp?.replyToken, undefined)
})

test('a follow-up ruling cannot repeat the reply, observation or existing rule under an equivalent path', () => {
  const candidate = './docs/./calculo.md#limite'
  for (const answered of [answer([], rule.ref), answer([observation]), answer([rule])]) {
    const resumed = withRuling(answered, candidate)
    const result = planAutomation(resumed)
    assert.equal(result.decision, 'clarify')
    assert.equal(result.reason, 'follow-up-ruling-required')
    assert.deepEqual(result.followUp?.pending, [])
    assert.equal(result.followUp?.replyToken, resumed.followUp.ruling.replyToken)
  }
})

test('a separate follow-up ruling still checks the original sources for circular evidence', () => {
  const resumed = withRuling(
    answer([rule, { ...observation, ref: './docs/calculo.md#limite' }]),
    './docs/calculo.md#parecer',
  )
  const result = planAutomation(resumed)
  assert.equal(result.decision, 'clarify')
  assert.equal(result.reason, 'circular-reference')
  assert.equal(result.followUp?.replyToken, resumed.followUp.ruling.replyToken)
})

test('separate follow-up references preserve their original labels and public tokens', () => {
  for (const [normative, observed] of distinctReferences) {
    const answered = answer([{ ...observation, ref: observed }], './docs/./calculo.md#resposta')
    const resumed = withRuling(answered, normative)
    const { ref, kind, revision, reviewer, replyToken } = resumed.followUp.ruling
    const result = planAutomation(resumed)
    const { followUp, ...request } = answered
    assert.equal(result.decision, 'automate', `${normative} and ${observed}`)
    assert.equal(result.source, ref)
    assert.equal(
      followUp.reply.requestToken,
      'question1-' + canonicalDigest({ ...request, followUp: { questions } }),
    )
    assert.equal(replyToken, 'reply1-' + canonicalDigest(followUp.reply))
    assert.equal(result.resolutionToken, replyToken)
    assert.equal(
      result.rulingToken,
      'ruling1-' + canonicalDigest({ ref, kind, revision, reviewer, resolutionToken: replyToken }),
    )
  }
})

test('follow-up compares file anchors literally, with or without a relative prefix', () => {
  for (const ref of [
    'docs/calculo.md#Limite',
    './docs/calculo.md#Limite',
    'docs/./calculo.md#Limite',
  ]) {
    for (const answered of [answer([], rule.ref), answer([observation]), answer([rule])]) {
      const decision = planAutomation(withRuling(answered, ref))
      assert.equal(decision.decision, 'automate', ref)
    }
    const distinctReply = answer([observation], ref)
    assert.ok(clarification(distinctReply).replyToken)
  }
})

test('opaque review labels still cannot repeat the same source under different casing', () => {
  const result = planAutomation(withRuling(answer([], 'Parecer do Produto'), 'PARECER  do produto'))
  assert.equal(result.decision, 'clarify')
  assert.equal(result.reason, 'follow-up-ruling-required')
})

test('absolute document references retain the literal fragment during review', () => {
  for (const doc of ['https://docs.example.test/manual', '/manual.txt', 'C:\\docs\\manual.md']) {
    const answered = answer([], doc + '#Limite')
    assert.equal(planAutomation(withRuling(answered, doc + '#limite')).decision, 'automate')
    assert.equal(planAutomation(withRuling(answered, doc + '#Limite')).decision, 'clarify')
  }
})

test('absolute path and query case remain significant, HTTP server names do not', () => {
  for (const doc of [
    'https://docs.example.test/Manual#limite',
    'https://docs.example.test/v?tipo=Manual',
    '/Manual.txt#limite',
  ]) {
    assert.equal(
      planAutomation(withRuling(answer([], doc), doc.toLowerCase())).decision,
      'automate',
    )
  }
  const original = answer([], 'https://Docs.EXAMPLE.test/Manual#limite')
  assert.equal(
    planAutomation(withRuling(original, 'HTTPS://docs.example.test/Manual#limite')).decision,
    'clarify',
  )
})
