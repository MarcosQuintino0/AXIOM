import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  automations,
  bySeverity,
  lastResult,
  type Pipeline,
  runDate,
  runNumber,
  streakAt,
  summaryStatus,
  testTrail,
} from '../../src/modules/axiom/health.js'
import type { TestResult } from '../../src/modules/axiom/junit.js'
import type { Workspace } from '../../src/modules/axiom/workspace.js'

/** Pipelines of one project from statuses given newest first. */
const runs = (project: string, ...statuses: string[]): Pipeline[] =>
  statuses.map((status, position) => ({
    project,
    id: 100 - position,
    ref: 'main',
    sha: 'abc1234',
    status,
    updated: new Date(Date.UTC(2026, 0, 2, 20 - position)).toISOString(),
  }))

const space = (projects: string[], pipelines: Pipeline[]) =>
  ({
    profile: { sources: { projects } },
    snapshot: { pipelines },
  }) as unknown as Workspace

const one = (...statuses: string[]) => {
  const [item] = automations(space(['demo/api'], runs('demo/api', ...statuses)))
  assert.ok(item)
  return item
}

test('keeps the configured order and drops invalid project names', () => {
  const found = automations(space(['demo/web', 'not-a-project', 'demo/api'], []))
  assert.deepEqual(
    found.map((item) => item.project),
    ['demo/web', 'demo/api'],
  )
})

test('orders runs from the newest, whatever order the source gave', () => {
  const shuffled = runs('demo/api', 'failed', 'success', 'success').toReversed()
  const [item] = automations(space(['demo/api'], shuffled))
  assert.deepEqual(
    item?.runs.map((run) => run.id),
    [100, 99, 98],
  )
  assert.equal(item?.status, 'failed')
})

test('sorts what needs a decision first', () => {
  const projects = ['demo/pass', 'demo/idle', 'demo/run', 'demo/none', 'demo/fail']
  const pipelines = [
    ...runs('demo/pass', 'success'),
    ...runs('demo/idle', 'canceled'),
    ...runs('demo/run', 'running'),
    ...runs('demo/fail', 'failed'),
  ]
  assert.deepEqual(
    bySeverity(automations(space(projects, pipelines))).map((item) => item.project),
    ['demo/fail', 'demo/none', 'demo/run', 'demo/idle', 'demo/pass'],
  )
})

test('a project without a reading is never a success', () => {
  const item = one()
  assert.equal(item.status, 'none')
  assert.equal(item.latest, undefined)
  assert.equal(item.failures, 0)
})

test('a run in progress does not hide the failures before it', () => {
  const item = one('running', 'failed', 'failed', 'success')
  assert.equal(item.status, 'running')
  assert.equal(item.failures, 2)
  assert.equal(item.lastPassed?.id, 97)
})

test('when every run failed there is no last passing run', () => {
  const item = one('failed', 'failed', 'failed')
  assert.equal(item.failures, 3)
  assert.equal(item.lastPassed, undefined)
})

test('the last passing run is only reported right before the failures', () => {
  assert.equal(one('success', 'failed', 'success').lastPassed, undefined)
  assert.equal(one('failed', 'success', 'failed').lastPassed?.id, 99)
})

test('a run without a result neither hides nor clears the failures before it', () => {
  for (const status of ['pending', 'created', 'manual', 'canceled', 'skipped']) {
    const item = one(status, 'failed', 'failed', 'success')
    assert.equal(item.failures, 2, status)
    assert.equal(item.lastPassed?.id, 97, status)
  }
  assert.equal(one('failed', 'canceled', 'success').lastPassed?.id, 98)
})

test('retrying an old run does not hide the newest failure', () => {
  const [failed, retried] = runs('demo/api', 'failed', 'success')
  assert.ok(failed && retried)
  retried.updated = '2027-01-01T00:00:00.000Z'
  const [item] = automations(space(['demo/api'], [retried, failed]))
  assert.equal(item?.status, 'failed')
  assert.equal(item?.failures, 1)
})

test('a success on another branch does not clear the failures of a branch', () => {
  const pipelines = runs('demo/api', 'success', 'failed', 'success', 'success')
  const [other, , , unrelated] = pipelines
  assert.ok(other && unrelated)
  other.ref = unrelated.ref = 'feature/x'
  const [item] = automations(space(['demo/api', 'demo/web'], pipelines))
  assert.equal(item?.status, 'success')
  assert.equal(item?.branch, 'main')
  assert.equal(item?.failures, 1)
  assert.equal(item?.lastPassed?.id, 98)
  assert.equal(bySeverity([one('running'), item]).at(0), item)
})

test('the number and date shown come from the service when it tells them', () => {
  const [plain] = runs('demo/api', 'success')
  assert.ok(plain)
  assert.equal(runNumber(plain), 100)
  assert.equal(runNumber({ ...plain, number: 7 }), 7)
  assert.equal(runDate(plain), plain.updated)
  assert.equal(runDate({ ...plain, started: '2026-01-01T00:00:00Z' }), '2026-01-01T00:00:00Z')
  assert.equal(lastResult(runs('demo/api', 'running', 'canceled', 'failed', 'success'))?.id, 98)
  assert.equal(lastResult(runs('demo/api', 'running')), undefined)
})

test('the past of a test follows only the runs whose report lists it', () => {
  const list = runs('demo/api', 'failed', 'failed', 'success', 'failed', 'success')
  const statuses: (TestResult['status'] | undefined)[] = [
    'failed',
    'skipped',
    undefined,
    'failed',
    'passed',
  ]
  const tests = (run: Pipeline) => {
    const status = statuses[100 - run.id]
    return status ? [{ name: 'a', file: 'f', status } as TestResult] : undefined
  }
  const trail = testTrail(list, tests, { name: 'a', file: 'f' })
  assert.deepEqual(
    trail.map((point) => point.run.id),
    [100, 99, 97, 96],
  )
  const newest = list[0]
  assert.ok(newest)
  const streak = streakAt(trail, newest)
  assert.equal(streak.failures, 2)
  assert.equal(streak.first?.id, 97)
  assert.equal(streak.lastPassed?.id, 96)
  assert.equal(testTrail(list, tests, { name: 'a', file: 'other' }).length, 0)
  assert.equal(streakAt([], newest).first, undefined)
})

test('skipped and passing observations preserve the gap regardless of order', () => {
  const row: TestResult = {
    file: 'sales.ts',
    name: 'saves',
    status: 'passed',
    seconds: 1,
    expected: '',
    received: '',
    message: '',
    detail: '',
  }
  const rows: TestResult[] = [row, { ...row, status: 'skipped' }]
  assert.equal(summaryStatus(rows), 'skipped')
  assert.equal(summaryStatus(rows.toReversed()), 'skipped')
})
