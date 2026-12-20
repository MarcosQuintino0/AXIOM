import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  buildOrbitGoals,
  hasReviewedGoalSource,
  retrievalStudy,
  unavailableStudies,
} from '../../scripts/observatory/goals/index.js'

const root = fileURLToPath(new URL('../..', import.meta.url))
const studyPath = 'evals/results/busca-retomada.md'

function goalFor(id: string, targetRoot = root) {
  const goal = buildOrbitGoals(targetRoot)
    .flatMap((area) => area.goals)
    .find((entry) => entry.id === id)
  assert.ok(goal, 'registered goal ' + id)
  return goal
}

function counts(id: string) {
  const { observation } = goalFor(id)
  assert.ok(observation)
  return [observation.numerator, observation.denominator]
}

test('covers the six areas and keeps absent security measurements explicit', () => {
  const areas = buildOrbitGoals(root)
  assert.deepEqual(
    areas.map((area) => area.id),
    ['investigation', 'knowledge', 'automation', 'security', 'orchestration', 'harness'],
  )
  const ids = areas.flatMap((area) => area.goals.map((goal) => goal.id))
  assert.equal(new Set(ids).size, ids.length)
  const security = areas.find((area) => area.id === 'security')
  assert.deepEqual(security?.goals, [])
  assert.match(security?.availabilityNote ?? '', /Pendente/)
  assert.ok(security?.sources?.length)
})

test('preserves the proposed thresholds and separates scoped observations from acceptance', () => {
  const expected = [
    ['investigation-detection', 90],
    ['investigation-critical', 100],
    ['investigation-precision', 98],
    ['investigation-reproduction', 98],
    ['investigation-stability', 90],
    ['investigation-inconclusive', 2],
    ['knowledge-recall-at-1', 90],
    ['knowledge-recall-at-3', 95],
    ['knowledge-precision', 95],
    ['knowledge-abstention', 98],
    ['knowledge-isolation', 100],
    ['automation-executable', 98],
    ['automation-mutation', 85],
    ['automation-detection', 90],
    ['automation-instability', 1],
  ] as const
  for (const [id, percent] of expected) {
    const goal = goalFor(id)
    assert.equal(goal.target.authority, 'proposed')
    assert.equal(goal.target.percent, percent)
    assert.ok(['insufficient', 'unmeasured', 'blocked'].includes(goal.status))
  }
  assert.equal(goalFor('investigation-inconclusive').target.direction, 'at-most')
  assert.equal(goalFor('automation-instability').target.direction, 'at-most')
  assert.equal(goalFor('investigation-critical').observation, null)
  assert.match(goalFor('investigation-critical').blockers.join(' '), /alvo crítico omitido/)
})

test('uses the correct opportunity, report and API denominators', () => {
  assert.deepEqual(counts('investigation-detection'), [2, 8])
  assert.deepEqual(counts('investigation-stability'), [2, 3])
  assert.deepEqual(counts('investigation-precision'), [8, 8])
  assert.deepEqual(counts('investigation-reproduction'), [8, 8])
  assert.deepEqual(counts('investigation-inconclusive'), [0, 8])
  assert.notEqual(
    goalFor('investigation-precision').observation?.unit,
    goalFor('investigation-reproduction').observation?.unit,
  )
  assert.deepEqual(counts('automation-executable'), [9, 10])
  assert.deepEqual(counts('automation-detection'), [147, 150])
  assert.deepEqual(counts('automation-mutation'), [125, 126])
  assert.equal(goalFor('automation-mutation').comparison?.deltaPoints.toFixed(2), '5.56')
  const instability = goalFor('automation-instability')
  assert.deepEqual(counts(instability.id), [0, 98])
  assert.equal(instability.observation?.plannedDenominator, 100)
  assert.equal(instability.status, 'blocked')
  assert.equal(instability.thresholdResult, null)
})

test('uses actual deliveries for recall and the actual number of sent references for precision', () => {
  assert.deepEqual(counts('knowledge-recall-at-1'), [14, 24])
  assert.deepEqual(counts('knowledge-recall-at-3'), [14, 24])
  assert.deepEqual(counts('knowledge-precision'), [14, 15])
  assert.deepEqual(counts('knowledge-abstention'), [12, 12])
  assert.deepEqual(counts('knowledge-isolation'), [8, 8])
  assert.equal(goalFor('knowledge-recall-at-3').comparison, null)
  assert.match(goalFor('knowledge-isolation').observation?.scope ?? '', /controles de escopo/)
})

