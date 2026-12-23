import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import { convertApiCapture } from '../../src/modules/automation/api/capture/index.js'
import { projectReadings } from '../../src/modules/automation/api/capture/normalize.js'
import type { Reading } from '../../src/modules/automation/api/capture/runner/api-capture-model.js'
import type { Terminal } from '../../src/modules/automation/diagnostics/types.js'
import { loadMaintenance } from '../../src/modules/automation/maintenance/request.js'
import {
  allPhases,
  capture,
  CASE,
  type CaseRun,
  match,
  mismatch,
  workspace,
} from '../support/maintenance-fixtures.js'

type Run = ReturnType<typeof capture>
type Saved = ReturnType<typeof convertApiCapture>

const convert = ({ plan, report }: Run) => convertApiCapture({ ...plan, report })

const passing = () => capture([{ readings: [match()] }])

/** Load one saved conversion through a request, as an operator would. */
function loader(t: TestContext) {
  const { root, save, saveRun, request } = workspace(t)
  const load = (value: unknown, native: Run = passing()) => {
    // request() rewrites the files of its default run `atual`, so this run needs another ID.
    const saved = { id: 'salva', normalized: save('qa/s.json', value) }
    const evidence = [saveRun('nativa', native), saved]
    return loadMaintenance(root, request({ evidence, current: 'nativa' }))
  }
  return { root, save, saveRun, request, load }
}

/** Report every case that was accepted or refused for another reason, not only the first one. */
async function refusals(
  load: (value: unknown) => Promise<unknown>,
  table: [string, unknown, RegExp][],
) {
  const wrong: string[] = []
  for (const [name, value, message] of table)
    await load(value).then(
      () => wrong.push(name + ': accepted'),
      (error: unknown) => {
        if (!message.test(String(error))) wrong.push(name + ': ' + String(error))
      },
    )
  assert.deepEqual(wrong, [])
}

/** Change the single trace and its details together, so that only the new rules can refuse. */
function claim(
  readings: Reading[],
  terminal: Terminal,
  nativeStatus: Saved['attempts'][number]['nativeStatus'],
  phases = allPhases,
) {
  const saved = convert(passing())
  const projection = projectReadings(readings, terminal)
  return {
    ...saved,
    batch: {
      ...saved.batch,
      traces: saved.batch.traces.map((trace) => ({ ...trace, ...projection })),
    },
    attempts: saved.attempts.map((item) => ({
      ...item,
      nativeStatus,
      phases,
      terminal: projection.terminal,
      checkpoints: readings,
    })),
  }
}

test('refuses a conversion whose batch was relabeled over its traces', async (t) => {
  const { load } = loader(t)
  const saved = convert(passing())
  const scoped = (change: object) => ({
    ...saved,
    batch: { ...saved.batch, scope: { ...saved.batch.scope, ...change } },
  })
  await refusals(load, [
    ['delivery', { ...saved, batch: { ...saved.batch, delivery: 'v3' } }, /delivery differs/u],
    ['test revision', scoped({ testRevision: 'suite-2' }), /trace scope differs/u],
    ['project', scoped({ project: 'other' }), /trace scope differs/u],
  ])
})

test('never lets a relabeled correct run act as a false positive control', async (t) => {
  const { root, save, saveRun, request } = loader(t)
  const saved = convert(passing())
  const control = { ...saved, batch: { ...saved.batch, delivery: 'v3' } }
  const evidence = [
    saveRun('atual', passing()),
    saveRun('defeito', capture([{ readings: [mismatch()] }], { delivery: 'v2', run: 'run-2' })),
    { id: 'controle', normalized: save('qa/controle.json', control) },
  ]
  const trials = [
    { requirement: 'RES-01-A', correct: 'atual', defective: 'defeito', control: 'controle' },
  ]
  await assert.rejects(
    loadMaintenance(root, request({ evidence, trials })),
    /trace delivery differs/u,
  )
})

test('refuses declarations that the native conversion could not have accepted', async (t) => {
  const { load } = loader(t)
  const saved = convert(passing())
  const [planned] = saved.batch.expected
  assert.ok(planned)
  const other = { ...planned, run: 'run-9', retry: 1 }
  const expecting = (expected: unknown[]) => ({ ...saved, batch: { ...saved.batch, expected } })
  await refusals(load, [
    ['empty', expecting([]), /declares no expected attempt/u],
    ['duplicate', expecting([planned, planned]), /repeats an expected attempt/u],
    ['mixed runs', expecting([planned, other]), /expected attempts mix runs/u],
    ['trace of another run', expecting([{ ...planned, run: 'run-9' }]), /belongs to another run/u],
    ['promotion', { ...saved, promotion: 'approved' }, /promotion must be manual-review/u],
    ['nativeProject', { ...saved, nativeProject: 1 }, /Invalid normalized capture nativeProject/u],
  ])
})

test('refuses foreign items and attempts that contradict the selected native project', async (t) => {
  const { load } = loader(t)
  const saved = convert(passing())
  const [planned] = saved.batch.expected
  assert.ok(planned)
  const good = { attempt: planned, nativeId: 'n-9', nativeProject: 'web', nativeStatus: 'passed' }
  const bad: [string, unknown][] = [
    ['same project', { ...good, nativeProject: '' }],
    ['another run', { ...good, attempt: { ...planned, run: 'run-9' } }],
    ['invalid attempt', { ...good, attempt: { ...planned, retry: -1 } }],
    ['empty ID', { ...good, nativeId: '' }],
    ['unknown status', { ...good, nativeStatus: 'approved' }],
    ['no project', { ...good, nativeProject: null }],
    ['extra field', { ...good, extra: 1 }],
    ['missing fields', { attempt: planned }],
    ['not an object', null],
  ]
  const moved = saved.attempts.map((item) => ({ ...item, nativeProject: 'web' }))
  const foreign = /Invalid normalized capture foreign attempt/u
  await refusals(load, [
    ...bad.map(([name, item]): [string, unknown, RegExp] => [
      name,
      { ...saved, foreignAttempts: [item] },
      foreign,
    ]),
    ['moved attempt', { ...saved, attempts: moved }, /attempt is of another nativeProject/u],
  ])
})

