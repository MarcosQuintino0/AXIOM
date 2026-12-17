import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { Ajv } from 'ajv'

import { loadCatalog } from '../../scripts/observatory/catalog.js'
import { contractFile } from '../../scripts/observatory/validation.js'
import { planAutomation } from '../../src/modules/automation/decision/index.js'
import { parseFacts } from '../../src/modules/automation/decision/input.js'
import { present, record } from '../support/fixtures.js'

const root = fileURLToPath(new URL('../../', import.meta.url))
const skill = present(loadCatalog(root).find(({ name }) => name === 'qa-automatizar'))

function example(id: string) {
  const entry = present(skill.cases.find((item) => item.id === id))
  return { input: record(entry.input), output: record(entry.output) }
}

const validator = new Ajv({ strict: true, ownProperties: true })
const contracts = join(root, 'skills', skill.name, 'contracts')
const validateInput = validator.compile(contractFile(join(contracts, 'input.schema.json')))
const validateOutput = validator.compile(contractFile(join(contracts, 'output.schema.json')))
const regression = example('automatizar-behavior')
const approved = example('automatizar-preventive-approved')
const blocked = example('automatizar-preventive-blocked')

test('the preventive examples match the decision engine and preserve the approved source and value', () => {
  for (const { input, output } of [approved, blocked]) {
    assert.ok(validateInput(input))
    assert.ok(validateOutput(output))
    const decision = planAutomation(input)
    assert.equal(output.id, decision.id)
    assert.deepEqual(
      output.assessment,
      decision.decision === 'automate'
        ? { decision: decision.decision, expected: decision.expected, source: decision.source }
        : { decision: decision.decision },
    )
  }
})

test('the regression summary still requires a confirmed finding and a fixed retest', () => {
  assert.ok(validateInput(regression.input))
  assert.ok(validateOutput(regression.output))
  assert.equal(regression.output.validated, false)
  for (const edit of [
    { review: 'pending' },
    { retest: 'still-failing' },
    { candidatePassed: 'true' },
  ]) {
    assert.equal(validateInput({ ...regression.input, ...edit }), false)
  }
})

test('the contract rejects mixed flows and prevents unsupported preventive approval claims', () => {
  assert.equal(validateInput({ ...regression.input, ...approved.input }), false)
  assert.equal(validateOutput({ ...regression.output, ...approved.output }), false)
  assert.equal(validateInput({ ...approved.input, authorization: 'production' }), false)
  assert.equal(validateInput({ ...approved.input, sources: [{ kind: 'contract' }] }), false)
  assert.equal(validateInput({ ...blocked.input, gaps: ['observation', 'observation'] }), false)
  assert.equal(validateOutput({ ...approved.output, validated: true }), false)
  assert.equal(
    validateOutput({ ...approved.output, assessment: { decision: 'automate', expected: 12 } }),
    false,
  )
  assert.equal(
    validateOutput({ ...blocked.output, assessment: { decision: 'blocked', expected: true } }),
    false,
  )
})

const normativeSource = {
  kind: 'contract',
  ref: 'rules/fee.md',
  revision: '2026-12',
  status: 'approved',
  reviewer: 'Product owner',
}
const entity = { field: 'order.id', value: 0 }
const readback = { resource: '/orders/example', initial: 0 }
const questions = { precondition: 'Which delivery tier applies?' }
const reply = {
  requestToken: 'request-token',
  ref: 'answers/tier.md',
  revision: normativeSource.revision,
  reviewer: 'Case owner',
  status: 'approved',
  answers: { precondition: 'Express' },
}
const ruling = {
  replyToken: 'reply-token',
  kind: 'decision',
  ref: 'rulings/fee.md',
  revision: normativeSource.revision,
  reviewer: 'Independent reviewer',
  status: 'approved',
  expected: 12,
}
const measurement = {
  requestToken: reply.requestToken,
  ref: 'captures/fee.json',
  revision: normativeSource.revision,
  observed: null,
}
const continuation = { questions, reply, ruling, measurement }
const nativeFacts = {
  ...approved.input,
  entity,
  readback,
  gaps: ['precondition'],
  sources: [{ ...normativeSource, expectedOrigin: 'after-reply' }],
  followUp: continuation,
}

test('the preventive input accepts native evidence and each stage of a clarification', () => {
  for (const followUp of [{ questions }, { questions, reply }, continuation]) {
    const facts = { ...nativeFacts, followUp }
    assert.ok(validateInput(facts), validator.errorsText(validateInput.errors))
    const parsed = parseFacts(facts)
    assert.deepEqual(parsed.entity, entity)
    assert.deepEqual(parsed.readback, readback)
    assert.deepEqual(parsed.followUp?.questions, questions)
    assert.equal(parsed.sources[0]?.expectedOrigin, 'after-reply')
  }
  const parsed = parseFacts(nativeFacts)
  assert.deepEqual(parsed.followUp?.reply, reply)
  assert.deepEqual(parsed.followUp?.ruling, ruling)
  assert.deepEqual(parsed.followUp?.measurement, measurement)

  for (const expectedOrigin of ['explicit', 'derived']) {
    const facts = {
      ...approved.input,
      sources: [{ ...normativeSource, expectedOrigin, expected: 12 }],
    }
    assert.ok(validateInput(facts), validator.errorsText(validateInput.errors))
    assert.equal(parseFacts(facts).sources[0]?.expectedOrigin, expectedOrigin)
  }
})