test('audits every reviewed search row against its public pre-cut and delivered counts', () => {
  const report = readFileSync(join(root, studyPath), 'utf8')
  const row = /\| ([LSH]) \| (4 a 6|1000|100) \| (\d+) \/ (\d+) \| (\d+) \/ (\d+) \| (\d+)\/12 \|/g
  const published = [...report.matchAll(row)].map(
    ([, method, size, first, topThree, useful, sent, abstained]) => ({
      method,
      size,
      first: Number(first),
      topThree: Number(topThree),
      useful: Number(useful),
      sent: Number(sent),
      abstained: Number(abstained),
    }),
  )
  assert.equal(published.length, 9)
  assert.deepEqual(retrievalStudy, published)
})

test('evaluates frozen criteria only in their stated experiment and does not compensate a failed condition', () => {
  const topThree = goalFor('knowledge-exp0015-top-three')
  assert.equal(topThree.target.authority, 'frozen')
  assert.deepEqual(topThree.target.fraction, { numerator: 22, denominator: 24 })
  assert.equal(topThree.status, 'missed')
  assert.match(topThree.blockers.join(' '), /suspensa/)
  assert.equal(goalFor('automation-m02').status, 'met')
  assert.equal(goalFor('automation-m08').status, 'missed')
  assert.deepEqual(counts('automation-m08'), [198, 200])
  assert.equal(goalFor('orchestration-intent').status, 'missed')
  assert.equal(goalFor('orchestration-supported-decisions').comparison?.previous.numerator, 6)
  assert.equal(goalFor('harness-equivalent-retries').status, 'met')
  assert.deepEqual(counts('harness-equivalent-retries'), [0, 2])
})

test('does not turn a missing or diverging source into a reviewed rate', (context) => {
  const sandbox = mkdtempSync(join(tmpdir(), 'orbit-goals-'))
  context.after(() => rmSync(sandbox, { recursive: true, force: true }))
  const reportPath = join(sandbox, studyPath)
  mkdirSync(dirname(reportPath), { recursive: true })
  const verify = () => goalFor('knowledge-recall-at-3', sandbox)
  assert.equal(verify().status, 'unmeasured')
  writeFileSync(reportPath, '# Truncated report\n')
  assert.equal(verify().status, 'unmeasured')
  assert.equal(verify().observation, null)
  assert.match(verify().blockers.join(' '), /ausente ou divergente/)
  const report = readFileSync(join(root, studyPath), 'utf8').replace(/\r?\n/g, '\r\n')
  writeFileSync(reportPath, '\uFEFF' + report)
  assert.equal(verify().status, 'insufficient')
  assert.equal(verify().observation?.numerator, 14)
  const frozen = goalFor('knowledge-exp0015-top-three', sandbox)
  assert.equal(frozen.status, 'unmeasured')
  assert.equal(frozen.observation, null)
  assert.doesNotMatch(frozen.blockers.join(' '), /20 de 24/)
  const harness = buildOrbitGoals(sandbox).find((area) => area.id === 'harness')
  assert.match(harness?.availabilityNote ?? '', /indisponível/)
  assert.doesNotMatch(harness?.availabilityNote ?? '', /1,3 milhão/)
  assert.equal(hasReviewedGoalSource(sandbox, '../' + studyPath), false)
})

test('hides only the study whose reviewed baseline, protocol, report or decision diverged', (context) => {
  const sandbox = mkdtempSync(join(tmpdir(), 'orbit-studies-'))
  context.after(() => rmSync(sandbox, { recursive: true, force: true }))
  const catalog = [
    ['EXP-0009', 'operacao-20261219'],
    ['EXP-0010', 'coordenacao-20261219'],
    ['EXP-0013', 'investigacao-f3'],
    ['EXP-0014', 'busca-f31'],
    ['EXP-0015', 'busca-retomada'],
  ] as const
  const decision = 'docs/arquitetura/decisoes/0043-releitura.md'
  const copy = (path: string) => {
    mkdirSync(dirname(join(sandbox, path)), { recursive: true })
    writeFileSync(join(sandbox, path), readFileSync(join(root, path)))
  }
  assert.deepEqual(
    unavailableStudies(sandbox),
    catalog.map(([id]) => id),
  )
  for (const [id, name] of catalog) {
    copy(`evals/experiments/${id}.md`)
    copy(`evals/baselines/${name}.md`)
    copy(`evals/results/${name}.md`)
  }
  copy(decision)
  assert.deepEqual(unavailableStudies(sandbox), [])

  for (const [id, path] of [
    ['EXP-0009', 'evals/baselines/operacao-20261219.md'],
    ['EXP-0009', 'evals/experiments/EXP-0009.md'],
    ['EXP-0010', decision],
    ['EXP-0013', 'evals/results/investigacao-f3.md'],
    ['EXP-0014', 'evals/experiments/EXP-0014.md'],
    ['EXP-0015', 'evals/baselines/busca-retomada.md'],
  ]) {
    assert.ok(path)
    writeFileSync(join(sandbox, path), 'Replaced text\n')
    assert.deepEqual(unavailableStudies(sandbox), [id])
    copy(path)
  }
})
