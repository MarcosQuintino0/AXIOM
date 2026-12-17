import assert from 'node:assert/strict'
import test from 'node:test'

import { Ajv } from 'ajv'

import { prepareExercise } from '../../scripts/lab/exercise.js'
import { loadCatalog } from '../../scripts/observatory/catalog.js'
import { taskContract } from '../../scripts/observatory/task-contract.js'
import { closed } from '../../scripts/observatory/validation.js'

test('behavior tasks accept only the output family associated with their actual input', () => {
  const name = 'qa-automatizar'
  const examples = loadCatalog('.').find((profile) => profile.name === name)?.cases
  const { tasks } = prepareExercise('.', 1).bundle
  const variants = tasks.filter((task) => task.skill === name)
  const validator = new Ajv({ strict: true, ownProperties: true })
  const behavior = examples?.filter(({ kind }) => kind === 'behavior') ?? []
  assert.ok(behavior.length >= 2)
  assert.equal(variants.length, behavior.length)
  for (const task of variants) {
    const example = behavior.find((item) => item.request === task.request)
    assert.ok(example?.input && typeof example.input === 'object')
    assert.equal(validator.validate(task.contract, example.output), true)
    const legacy = 'finding' in example.input
    const other = behavior.find(
      (item) => item.input && typeof item.input === 'object' && 'finding' in item.input !== legacy,
    )
    assert.ok(other?.output)
    assert.equal(validator.validate(task.contract, other.output), false)
  }
})

test('named alternatives require a bijection and use the matching shape regardless of order', () => {
  const a = { title: 'a', ...closed({ left: { type: 'integer' } }) }
  const b = { title: 'b', ...closed({ right: { type: 'boolean' } }) }
  const input = { oneOf: [a, b] }
  const resultA = { ...a, ...closed({ ok: { type: 'boolean' } }) }
  assert.equal(taskContract(input, { oneOf: [b, resultA] })({ left: 0 }, 'id'), resultA)
  assert.throws(() => taskContract(input, { oneOf: [a, { ...b, title: 'c' }] }), /matching titles/)
  assert.throws(() => taskContract(input, { oneOf: [a, a] }), /distinct named/)
  assert.throws(() => taskContract(input, { oneOf: [a, { ...b, title: ' ' }] }), /distinct named/)
  assert.throws(() => taskContract(input, a), /matching titles/)
  assert.throws(() => taskContract(input, input)({ right: 1 }, 'invalid'), /Invalid case input/)
  const ambiguous = { oneOf: [a, { ...a, title: 'b' }] }
  assert.throws(() => taskContract(ambiguous, input)({ left: 0 }, 'overlap'), /Invalid case input/)
})
