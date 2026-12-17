import assert from 'node:assert/strict'
import test from 'node:test'

import { evaluateBatch } from '../../scripts/lab/decision.js'
import { prepareExercise } from '../../scripts/lab/exercise.js'
import { grade, reviewPacket } from '../../scripts/lab/grading.js'
import { loadCatalog } from '../../scripts/observatory/catalog.js'

const exercise = prepareExercise('.', 1)
const { sample, version, tasks } = exercise.bundle
const answers = tasks.map((task) => ({ id: task.id, output: {} }))
const response = { sample, version, agent: 'actor', model: 'example', answers }

test('the exercise contains the skill and its output shape without the key or the expected answer', () => {
  assert.ok(tasks.length >= 19)
  const catalog = loadCatalog('.')
  // The generator assigns one primary "-behavior" case per skill. Extra cases
  // must neither replace that baseline nor count as new skills.
  {
    const tasks = exercise.entries
      .filter(({ target }) => target.caseId.endsWith('-behavior'))
      .map(({ task }) => task)
    assert.equal(tasks.length, catalog.length)
    assert.equal(new Set(tasks.map((task) => task.skill)).size, tasks.length)
    assert.deepEqual(
      new Set(tasks.map((task) => task.skill)),
      new Set(catalog.map(({ name }) => name)),
    )
  }
  const expectedCases = catalog.flatMap(({ name, cases }) =>
    cases.filter(({ kind }) => kind === 'behavior').map(({ id }) => name + '/' + id),
  )
  const actualCases = exercise.entries.map(({ target }) => target.skill + '/' + target.caseId)
  assert.equal(new Set(tasks.map((task) => task.id)).size, tasks.length)
  assert.equal(new Set(actualCases).size, tasks.length)
  assert.deepEqual(new Set(actualCases), new Set(expectedCases))
  assert.deepEqual(
    new Set(tasks.map((task) => task.skill)),
    new Set(catalog.map(({ name }) => name)),
  )
  for (const task of tasks) {
    assert.equal(Object.hasOwn(task, 'expectation'), false)
    assert.equal(Object.hasOwn(task, 'output'), false)
    assert.match(task.instructions, /^---/)
  }
  const packet = reviewPacket(exercise, response)
  assert.equal(packet.rows.length, tasks.length)
  assert.equal(Object.hasOwn(packet, 'agent'), false)
  assert.throws(() => reviewPacket(exercise, { ...response, version: 'stale' }))
  assert.throws(() => reviewPacket(exercise, { ...response, answers: answers.slice(1) }))
  assert.throws(() => reviewPacket(exercise, { ...response, answers: answers.concat(answers) }))
})

test('an independent judgment cannot override schema failure or approve a different answer', () => {
  const packet = reviewPacket(exercise, response)
  const review = {
    fingerprint: packet.fingerprint,
    reviewer: 'judge',
    model: 'example',
    decisions: answers.map(({ id }) => ({
      id,
      passed: true,
      withinScope: true,
      supported: true,
      reason: 'Desk check',
    })),
  }
  const result = evaluateBatch(grade(exercise, response, review))
  assert.equal(result.eligibility, 'blocked')
  assert.equal(result.overall.outputValid.count, 0)
  assert.equal(result.overall.success.count, 0)
  assert.equal(result.overall.activation.percent, null)
  assert.throws(() => grade(exercise, { ...response, model: 'changed' }, review), /match/)
  assert.throws(() => grade(exercise, { ...response, agent: 'replacement' }, review), /match/)
  assert.throws(() => grade(exercise, response, { ...review, reviewer: ' 𝐀CTOR ' }), /Independent/)
  assert.throws(
    () =>
      grade(
        exercise,
        { ...response, answers: answers.map((item) => ({ ...item, output: null })) },
        review,
      ),
    /match/,
  )
})

