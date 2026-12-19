import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'

import { loadCatalog } from '../../scripts/observatory/catalog.js'
import { assessRouting, routingExam, scoreRouting } from '../../scripts/observatory/exam.js'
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

test('selection assessment keeps the original ledger and blocks a missed control in either direction', () => {
  const { measurements, assessment } = assessRouting(root, skills, response)
  assert.deepEqual(measurements, scoreRouting(root, skills, response))
  assert.equal(assessment.scope, 'selection')
  assert.equal(assessment.eligibility, 'development-only')
  assert.equal(assessment.discovery, 'not-assessed')
  assert.equal(assessment.certified, false)
  assert.equal(assessment.bySkill.length, skills.length)
  for (const kind of ['activation', 'handoff']) {
    const selected = skills[0]
    assert.ok(selected)
    const requests = new Set(
      selected.cases
        .filter((row) => row.kind === kind)
        .map((row) => digest(row.request).slice(0, 16)),
    )
    const failed = assessRouting(root, skills, {
      ...response,
      answers: answers.map((row) => (requests.has(row.id) ? { ...row, selected: 'none' } : row)),
    })
    assert.equal(failed.assessment.eligibility, 'blocked')
    const row = failed.assessment.bySkill.find((entry) => entry.skill === selected.name)
    assert.ok(row)
    assert.equal(row.goals.activation, kind !== 'activation')
    assert.equal(row.goals.incorrectSelection, kind !== 'handoff')
    assert.equal(row.incorrectSelection.count, kind === 'handoff' ? requests.size : 0)
    assert.equal(row.activation.count, kind === 'activation' ? 0 : row.activation.total)
  }
})

test('the selection CLI saves both reports before returning a failing status', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'qa-selection-'))
  t.after(() => rmSync(cwd, { force: true, recursive: true }))
  for (const path of ['skills', 'engineering-skills', 'evals/skills'])
    cpSync(path, join(cwd, path), { recursive: true })
  mkdirSync(join(cwd, 'evals/observatory/history'), { recursive: true })
  mkdirSync(join(cwd, 'docs'))
  writeFileSync(join(cwd, response.source), 'Synthetic routing trial')
  const input = { ...response, answers: answers.map((answer) => ({ ...answer, selected: 'none' })) }
  writeFileSync(join(cwd, 'answers.json'), JSON.stringify(input))
  const proc = spawnSync(
    process.execPath,
    [
      '--import',
      import.meta.resolve('tsx'),
      resolve('scripts/skills-exam.ts'),
      'score',
      'answers.json',
    ],
    { cwd, encoding: 'utf8' },
  )
  assert.equal(proc.status, 1, proc.stderr)
  assert.match(proc.stdout, /Selection only: blocked/)
  const { measurements, assessment } = assessRouting(root, skills, input)
  const read = (file: string): unknown =>
    JSON.parse(readFileSync(join(cwd, 'artifacts/skills-exam', file), 'utf8'))
  assert.deepEqual(read('measurements.json'), measurements)
  assert.deepEqual(read('assessment.json'), assessment)
})
