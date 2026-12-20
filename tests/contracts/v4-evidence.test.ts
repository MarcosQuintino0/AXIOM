import assert from 'node:assert/strict'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { buildOrbitGoals } from '../../scripts/observatory/goals/index.js'
import type { OrbitGoalObservation } from '../../scripts/observatory/goals/types.js'
import { areaChart } from '../../scripts/observatory/view/v4-chart.js'
import { individual } from '../../scripts/observatory/view/v4-detail.js'
import { costs, summary } from '../../scripts/observatory/view/v4-summary.js'

type Count = readonly [number, number]
type Status = 'met' | 'missed' | 'insufficient' | 'blocked' | 'unmeasured'
type Expectation = readonly [
  id: string,
  value: Count | null,
  threshold: number | Count,
  status: Status,
  sources: readonly string[],
  alternate?: Count | undefined,
  minimumSample?: number,
]

// The first path in each set is the observation source. Remaining paths audit scope and rules.
const criteria = 'docs/criterios-excelencia.md'
const search = ['evals/results/busca-retomada.md', 'evals/experiments/EXP-0015.md']
const discovery = ['evals/results/investigacao-f3.md', criteria, 'evals/experiments/EXP-0013.md']
const validation = ['docs/validacao-v9.md', criteria, 'evals/observatory/history/v9-50.json']
const automation = ['evals/results/automacao-20261216-21.md', 'docs/automacao-criterios.md']
const pilot = 'evals/results/automacao-20261216-24.md'
const api = 'docs/automacao-api-metricas.md'
const operation = ['evals/results/operacao-20261219.md', 'evals/experiments/EXP-0009.md']
const readiness = ['evals/results/prontidao-20261219.md', 'evals/experiments/EXP-0012.md']

// Manually recounted from the public reports. Proposed limits come from the Observatory brief.
// Each comparison records the reference first, even when the alternative is newer.
const proposals: Expectation[] = [
  ['investigation-detection', [2, 8], 90, 'insufficient', discovery, [2, 8], 300],
  ['investigation-critical', null, 100, 'unmeasured', discovery],
  ['investigation-precision', [8, 8], 98, 'insufficient', validation, [7, 7]],
  ['investigation-reproduction', [8, 8], 98, 'insufficient', validation, [7, 7]],
  ['investigation-stability', [2, 3], 90, 'insufficient', validation, [2, 3], 100],
  ['investigation-inconclusive', [0, 8], 2, 'insufficient', validation, [0, 7]],
  // EXP-0015 sent at most one source per query. The pre-cut 16/17 are not delivered counts.
  ['knowledge-recall-at-1', [14, 24], 90, 'insufficient', search],
  ['knowledge-recall-at-3', [14, 24], 95, 'insufficient', search],
  ['knowledge-precision', [14, 15], 95, 'insufficient', search],
  ['knowledge-abstention', [12, 12], 98, 'insufficient', search],
  // Nine negative controls in the hybrid report minus one absent-term relevance control.
  [
    'knowledge-isolation',
    [8, 8],
    100,
    'insufficient',
    ['evals/results/consulta-hibrida.md', ...search],
  ],
  ['automation-executable', [9, 10], 98, 'insufficient', [pilot, api]],
  [
    'automation-mutation',
    [125, 126],
    85,
    'insufficient',
    ['evals/results/mutacao.md', 'docs/engenharia/mutacao.md'],
    [118, 126],
  ],
  ['automation-detection', [147, 150], 90, 'insufficient', [...automation, api]],
  ['automation-instability', [0, 98], 1, 'blocked', automation, undefined, 100],
]

const frozen: Expectation[] = [
  ['knowledge-exp0015-top-three', [14, 24], [22, 24], 'missed', search, undefined, 24],
  ['automation-m02', [297, 300], 90, 'met', automation, undefined, 300],
  ['automation-m08', [198, 200], 100, 'missed', [...automation, pilot], undefined, 100],
  ['orchestration-intent', [20, 24], [23, 24], 'missed', operation, [2, 24], 24],
  ['orchestration-supported-decisions', [10, 12], [11, 12], 'missed', operation, [6, 12], 12],
  ['harness-equivalent-retries', [0, 2], 0, 'met', readiness],
]