test('the preventive input rejects malformed native evidence and undeclared result fields', () => {
  const { observed, ...unmeasured } = measurement
  assert.equal(observed, null)

  const invalid = {
    fractionalIdentifier: { entity: { ...entity, value: 1.5 } },
    invalidEntityPath: { entity: { ...entity, field: 'order.constructor.id' } },
    relativeReadback: { readback: { ...readback, resource: '/orders/../example' } },
    nullReadback: { readback: null },
    nonScalarInitial: { readback: { ...readback, initial: {} } },
    readbackExpectation: { readback: { ...readback, expected: 12 } },
    undeclaredGap: { followUp: { questions: { operation: 'Which operation?' } } },
    missingQuestions: { followUp: { reply } },
    replyExpectation: { followUp: { ...continuation, reply: { ...reply, expected: 12 } } },
    nonNormativeRuling: { followUp: { ...continuation, ruling: { ...ruling, kind: 'response' } } },
    missingObservation: { followUp: { ...continuation, measurement: unmeasured } },
    nonScalarMeasurement: {
      followUp: { ...continuation, measurement: { ...measurement, observed: {} } },
    },
    measurementDecision: {
      followUp: { ...continuation, measurement: { ...measurement, decision: 'automate' } },
    },
    unknownOrigin: { sources: [{ ...normativeSource, expectedOrigin: 'copied' }] },
    deferredValue: {
      sources: [{ ...normativeSource, expectedOrigin: 'after-reply', expected: 12 }],
    },
    derivedWithoutValue: { sources: [{ ...normativeSource, expectedOrigin: 'derived' }] },
    nonNormativeOrigin: {
      sources: [{ ...normativeSource, kind: 'response', expectedOrigin: 'explicit', expected: 12 }],
    },
  }
  for (const [label, edit] of Object.entries(invalid)) {
    const facts = { ...nativeFacts, ...edit }
    assert.equal(validateInput(facts), false, label)
    assert.throws(() => parseFacts(facts), label)
  }
})

test('union contracts accept only explicit closed alternatives with declared required fields', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'qa-skill-contract-'))
  t.after(() => rmSync(folder, { recursive: true, force: true }))
  const file = join(folder, 'contract.json')
  const branch = {
    type: 'object',
    properties: { id: { const: 'first' } },
    required: ['id'],
    additionalProperties: false,
  }
  const second = { ...branch, properties: { id: { const: 'second' } } }
  const union = { oneOf: [branch, second] }
  writeFileSync(file, JSON.stringify(union))
  assert.deepEqual(contractFile(file), union)

  const invalid = {
    singleAlternative: { oneOf: [branch] },
    mixedRoot: { ...union, ...branch },
    otherCombinator: { anyOf: union.oneOf },
    asyncRoot: { ...union, $async: true },
    openBranch: { oneOf: [branch, { ...second, additionalProperties: true }] },
    emptyRequired: { oneOf: [branch, { ...second, required: [] }] },
    duplicateRequired: { oneOf: [branch, { ...second, required: ['id', 'id'] }] },
    undeclaredRequired: { oneOf: [branch, { ...second, required: ['unknown'] }] },
    asyncBranch: { oneOf: [branch, { ...second, $async: true }] },
    composedBranch: { oneOf: [branch, { ...second, anyOf: [branch] }] },
    partialCondition: { oneOf: [branch, { ...second, if: {}, then: {} }] },
    openCondition: {
      oneOf: [branch, { ...second, additionalProperties: true, if: {}, then: {}, else: {} }],
    },
  }
  for (const [label, schema] of Object.entries(invalid)) {
    writeFileSync(file, JSON.stringify(schema))
    assert.throws(() => contractFile(file), /with required fields/, label)
  }
})

test('the skill accepts an explicit deferred initial value and a typed confirmation only for preconditions', () => {
  const deferred = { resource: readback.resource, initialFrom: 'precondition' }
  const value = { readbackInitial: false }
  const typed = { ...reply, answers: { precondition: value } }
  const facts = { ...nativeFacts, readback: deferred, followUp: { questions, reply: typed } }
  assert.ok(validateInput(facts), validator.errorsText(validateInput.errors))
  assert.deepEqual(parseFacts(facts).followUp?.reply, typed)
  for (const item of [
    { ...facts, readback: { resource: readback.resource } },
    { ...facts, readback: { ...deferred, initial: false } },
    { ...facts, readback: { ...deferred, initialFrom: 'input' } },
    { ...facts, gaps: ['input'] },
    { ...facts, layer: 'frontend' },
    { ...facts, followUp: { questions, reply } },
    { ...facts, readback },
    { ...facts, readback: undefined },
    ...[
      { input: value },
      { rule: value },
      { precondition: { readbackInitial: null } },
      { precondition: { ...value, expected: true } },
    ].map((answers) => ({
      ...facts,
      followUp: { questions, reply: { ...typed, answers } },
    })),
  ]) {
    assert.equal(validateInput(item), false)
    assert.throws(() => parseFacts(item))
  }
})
