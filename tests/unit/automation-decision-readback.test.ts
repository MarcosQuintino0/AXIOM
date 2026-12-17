import assert from 'node:assert/strict'
import test from 'node:test'

import { planAutomation } from '../../src/modules/automation/decision/index.js'
import { canonicalDigest } from '../../src/modules/scenario.js'

const rule = {
  kind: 'contract',
  revision: 'v3',
  ref: 'contracts/record-position',
  status: 'approved',
  reviewer: 'owner',
  expected: 'B',
}

const facts = {
  id: 'API-31',
  product: 'inventory',
  criterion: 'C31',
  revision: 'v3',
  layer: 'backend',
  subject: 'position',
  authorization: 'lab',
  feasibility: 'repeatable',
  value: 'critical',
  sources: [rule],
}

const readback = { resource: '/records/abc', initial: 'A' }

test('automate carries a canonical fixed resource and its exact initial scalar when declared', () => {
  for (const { resource, initial } of [
    readback,
    { resource: '/records/ABC/part_1.~a-b', initial: false },
    { resource: `/records/${'a'.repeat(231)}`, initial: 0 },
    { resource: '/records/a', initial: '' },
    { resource: '/records/a', initial: 0.5 },
  ]) {
    const result = planAutomation({ ...facts, readback: { resource, initial } })
    assert.equal(result.decision, 'automate')
    assert.deepEqual(result.readback, { resource, initial })
    assert.equal(result.expected, rule.expected)
    assert.equal(result.source, rule.ref)
  }

  for (const layer of ['backend', 'frontend']) {
    const result = planAutomation({ ...facts, layer, subject: 'persistent-position' })
    assert.equal(result.decision, 'automate')
    assert.ok(!('readback' in result))
  }
})

test('rejects malformed readback shapes and accepts the declaration only for backend', () => {
  assert.throws(() => planAutomation({ ...facts, readback, sources: [{ ...rule, expected: -0 }] }))
  assert.throws(
    () => planAutomation({ ...facts, readback: null }),
    /readback cannot be null.*resource and initial.*omit readback/u,
  )
  for (const invalid of [
    [],
    {},
    { resource: readback.resource },
    { ...readback, initial: -0 },
    { ...readback, initial: null },
    { ...readback, initial: [] },
    { ...readback, initial: Number.NaN },
    { ...readback, initial: Infinity },
    { ...readback, initial: Number.MAX_SAFE_INTEGER + 1 },
    { ...readback, initial: 'a'.repeat(2001) },
    { ...readback, expected: 'B' },
  ]) {
    assert.throws(() => planAutomation({ ...facts, readback: invalid }))
  }
  assert.throws(() => planAutomation({ ...facts, layer: 'frontend', readback }), /backend/u)
})

test('requires a canonical path from the origin with at least two safe nonempty segments', () => {
  for (const resource of [
    'https://lab.test/records/abc',
    '//lab.test/records/abc',
    'records/abc',
    '/records',
    '/records/',
    '/records/abc/',
    '/records//abc',
    '/records/./abc',
    '/records/../abc',
    '/records/abc/..',
    '/records/ab%63',
    '/records/ab\\c',
    '/records/café',
    '/records/abc?detail=true',
    '/records/abc#position',
    '/records/abc\n',
    '/records/ab c',
    `/records/${'a'.repeat(232)}`,
  ]) {
    assert.throws(() => planAutomation({ ...facts, readback: { ...readback, resource } }))
  }
})

test('an initial value equal to the expected effect requires clarification', () => {
  for (const expected of ['B', false, 0, '']) {
    const result = planAutomation({
      ...facts,
      sources: [{ ...rule, expected }],
      readback: { ...readback, initial: expected },
    })
    assert.equal(result.decision, 'clarify')
    assert.equal(result.reason, 'unchanged-readback')
    assert.ok(!('readback' in result))
    assert.ok(!('expected' in result))
  }

  const result = planAutomation({
    ...facts,
    sources: [{ ...rule, expected: 0 }],
    readback: { ...readback, initial: '0' },
  })
  assert.equal(result.decision, 'automate')
})

test('prior decisions still hold a request even when the readback value would be unchanged', () => {
  for (const [overrides, decision, reason] of [
    [{ authorization: 'denied' }, 'blocked', 'lab-not-authorized'],
    [{ gaps: ['observation'] }, 'blocked', 'unresolved:observation'],
    [{ feasibility: 'uncontrolled' }, 'blocked', 'uncontrolled-dependency'],
    [{ observed: readback.initial }, 'investigate', 'rule-contradicted'],
    [{ sources: [] }, 'clarify', 'missing-rule-source'],
  ] as const) {
    const result = planAutomation({
      ...facts,
      readback: { ...readback, initial: rule.expected },
      ...overrides,
    })
    assert.equal(result.decision, decision)
    assert.equal(result.reason, reason)
    assert.ok(!('readback' in result))
  }
})

test('edits to the readback invalidate an approved reply and the resolved plan retains the proof', () => {
  const questions = { precondition: 'Is this record isolated?' }
  const request = { ...facts, readback, gaps: ['precondition'], followUp: { questions } }
  const pending = planAutomation(request)
  assert.equal(pending.decision, 'clarify')
  assert.ok(pending.followUp)
  const { requestToken } = pending.followUp
  assert.equal(requestToken, 'question1-' + canonicalDigest(request))

  const reply = {
    requestToken,
    ref: 'reviews/isolation',
    revision: facts.revision,
    reviewer: 'analyst',
    status: 'approved',
    answers: { precondition: 'The record belongs to this scenario.' },
  }
  const ruling = {
    replyToken: 'reply1-' + canonicalDigest(reply),
    kind: 'decision',
    ref: 'reviews/approved-isolation',
    revision: facts.revision,
    reviewer: 'quality lead',
    status: 'approved',
    expected: rule.expected,
  }
  const approved = { ...request, followUp: { questions, reply, ruling } }
  const plan = planAutomation(approved)
  assert.equal(plan.decision, 'automate')
  assert.deepEqual(plan.readback, readback)

  for (const edited of [
    undefined,
    { ...readback, resource: '/records/xyz' },
    { ...readback, initial: 'C' },
  ]) {
    const stale = planAutomation({ ...approved, readback: edited })
    assert.equal(stale.decision, 'clarify')
    assert.equal(stale.reason, 'unresolved:precondition')
    assert.ok(stale.followUp)
    assert.notEqual(stale.followUp.requestToken, requestToken)
  }
})
