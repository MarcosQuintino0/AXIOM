import assert from 'node:assert/strict'
import test from 'node:test'

import { planAutomation } from '../../src/modules/automation/decision/index.js'
import { canonicalDigest } from '../../src/modules/scenario.js'

const rule = {
  kind: 'contract',
  ref: 'contracts/parcel#dispatch',
  revision: 'v3',
  status: 'approved',
  reviewer: 'Product owner',
  expected: 'dispatched',
}
const readback = { resource: '/parcels/P07', initialFrom: 'precondition' }
const questions = {
  precondition: 'What is the stored state of parcel P07 before dispatch?',
  input: 'Which dispatch method is recorded for this shipment?',
}
const request = {
  id: 'API-37',
  product: 'shipments',
  criterion: 'dispatch-persistence',
  revision: 'v3',
  layer: 'backend',
  subject: 'state',
  authorization: 'lab',
  feasibility: 'repeatable',
  value: 'critical',
  sources: [rule],
  readback,
  gaps: ['precondition', 'input'],
  followUp: { questions },
}
const requestToken = 'question1-' + canonicalDigest(request)
const method = 'Standard'
type Scalar = boolean | number | string

function clarification(input: unknown) {
  const decision = planAutomation(input)
  assert.equal(decision.decision, 'clarify')
  assert.ok(decision.followUp)
  assert.ok(!('expected' in decision))
  assert.ok(!('readback' in decision))
  return { reason: decision.reason, ...decision.followUp }
}

function replyFor(answers: Record<string, unknown>, status = 'approved') {
  return {
    requestToken,
    ref: 'records/parcel-P07#confirmation',
    revision: request.revision,
    reviewer: 'Warehouse lead',
    status,
    answers,
  }
}

function rulingFor(reply: ReturnType<typeof replyFor>, expected: Scalar = rule.expected) {
  return {
    replyToken: 'reply1-' + canonicalDigest(reply),
    kind: 'decision',
    ref: 'reviews/dispatch-P07',
    revision: request.revision,
    reviewer: 'QA reviewer',
    status: 'approved',
    expected,
  }
}

test('binds a declared resource while waiting for the written initial-state confirmation', () => {
  const opened = clarification(request)
  assert.equal(opened.requestToken, requestToken)
  assert.deepEqual(opened.questions, questions)
  assert.deepEqual(opened.pending, ['precondition', 'input'])
  assert.equal(opened.replyToken, undefined)

  const incomplete = { ...request, followUp: { questions: { input: questions.input } } }
  const reply = {
    ...replyFor({ precondition: { readbackInitial: 'packed' }, input: method }),
    requestToken: 'question1-' + canonicalDigest(incomplete),
  }
  const missing = clarification({
    ...incomplete,
    followUp: { ...incomplete.followUp, reply, ruling: rulingFor(reply) },
  })
  assert.equal(missing.reason, 'follow-up-question-required')
  assert.ok(missing.pending.includes('precondition'))
  assert.equal(missing.replyToken, undefined)
})

test('requires both approved answers and an independent ruling before carrying the exact state', () => {
  for (const readbackInitial of ['packed', '', false, 0]) {
    const reply = replyFor({ precondition: { readbackInitial }, input: method })
    const followUp = { questions, reply }
    const answered = clarification({ ...request, followUp })
    const ruling = rulingFor(reply)
    assert.equal(answered.reason, 'follow-up-ruling-required')
    assert.equal(answered.requestToken, requestToken)
    assert.equal(answered.replyToken, ruling.replyToken)
    assert.deepEqual(answered.pending, [])

    const reviewed = planAutomation({ ...request, followUp: { ...followUp, ruling } })
    assert.equal(reviewed.decision, 'automate')
    assert.equal(reviewed.expected, rule.expected)
    assert.equal(reviewed.source, rule.ref)
    assert.equal(reviewed.resolutionToken, ruling.replyToken)
    assert.deepEqual(reviewed.readback, { resource: readback.resource, initial: readbackInitial })
  }
})

test('cannot use the initial-state confirmer as the author of the ruling', () => {
  const reply = replyFor({ precondition: { readbackInitial: 'packed' }, input: method })
  const ruling = { ...rulingFor(reply), reviewer: reply.reviewer }
  const result = clarification({ ...request, followUp: { questions, reply, ruling } })
  assert.equal(result.reason, 'follow-up-ruling-required')
  assert.equal(result.replyToken, ruling.replyToken)
  assert.deepEqual(result.pending, [])
})