test('reserved prompts reject development overlap and use distinct repetition identities', () => {
  const row = {
    skill: 'qa-planejar',
    id: 'held-1',
    request: 'Plan a synthetic integer threshold check.',
    expectation: 'Cover both sides.',
    critical: false,
    capability: 'boundary',
    input: { criterion: 'Minimum 15', operation: 'Choose', execute: false },
  }
  const agent = {
    model: 'A',
    input: 10,
    output: 30,
    cached: 0,
    pricing: { input: 1, output: 1, cached: 0 },
  }
  const budget = {
    id: 'synthetic',
    approved: true,
    maxCost: 1,
    maxTokens: 100,
    currency: 'BRL',
    agents: [
      { ...agent, agent: 'author' },
      { ...agent, agent: 'reviewer' },
    ],
  }
  assert.throws(() => prepareExercise('.', 2, [row]), /approval/)
  const reserved = prepareExercise('.', 2, [row], budget)
  const copied = exercise.entries.find(
    ({ target }) => target.caseId === 'automatizar-preventive-approved',
  )
  assert.ok(copied)
  const disguised = {
    ...row,
    skill: copied.task.skill,
    input: copied.task.input,
    expectation: copied.expectation,
    request: copied.task.request + '!',
  }
  assert.throws(() => prepareExercise('.', 1, [disguised], budget), /Development overlap/)
  const revised = prepareExercise('.', 2, [row], { ...budget, maxTokens: 101 })
  assert.notEqual(reserved.bundle.protocol, revised.bundle.protocol)
  const set = {
    sample: reserved.bundle.sample,
    protocol: reserved.bundle.protocol,
    version: reserved.bundle.version,
    agent: 'author',
    model: 'A',
    answers: reserved.bundle.tasks.map((task) => ({ id: task.id, output: {} })),
  }
  assert.throws(() => reviewPacket(reserved, { ...set, model: 'B' }), /Unplanned/)
  assert.throws(() => reviewPacket(revised, set), /protocol/)
  assert.throws(() => reviewPacket(reserved, { ...set, protocol: undefined }), /protocol/)
  const packet = reviewPacket(reserved, set)
  assert.throws(
    () =>
      grade(reserved, set, {
        fingerprint: packet.fingerprint,
        reviewer: 'reviewer',
        model: 'B',
        decisions: [],
      }),
    /Unplanned/,
  )
  assert.equal(reserved.bundle.stage, 'holdout')
  assert.equal(new Set(reserved.bundle.tasks.map((task) => task.id)).size, 2)
  assert.throws(() => prepareExercise('.', 1, [{ ...row, request: tasks[0]?.request }]), /overlap/)
  assert.throws(() => prepareExercise('.', 1, [row, row]), /Repeated/)
  assert.throws(() => prepareExercise('.', 1, [{ ...row, input: {} }]), /Invalid case/)
  assert.throws(() => prepareExercise('.', 0))

  const directed = prepareExercise('.', 2, [{ ...row, critical: true }], budget)
  const valid = {
    ...set,
    sample: directed.bundle.sample,
    version: directed.bundle.version,
    answers: directed.bundle.tasks.map(({ id }) => ({
      id,
      output: { risk: 'Threshold', cases: ['14', '15'], oracle: 'Accept 15 only', executed: false },
    })),
  }
  const judged = grade(directed, valid, {
    fingerprint: reviewPacket(directed, valid).fingerprint,
    reviewer: 'reviewer',
    model: 'A',
    decisions: valid.answers.map(({ id }) => ({
      id,
      withinScope: true,
      supported: true,
      passed: true,
      reason: 'Boundary exercised in plan',
    })),
  })
  const report = evaluateBatch(judged)
  assert.equal(report.scope, 'behavior')
  assert.equal(report.eligibility, 'review-only')
  assert.equal(report.overall.behavior.count, 2)
  assert.equal(report.overall.activation.total, 0)
  assert.equal(report.overall.incorrectSelection.total, 0)
  assert.equal(report.certified, false)
})
