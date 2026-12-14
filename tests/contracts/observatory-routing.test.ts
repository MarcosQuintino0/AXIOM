import assert from 'node:assert/strict'
import test from 'node:test'

import { loadCatalog } from '../../scripts/observatory/catalog.js'
import { routingExam, scoreRouting } from '../../scripts/observatory/exam.js'
import { digest } from '../../src/core/shared/hash.js'

const root = process.cwd()
const skills = loadCatalog(root)
const exam = routingExam(root, skills)
const routing = skills.flatMap((skill) => skill.cases.filter((entry) => entry.kind !== 'behavior'))
const answers = routing.map((entry) => ({
  id: digest(entry.request).slice(0, 16),
  selected: entry.expectedSkill,
}))
const response = {
  date: '2026-12-14',
  version: exam.version,
  protocol: exam.protocol,
  source: 'docs/validacao-v9.md',
  model: 'test-only',
  answers,
}

test('routing exercises strip rubric, expected skill, case type, and behavior payloads', () => {
  assert.equal(exam.tasks.length, routing.length)
  assert.deepEqual(
    exam.catalog.map((entry) => entry.skill),
    skills.map((skill) => skill.name),
  )
  for (const task of exam.tasks) {
    assert.deepEqual(Object.keys(task).sort(), ['id', 'request'])
    assert.match(task.id, /^[a-f0-9]{16}$/)
    assert.ok(routing.some((entry) => entry.request === task.request))
  }
})

test('each wrong choice or abstention counts against the corresponding sample', () => {
  const full = scoreRouting(root, skills, response)
  assert.ok(full.every((row) => row.passed === row.total))
  for (const selected of ['none', 'unknown']) {
    const singleMiss = scoreRouting(root, skills, {
      ...response,
      answers: answers.map((answer, index) => (index === 0 ? { ...answer, selected } : answer)),
    })
    assert.equal(
      singleMiss.reduce((sum, row) => sum + row.total - row.passed, 0),
      1,
    )
  }
})

test('missing, repeated, stale and extra answers do not produce an observation', () => {
  const first = answers[0]
  assert.ok(first)
  for (const changes of [
    { answers: answers.slice(1) },
    { answers: [...answers, first] },
    { answers: [first, first, ...answers.slice(2)] },
    { protocol: 'old' },
    { version: 'old' },
    { model: '   ' },
  ]) {
    assert.throws(() => scoreRouting(root, skills, { ...response, ...changes }))
  }
})
