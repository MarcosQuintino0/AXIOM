import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'

import { Details, type DetailSource, isOpen } from '../../src/modules/axiom/details.js'
import { GitHub, type RunDetail } from '../../src/modules/axiom/github.js'
import { laboratory } from '../../src/modules/axiom/lab.js'
import { serve } from '../../src/modules/axiom/server.js'
import type { Pipeline } from '../../src/modules/axiom/sources.js'
import { Workspace } from '../../src/modules/axiom/workspace.js'

const run = (id: number, status = 'success'): Pipeline => ({
  project: 'o/r',
  id,
  status,
  ref: 'main',
  sha: 'a'.repeat(40),
  updated: '2026-12-23T10:00:00Z',
})
const good: RunDetail = {
  jobs: [{ id: 1, name: 'j', status: 'success', started: '', ended: '', steps: [] }],
  tests: [],
  gap: '',
}
const bad: RunDetail = { jobs: [], tests: undefined, gap: 'falha na consulta' }
type Log = DetailSource['log']
function details(
  answer: () => Promise<RunDetail> = async () => good,
  log: Log = async () => 'line',
) {
  const read: number[] = []
  const store = new Details({
    detail: (_, id) => {
      read.push(id)
      return answer()
    },
    log,
  })
  return { store, read }
}

test('a finished run is read once; an open one again after its time', async (context) => {
  context.mock.timers.enable({ apis: ['Date'], now: 1_000_000 })
  const { store, read } = details()
  assert.ok(isOpen(run(2, 'running')))
  for (const item of [run(1), run(2, 'running')]) {
    assert.equal(store.get(item), undefined)
    await store.read(item)
    await store.read(item)
    assert.equal(store.get(item), good)
  }
  assert.deepEqual(read, [1, 2])
  context.mock.timers.tick(9000)
  await store.read(run(1))
  await store.read(run(2, 'running'))
  assert.deepEqual(read, [1, 2, 2])
  assert.equal(store.get({ ...run(1), updated: '2026-12-23T11:00:00Z' }), undefined)
})

test('request reads at most six at a time and skips open runs', async () => {
  let active = 0
  let peak = 0
  const { store, read } = details(async () => {
    peak = Math.max(peak, ++active)
    await wait(5)
    active--
    return good
  })
  store.request([...Array.from({ length: 20 }, (_, i) => run(i + 1)), run(99, 'running')])
  assert.equal(store.loading, true)
  for (let turn = 0; store.loading && turn < 200; turn++) await wait(5)
  assert.equal(store.loading, false)
  assert.equal(peak, 6)
  assert.equal(read.length, 20)
})

test('a failed log reading is tried again and a good one is kept', async () => {
  let calls = 0
  const { store } = details(undefined, async () => {
    if (++calls === 1) throw new Error('falha')
    return 'line'
  })
  await store.readLog('o/r', 7)
  assert.equal(store.log(7), undefined)
  await store.readLog('o/r', 7)
  await store.readLog('o/r', 7)
  assert.equal(store.log(7), 'line')
  assert.equal(calls, 2)
})

test('a failed reading of a finished run can be tried again', async () => {
  let calls = 0
  const { store } = details(async () => (++calls === 1 ? bad : good))
  await store.read(run(1))
  assert.equal(store.get(run(1))?.gap, 'falha na consulta')
  await store.read(run(1))
  assert.equal(store.get(run(1)), good)
})

test('a run being read is not queued and read a second time', async () => {
  const { store, read } = details(async () => {
    await wait(20)
    return good
  })
  store.request([run(1)])
  store.request([run(1)])
  await wait(80)
  assert.deepEqual(read, [1])
})

/** A served workspace whose GitHub client records every program call. */
async function panel(context: TestContext, demo: boolean) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-details-'))
  const sample = await laboratory()
  const calls: string[] = []
  const github = new GitHub(async (_, args) => {
    calls.push(String(args.at(-1)))
    return { code: 1, stdout: Buffer.alloc(0), stderr: '' }
  })
  const profile = demo
    ? sample.profile
    : {
        ...sample.profile,
        scopes: [],
        sources: { zoho: {}, ids: [], projects: ['group/on-gitlab'], github: [] },
      }
  const options = { folder, demo, allowAssistant: false, delay: 5, github }
  const space = new Workspace(profile, options)
  const server = await serve(space)
  context.after(async () => {
    await server.close()
    sample.close()
    rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
  })
  const visit = async (runs: Pipeline[]) => {
    const first = runs[0]
    assert.ok(first)
    const project = encodeURIComponent(first.project)
    const job = `&job=${first.id * 10}`
    for (const view of [
      'home',
      'runs',
      'suites',
      `suite&project=${project}`,
      'simulate',
      `run&project=${project}&id=${first.id}${job}`,
    ])
      assert.equal((await fetch(server.url + '?view=' + view)).status, 200, view)
  }
  return { space, visit, calls }
}

test('a GitLab project never reaches the injected GitHub client', async (context) => {
  const { space, visit, calls } = await panel(context, false)
  const runs = [{ ...run(1), project: 'group/on-gitlab' }]
  space.snapshot = { ...space.snapshot, pipelines: runs }
  assert.equal(space.detailed(runs[0] as Pipeline), false)
  await visit(runs)
  assert.deepEqual(calls, [])
})

test('the demonstration never reaches the injected GitHub client', async (context) => {
  const { space, visit, calls } = await panel(context, true)
  const runs = space.snapshot.pipelines
  assert.ok(space.detailed(runs[0] as Pipeline))
  await visit(runs)
  assert.deepEqual(calls, [])
})

test('a workflow retry without attributable artifacts cannot inherit old results', async () => {
  const store = new Details({
    detail: async (_project, _id, _finished, attempt) =>
      attempt === 2 ? { ...good, tests: undefined, gap: 'retry' } : good,
    log: async () => '',
  })
  const original = { ...run(1), attempt: 1 }
  const retry = { ...original, attempt: 2 }
  await store.read(original)
  assert.equal(store.get(retry), undefined)
  await store.read(retry)
  assert.equal(store.get(retry)?.gap, 'retry')
  assert.equal(store.get(original), good)
})
