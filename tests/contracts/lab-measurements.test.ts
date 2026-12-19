import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'

import { parseBatch } from '../../scripts/lab/comparison/sample.js'
import { prepareExercise } from '../../scripts/lab/exercise.js'
import { reviewPacket } from '../../scripts/lab/grading.js'
import { groupHistory, parseLedger } from '../../scripts/observatory/history.js'
import { labMeasurements } from '../../scripts/observatory/lab.js'
import { loadData } from '../../scripts/observatory/validation.js'
import { trends } from '../../scripts/observatory/view/trend.js'
import { present } from '../support/fixtures.js'

const source = 'evals/results/mesa-skills.md'
const date = '2026-12-14'
function batch(round: number) {
  return parseBatch(loadData('evals/skills-lab/mesa-v1/' + round + '/batch.json'))
}
const original = batch(1)
const names = new Set(original.expected.map((item) => item.skill))
const ledger = parseLedger('.', loadData('evals/observatory/history/mesa-v1.json'), names)
const history = ledger.filter((item) => item.skill === 'qa-explorar')
const initial = present(history[0])

test('the three published rounds stay together after adding a fourth on another day', () => {
  for (const round of [1, 2, 3]) {
    const generated = labMeasurements('.', batch(round), { date, source, round: String(round) })
    const restored = ledger.filter((item) => item.round === round)
    assert.deepEqual(
      generated.map(({ note, ...point }) => point),
      restored.map(({ note, ...point }) => point),
    )
  }
  const earlier = groupHistory(history.toReversed())
  assert.equal(earlier.length, 1)
  const sameDay = trends(earlier, 0)
  assert.equal((sameDay.match(/class="dot"/g) ?? []).length, 3)
  assert.doesNotMatch(sameDay, /mesma data|class="pairs"/)
  assert.match(sameDay, /R3/)
  const next = { ...original, version: 'synthetic-4' }
  const later = labMeasurements('.', next, { date: '2026-12-15', source, round: '4' })
  const updated = groupHistory([...later, ...ledger.toReversed()])
  assert.equal(updated.length, names.size)
  for (const group of updated)
    assert.deepEqual(
      group.points.map((point) => point.round),
      [1, 2, 3, 4],
    )
  const exploration = present(updated.find((group) => group.points[0]?.skill === 'qa-explorar'))
  assert.deepEqual(
    exploration.points.map((point) => point.passed),
    [1, 0, 1, 1],
  )
  assert.equal(exploration.delta, 0)
})

test('ambiguous dates, conflicting rounds and changed protocols cannot manufacture progress', () => {
  const unnumbered = { ...initial }
  delete unnumbered.round
  const alternate = { ...unnumbered, version: 'other' }
  const legacy = groupHistory([unnumbered, alternate])
  assert.match(trends(legacy, 1), /class="pairs"/)
  assert.equal(groupHistory([...history, unnumbered, alternate]).length, 2)
  assert.throws(
    () => groupHistory([...history, { ...initial, version: 'other' }]),
    /Duplicate round/,
  )
  assert.throws(
    () => groupHistory([...history, { ...initial, round: 4, date: '2026-12-13' }]),
    /backwards/,
  )
  for (const round of [0, -1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => parseLedger('.', [{ ...initial, round }], names))
  }
  for (const change of [
    { stage: 'holdout' as const },
    { sample: original.sample.slice(0, -1) + 'x' },
    { protocol: 'other' },
  ]) {
    const generated = labMeasurements('.', { ...original, ...change }, { date, source, round: '4' })
    assert.notEqual(generated[0]?.cohort, initial.cohort)
    assert.equal(groupHistory([...ledger, ...generated]).length, 2 * names.size)
  }
})

test('exports reject incomplete or non-directed samples and ambiguous publication metadata', () => {
  const missing = { ...original, observations: original.observations.slice(1) }
  const routing = {
    ...original,
    expected: original.expected.map((row) => ({ ...row, kind: 'activation' as const })),
    observations: original.observations.map((row) => ({ ...row, kind: 'activation' as const })),
  }
  for (const input of [missing, routing])
    assert.throws(() => labMeasurements('.', input, { date, source }), /directed/)
  for (const metadata of [
    { date },
    { source },
    { date, source, round: '1.0' },
    { date: '2026-02-29', source },
    { date, source: 'evals/results/absent.md' },
  ]) {
    assert.throws(() => labMeasurements('.', original, metadata))
  }
  const rows = labMeasurements('.', original, { date, source })
  assert.ok(
    rows.every(
      (row) =>
        row.round === undefined && row.kind === 'behavior' && row.metric === 'Resposta de mesa',
    ),
  )
})

test('score exports a validated behavior ledger even when a directed answer fails its contract', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'lab-score-'))
  t.after(() => rmSync(folder, { force: true, recursive: true, maxRetries: 3 }))
  for (const name of ['skills', 'engineering-skills', 'evals/skills'])
    cpSync(name, join(folder, name), { recursive: true })
  mkdirSync(join(folder, 'evals/results'), { recursive: true })
  writeFileSync(join(folder, source), 'Synthetic evidence')
  const exercise = prepareExercise(folder, 1)
  const { sample, version, protocol } = exercise.bundle
  const answers = {
    sample,
    version,
    protocol,
    agent: 'executor',
    model: 'Synthetic',
    answers: exercise.entries.map(({ task }) => ({ id: task.id, output: {} })),
  }
  const { fingerprint } = reviewPacket(exercise, answers)
  const review = {
    fingerprint,
    reviewer: 'reviewer',
    model: 'Synthetic',
    decisions: answers.answers.map(({ id }) => ({
      id,
      passed: true,
      supported: true,
      withinScope: true,
      reason: 'private reviewer note',
    })),
  }
  writeFileSync(join(folder, 'answers.json'), JSON.stringify(answers))
  writeFileSync(join(folder, 'review.json'), JSON.stringify(review))
  const run = spawnSync(
    process.execPath,
    [
      '--import',
      import.meta.resolve('tsx'),
      resolve('scripts/skills-lab.ts'),
      'score',
      'answers.json',
      'review.json',
      '--date',
      date,
      '--source',
      source,
      '--round',
      '4',
    ],
    { cwd: folder, encoding: 'utf8' },
  )
  assert.equal(run.status, 1, run.stderr)
  const file = join(folder, 'artifacts/lab/development/measurements.json')
  assert.ok(existsSync(file), run.stderr)
  const rows = parseLedger(
    folder,
    loadData(file),
    new Set(exercise.entries.map((entry) => entry.target.skill)),
  )
  assert.equal(rows.length, new Set(exercise.entries.map((entry) => entry.target.skill)).size)
  assert.ok(
    rows.every(
      (row) => row.round === 4 && row.passed === 0 && row.total > 0 && row.kind === 'behavior',
    ),
  )
  assert.doesNotMatch(JSON.stringify(rows), /activation|private reviewer note|selectedCorrectly/)
  assert.equal(existsSync(join(folder, 'evals/observatory')), false)
})
