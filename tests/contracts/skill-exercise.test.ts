import assert from 'node:assert/strict'
import test from 'node:test'

import { evaluateBatch } from '../../scripts/lab/decision.js'
import { prepareExercise } from '../../scripts/lab/exercise.js'
import { grade, reviewPacket } from '../../scripts/lab/grading.js'

const exercise = prepareExercise('.', 1)
const { sample, version, tasks } = exercise.bundle
const answers = tasks.map((task) => ({ id: task.id, output: {} }))
const response = { sample, version, agent: 'actor', model: 'example', answers }

test('the exercise contains the skill and its output shape without the key or the expected answer', () => {
  assert.ok(tasks.length >= 19)
  assert.equal(new Set(tasks.map((task) => task.skill)).size, tasks.length)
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
  assert.throws(() => grade(exercise, response, { ...review, reviewer: ' ACTOR ' }), /Independent/)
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
  const reserved = prepareExercise('.', 2, [row])
  assert.equal(reserved.bundle.stage, 'holdout')
  assert.equal(new Set(reserved.bundle.tasks.map((task) => task.id)).size, 2)
  assert.throws(() => prepareExercise('.', 1, [{ ...row, request: tasks[0]?.request }]), /overlap/)
  assert.throws(() => prepareExercise('.', 1, [row, row]), /Repeated/)
  assert.throws(() => prepareExercise('.', 1, [{ ...row, input: {} }]), /Invalid case/)
  assert.throws(() => prepareExercise('.', 0))
})