const ceilings = new Set([
  'investigation-inconclusive',
  'automation-instability',
  'harness-equivalent-retries',
])
const catalog = buildOrbitGoals(fileURLToPath(new URL('../..', import.meta.url)))
const all = catalog.flatMap((area) => area.goals)

function checkObservation(
  actual: OrbitGoalObservation | null,
  count: Count | null,
  source: string | undefined,
) {
  if (!count) return assert.equal(actual, null)
  assert.ok(actual)
  assert.deepEqual([actual.numerator, actual.denominator], count)
  assert.equal(actual.source.path, source)
  assert.ok(Math.abs(actual.percent - (100 * count[0]) / count[1]) < 1e-10)
}

test('V4 covers every measured and pending category exactly once in its own area', () => {
  assert.deepEqual(all.map((g) => g.id).sort(), [...proposals, ...frozen].map(([id]) => id).sort())
  assert.equal(catalog.find((a) => a.id === 'security')?.goals.length, 0)
  for (const area of catalog)
    for (const goal of area.goals) assert.ok(goal.id.startsWith(area.id + '-'))
})

for (const entry of [...proposals, ...frozen]) {
  const [id, current, limit, status, sources, other, minimum] = entry
  test('V4 evidence, threshold and decision for ' + id, () => {
    const goal = all.find((g) => g.id === id)
    assert.ok(goal)
    const [n, d] = typeof limit === 'number' ? [limit, 100] : limit
    assert.equal(goal.target.authority, proposals.includes(entry) ? 'proposed' : 'frozen')
    assert.equal(goal.target.direction, ceilings.has(id) ? 'at-most' : 'at-least')
    assert.equal(goal.target.minimumSample, minimum ?? null)
    assert.deepEqual(
      goal.target.fraction,
      typeof limit === 'number' ? undefined : { numerator: n, denominator: d },
    )
    assert.ok(Math.abs(goal.target.percent - (100 * n) / d) < 1e-10)
    assert.ok(!goal.targetUnavailable)
    assert.equal(goal.status, status)
    assert.deepEqual(goal.sources.map((s) => s.path).sort(), [...sources].sort())
    checkObservation(goal.observation, current, sources[0])
    checkObservation(goal.comparison?.previous ?? null, other ?? null, sources[0])
    assert.equal(
      goal.observation?.plannedDenominator ?? null,
      id === 'automation-instability' ? 100 : null,
    )
    if (!current || status === 'blocked') return assert.equal(goal.thresholdResult, null)
    const margin = current[0] * d - current[1] * n
    const reached = ceilings.has(id) ? margin <= 0 : margin >= 0
    assert.equal(goal.thresholdResult, reached ? 'met' : 'missed')
  })
}

test('withheld protocols hide thresholds and measurements from all V4 surfaces', () => {
  const goals = buildOrbitGoals('absent-checkout')
  const area = goals.find((row) => row.id === 'orchestration')
  assert.ok(area)
  const card = area.goals[0]
  assert.ok(card?.targetUnavailable)
  const run = {
    goals: [area],
    map: { revision: 'test', commits: 0, nodes: [], issues: [] },
    results: [],
    unavailableStudies: ['EXP-0009'],
  }
  for (const html of [summary(run), areaChart(area), individual(card), costs(run)]) {
    assert.match(html, /revisão/)
    assert.doesNotMatch(
      html,
      /95,83|91,67|23 de 24|20 de 24|data-target=|data-result=|data-demo|US\$/,
    )
  }
})

test('the chart refuses values outside the shared percentage scale including malformed alternative readings', () => {
  const area = catalog[0]
  const goal = area?.goals[0]
  assert.ok(area && goal?.comparison)
  for (const value of [NaN, Infinity, -1, 101]) {
    const target = { ...goal.target, percent: value }
    assert.throws(() => areaChart({ ...area, goals: [{ ...goal, target }] }), /Invalid goal chart/)
    const comparison = {
      ...goal.comparison,
      previous: { ...goal.comparison.previous, percent: value },
    }
    assert.throws(() => individual({ ...goal, comparison }), /Invalid goal chart/)
  }
})

test('the partial instability rate names the completed denominator separately from the plan', () => {
  const goal = all.find((row) => row.id === 'automation-instability')
  assert.ok(goal)
  assert.match(goal.formula, /÷ séries de API concluídas/)
  assert.match(goal.formula, /100 séries previstas/)
})
