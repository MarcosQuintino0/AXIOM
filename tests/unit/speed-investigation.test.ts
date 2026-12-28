import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import type { InvestigationEngine } from '../../scripts/lab/investigation-engine.js'
import {
  checkLease,
  decideSpeed,
  median,
  orderOf,
  type SpeedPair,
  speedReport,
  summarize,
  validPairs,
} from '../../scripts/lab/speed-report.js'
import {
  checkRoute,
  expectedActions,
  expectedCommands,
  followRoute,
  lamp,
} from '../../scripts/lab/speed-route.js'
import { claimOutput } from '../../scripts/lab/speed-study.js'

function pairs(): SpeedPair[] {
  return Array.from({ length: validPairs }, (_, index) => ({
    pair: index + 1,
    order: orderOf(index + 1),
    msA: index === 0 ? 1100 : 100,
    msB: 50,
  }))
}

function observed() {
  return {
    skills: ['qa-investigar'],
    sources: ['lamp-guide'],
    actions: structuredClone(expectedActions),
    receipt: 'recorded',
  }
}

/** Answer the route from the expected actions, without any process. */
function scriptedEngine(commands: string[]): InvestigationEngine {
  const bodies = expectedActions.flatMap(({ result, replayed }) => [result, replayed])
  let runs = 0
  const answers: Record<string, () => unknown> = {
    product: () => ({
      status: 'prepared',
      executionRequested: true,
      workflow: [{ skill: 'qa-investigar' }],
      knowledge: { status: 'consulted', results: [{ hits: [{ source: 'lamp-guide' }] }] },
    }),
    close: () => ({ productReceipt: { status: 'recorded' } }),
  }
  const execution = () => {
    const body = bodies[runs++]
    const observations = [{ step: 1, action: 'api', value: { status: 200, body } }]
    return { id: 'E' + runs, status: 'passed', observations }
  }
  return {
    async json(command) {
      commands.push(command)
      return (answers[command] ?? execution)()
    },
    async text(command) {
      commands.push(command)
      return 'Guide\n{}'
    },
  }
}

test('the arm that starts alternates in every pair, including the warm-up', () => {
  assert.deepEqual([0, 1, 2, 3, 4].map(orderOf), ['BA', 'AB', 'BA', 'AB', 'BA'])
  for (const pair of [-1, 0.5, NaN]) assert.throws(() => orderOf(pair), /pair number/)
})

test('the study requires both variables of the laboratory queue', () => {
  checkLease({ LAB_VAGA: 'slot', LAB_PROJETO: 'project' })
  const refused = [{}, { LAB_VAGA: 'slot' }, { LAB_VAGA: ' ', LAB_PROJETO: 'project' }]
  for (const env of refused) assert.throws(() => checkLease(env), /laboratory queue/)
})

test('the median covers odd and even counts and refuses an empty list', () => {
  assert.equal(median([9, 1, 5]), 5)
  assert.equal(median([10, 2, 4, 1]), 3)
  assert.throws(() => median([]), /at least one/)
})

test('the ratio of the totals stays separate from the median of the pairs', () => {
  assert.deepEqual(summarize(pairs()), {
    totalMs: { A: 2000, B: 500 },
    medianMs: { A: 100, B: 50 },
    ratioOfTotals: 0.25,
    medianPairRatio: 0.5,
  })
})

test('an incomplete, reordered or invalid series has no summary', () => {
  const [first, ...others] = pairs()
  assert.ok(first)
  assert.throws(() => summarize(others), /valid pairs/)
  assert.throws(() => summarize([{ ...first, order: 'BA' }, ...others]), /order/)
  assert.throws(() => summarize([{ ...first, pair: 2 }, ...others]), /order/)
  for (const msB of [0, -1, NaN, Infinity])
    assert.throws(() => summarize([{ ...first, msB }, ...others]), /positive durations/)
})

test('the report keeps timings and orders without mission content', () => {
  const report = speedReport(pairs())
  assert.equal(report.pairs.length, validPairs)
  assert.deepEqual(report.pairs[1], { pair: 2, order: 'BA', msA: 100, msB: 50 })
  assert.doesNotMatch(JSON.stringify(report), /lamp|toggle/i)
})

test('the route sends the fixed commands in order and returns the expected observations', async () => {
  const commands: string[] = []
  const result = await followRoute(scriptedEngine(commands), 'workspace')
  assert.deepEqual(commands, ['product', ...expectedCommands])
  checkRoute(result)
})

test('the simulator agrees with the expectations written by hand', () => {
  for (const { result } of expectedActions) {
    const steps = Array.from({ length: result.toggles }, () => ({ action: 'toggle' }))
    assert.deepEqual(lamp(steps), result)
  }
  assert.throws(() => lamp([{ action: 'break' }]), /Unknown action/)
})

test('a different flow, source, replay or receipt invalidates the route', () => {
  checkRoute(observed())
  const [first, ...others] = expectedActions
  assert.ok(first)
  const changed = { ...first, replayed: { on: false, toggles: 1 } }
  const refused: [object, RegExp][] = [
    [{ skills: ['qa-planejar'] }, /flow/],
    [{ sources: [] }, /sources/],
    [{ sources: ['lamp-guide', 'other'] }, /sources/],
    [{ actions: [changed, ...others] }, /replay/],
    [{ actions: others }, /replay/],
    [{ receipt: 'existing' }, /receipt/],
  ]
  for (const [change, message] of refused)
    assert.throws(() => checkRoute({ ...observed(), ...change }), message)
  assert.throws(() => checkRoute(null), /flow/)
})

test('the output folder must be absolute, new and outside Git', (t) => {
  const base = mkdtempSync(join(tmpdir(), 'speed-study-'))
  t.after(() => rmSync(base, { recursive: true, force: true, maxRetries: 3 }))
  const output = claimOutput(join(base, 'study'))
  assert.ok(existsSync(output))
  assert.throws(() => claimOutput(output), /new output folder/)
  assert.throws(() => claimOutput('study'), /absolute/)
  assert.throws(() => claimOutput(undefined), /absolute/)
  const checkout = join(base, 'checkout')
  mkdirSync(join(checkout, '.git'), { recursive: true })
  assert.throws(() => claimOutput(join(checkout, 'study')), /outside Git/)
  assert.equal(existsSync(join(checkout, 'study')), false)
})

test('the savings gate counts strict wins and checks each order before rounding', () => {
  const series = (base: number, ties = 0) =>
    pairs().map((p, i) => ({ ...p, msA: 100, msB: i < ties ? 100 : base }))
  assert.equal(decideSpeed(series(85)).met, true)
  assert.equal(decideSpeed(series(85.0001)).met, false)
  assert.equal(decideSpeed(series(50, 1)).met, true)
  assert.equal(decideSpeed(series(50, 2)).met, false)
  const uneven = series(20)
  const first = uneven[0]
  assert.ok(first)
  first.msB = 420
  assert.equal(decideSpeed(uneven).met, false)
})