test('refuses terminal states that the native status cannot produce', async (t) => {
  const { load } = loader(t)
  const passed: Terminal = { kind: 'passed' }
  const failed: Terminal = { kind: 'failed', sequence: 1 }
  const skipped: Terminal = { kind: 'skipped', code: 'native-skipped' }
  const stopped: Terminal = { kind: 'interrupted', code: 'native-timeout' }
  const broken = [{ phase: 'cleanup' as const, status: 'failed' as const }]
  const table: [string, ReturnType<typeof claim>][] = [
    ['skipped from passed', claim([], skipped, 'passed')],
    ['passed from skipped', claim([match()], passed, 'skipped')],
    ['interrupted from skipped', claim([match()], stopped, 'skipped')],
    ['passed from failed', claim([match()], passed, 'failed')],
    ['passed without reading', claim([], passed, 'passed')],
    ['passed with mismatch', claim([match(), mismatch()], passed, 'passed')],
    ['passed with broken phase', claim([match()], passed, 'passed', broken)],
    ['failed from passed', claim([mismatch()], failed, 'passed')],
    ['failed without mismatch', claim([match()], failed, 'failed')],
    ['failed after mismatch', claim([mismatch(), mismatch()], failed, 'failed')],
    ['failed with broken phase', claim([mismatch()], failed, 'failed', broken)],
  ]
  const message = /terminal contradicts its native result/u
  await refusals(
    load,
    table.map(([name, value]) => [name, value, message]),
  )
  // A failure with no comparison has no valid sequence, so the batch validator already refuses it.
  await assert.rejects(load(claim([], failed, 'failed')), /Invalid normalized capture batch/u)
})

/** Copy the first native attempt as another retry that the plan does not declare. */
function withAttempt(retry: number) {
  const run = passing()
  const [first] = run.report.attempts
  assert.ok(first)
  const [packet = ''] = first.packets
  const packets = [packet.replace('"retry":0', '"retry":' + retry)]
  run.report.attempts.push({ ...first, retry, packets })
  return run
}

function missingAttempt() {
  const run = capture([{ readings: [match()] }, { caseId: 'RES-02-X', readings: [match()] }])
  run.report.attempts.pop()
  return run
}

function namedProject() {
  const packets = [
    JSON.stringify({
      nativeId: 'native-1',
      nativeProject: 'api',
      caseId: CASE,
      retry: 0,
      repeat: 0,
      readings: [match()],
      phases: allPhases,
    }),
  ]
  const run = capture([
    { readings: [match()], native: { project: 'api', packets } },
    { readings: [match()], native: { project: 'web' } },
  ])
  run.plan.expected.pop()
  return { ...run, plan: { ...run.plan, nativeProject: 'api' } }
}

test('loads every untouched conversion as the native report', async (t) => {
  const { load } = loader(t)
  const one = (item: CaseRun) => capture([item])
  const table: [string, Run][] = [
    ['passed', passing()],
    ['failed', one({ readings: [mismatch()] })],
    ['skipped', one({ readings: [], native: { status: 'skipped', packets: [] } })],
    ['timed out', one({ readings: [match()], native: { status: 'timedOut' } })],
    ['interrupted', one({ readings: [match()], native: { status: 'interrupted' } })],
    ['interrupted but passed', one({ readings: [] })],
    ['missing planned attempt', missingAttempt()],
    ['unplanned retry', withAttempt(1)],
    ['repeated attempt', withAttempt(0)],
    ['named project', namedProject()],
  ]
  for (const [name, run] of table) {
    const context = await load(convert(run), run)
    const native = context.evidence.get('nativa')
    const saved = context.evidence.get('salva')
    assert.ok(native && saved, name)
    assert.deepEqual(saved.attempts, native.attempts, name)
    assert.deepEqual(saved.batch, native.batch, name)
    assert.equal(saved.foreignAttempts, native.foreignAttempts, name)
    assert.equal(saved.foreignAttempts, name === 'named project' ? 1 : 0, name)
  }
})

test('cannot compare captures from different native projects or products', async (t) => {
  for (const key of ['nativeProject', 'product']) {
    const { root, saveRun, request } = workspace(t)
    const other = passing()
    if (key === 'nativeProject') {
      Object.assign(other.plan, { nativeProject: 'second' })
      for (const attempt of other.report.attempts) attempt.project = 'second'
    } else {
      other.plan.scope.product = 'second'
      other.report.scope.product = 'second'
    }
    const path = request({
      evidence: [saveRun('original', passing()), saveRun('other', other)],
      current: 'original',
    })
    await assert.rejects(loadMaintenance(root, path), /share scope/)
  }
})

test('rejects a numeric expectation that would silently round to ten', async (t) => {
  const { root, request, save } = workspace(t)
  save('suite/docs/requisitos.json', '{"expected":10.0000000000000001}')
  await assert.rejects(loadMaintenance(root, request()), /Inexact JSON number|Invalid JSON/)
})