test('keeps incomplete and draft replies pending even when a ruling is attached', () => {
  for (const [reply, pending, reason] of [
    [replyFor({ input: method }), ['precondition'], 'unresolved:precondition'],
    [replyFor({ precondition: { readbackInitial: false } }), ['input'], 'unresolved:input'],
    [
      replyFor({ precondition: { readbackInitial: false }, input: method }, 'draft'),
      ['precondition', 'input'],
      'follow-up-reply-draft',
    ],
  ] as const) {
    const ruling = rulingFor(reply)
    const result = clarification({ ...request, followUp: { questions, reply, ruling } })
    assert.equal(result.reason, reason)
    assert.deepEqual(result.pending, pending)
    assert.equal(result.requestToken, requestToken)
    assert.equal(result.replyToken, undefined)
  }
})

test('requires a new ruling after the confirmed initial state changes', () => {
  const firstReply = replyFor({ precondition: { readbackInitial: 0 }, input: method })
  const ruling = rulingFor(firstReply)
  const reply = replyFor({ precondition: { readbackInitial: '0' }, input: method })
  const result = clarification({ ...request, followUp: { questions, reply, ruling } })
  assert.equal(result.reason, 'follow-up-ruling-required')
  assert.equal(result.requestToken, requestToken)
  assert.notEqual(result.replyToken, ruling.replyToken)
  assert.equal(result.replyToken, rulingFor(reply).replyToken)

  const reviewed = planAutomation({
    ...request,
    followUp: { questions, reply, ruling: rulingFor(reply) },
  })
  assert.equal(reviewed.decision, 'automate')
  assert.deepEqual(reviewed.readback, { resource: readback.resource, initial: '0' })
})

test('invalidates prior confirmation when the declared resource or written question changes', () => {
  const reply = replyFor({ precondition: { readbackInitial: 'packed' }, input: method })
  const ruling = rulingFor(reply)
  const approved = { ...request, followUp: { questions, reply, ruling } }
  for (const edited of [
    { ...approved, readback: { ...readback, resource: '/parcels/P09' } },
    {
      ...approved,
      followUp: {
        ...approved.followUp,
        questions: { ...questions, precondition: 'What is the state of P07 before packing?' },
      },
    },
  ]) {
    const result = clarification(edited)
    assert.notEqual(result.requestToken, requestToken)
    assert.equal(result.replyToken, undefined)
    assert.deepEqual(result.pending, request.gaps)
  }
})

test('requires distinct before and after states using exact scalar equality', () => {
  for (const [initial, expected, decision] of [
    [0, 0, 'clarify'],
    [false, false, 'clarify'],
    ['', '', 'clarify'],
    ['0', 0, 'automate'],
  ] as const) {
    const scenario = { ...request, sources: [{ ...rule, expected }] }
    const reply = {
      ...replyFor({ precondition: { readbackInitial: initial }, input: method }),
      requestToken: 'question1-' + canonicalDigest(scenario),
    }
    const followUp = { questions, reply, ruling: rulingFor(reply, expected) }
    const result = planAutomation({ ...scenario, followUp })
    assert.equal(result.decision, decision)
    if (result.decision === 'clarify') {
      assert.equal(result.reason, 'unchanged-readback')
      assert.ok(!('readback' in result))
    }
  }
})

test('rejects incompatible or malformed deferred readback declarations', () => {
  for (const overrides of [
    { layer: 'frontend' },
    { gaps: ['input'] },
    { readback: { ...readback, initial: 'packed' } },
    { readback: { ...readback, initialFrom: 'input' } },
    { readback: { ...readback, resource: '/parcels/P07?state=full' } },
  ]) {
    assert.throws(() => planAutomation({ ...request, ...overrides }))
  }
})

test('rejects ambiguous answer shapes and typed confirmations outside the declared precondition', () => {
  for (const precondition of [
    'packed',
    0,
    {},
    { readbackInitial: null },
    { readbackInitial: -0 },
    { readbackInitial: Number.NaN },
    { readbackInitial: ['packed'] },
    { readbackInitial: 'packed', note: 'Ready to dispatch' },
  ]) {
    const reply = replyFor({ precondition, input: method })
    assert.throws(() => planAutomation({ ...request, followUp: { questions, reply } }))
  }

  const typed = { readbackInitial: 'packed' }
  const reply = replyFor({ precondition: typed, input: method })
  for (const fixed of [undefined, { resource: readback.resource, initial: 'packed' }]) {
    assert.throws(() =>
      planAutomation({ ...request, readback: fixed, followUp: { questions, reply } }),
    )
  }
  assert.throws(() =>
    planAutomation({
      ...request,
      followUp: { questions, reply: replyFor({ precondition: typed, input: typed }) },
    }),
  )
})
