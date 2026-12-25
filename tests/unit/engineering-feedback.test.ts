import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { benchmark, compare, statistics } from '../../scripts/engineering/benchmark.js'
import { manifest, measure, pilotMatches } from '../../scripts/engineering/cases.js'
import { runSuite } from '../../scripts/engineering/launch.js'
import { catalog, suggest } from '../../scripts/engineering/lessons.js'
import { withSuiteTemp } from '../../scripts/engineering/suite-temp.js'
import { telemetry } from '../../scripts/engineering/telemetry.js'
import {
  exclusiveFiles,
  graphFor,
  impact,
  inventory,
  lanes,
  suiteLanes,
} from '../../scripts/engineering/test-plan.js'
import type { Verdict } from '../../scripts/stability/analysis.js'

test('lessons are scoped, traceable and cannot leak private or suspended entries', (t) => {
  assert.ok(catalog('.').every((item) => item.state === 'observação'))
  const root = mkdtempSync(join(tmpdir(), 'qa-lesson-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const path of ['evals/aprendizados', 'evals/results', 'skills/qa-planejar'])
    mkdirSync(join(root, path), { recursive: true })
  const file = join(root, 'evals/aprendizados/APR-0001.md')
  const original = `# APR-0001 · Escolha
- Visibilidade · interna
- Estado · observação
- Escopo · qa-planejar
- Intervenção · A
- Comparação · B
- Resultado · 56/64
- Custo · 5 s
- Limites · Piloto
- Revisão · Reavaliar
- Evidência · [Relatório](../results/example.md)
- Trecho · Total de casos 56/64`
  writeFileSync(join(root, 'evals/results/example.md'), 'Total de casos 56/64')
  writeFileSync(join(root, 'skills/qa-planejar/SKILL.md'), '')
  writeFileSync(file, original)
  const list = catalog(root)
  const first = list[0]
  assert.ok(first)
  list.push(first, first, { ...first, id: 'APR-0004', title: 'Persistência' })
  assert.equal(suggest(list, 'qa-planejar', '').length, 3)
  assert.equal(suggest(list, 'qa-planejar', 'persistência')[0]?.id, 'APR-0004')
  assert.deepEqual(suggest(list, 'qa-planejar', 'inexistente'), [])
  assert.deepEqual(suggest(list, 'qa-investigar', ''), [])
  writeFileSync(file, original.replace('observação', 'suspensa'))
  assert.deepEqual(catalog(root), [])
  for (const [source, target] of [
    ['interna', 'privada'],
    ['../results/', '../else/'],
    ['observação', 'automática'],
    ['Custo', 'Resultado'],
    ['56/64', '51/64'],
    ['APR-0001', 'APR-0002'],
  ] as const) {
    writeFileSync(
      file,
      source === '56/64' ? original.replaceAll(source, target) : original.replace(source, target),
    )
    assert.throws(() => catalog(root))
  }
})

test('the CI switch preserves the complete serial invocation and rejects subsets', async () => {
  const args = ['--test', 'tests/**/*.test.ts']
  const calls: string[][] = []
  const record = (flags: string[]) => {
    calls.push(flags)
  }
  const parallel = async (parameters: string[]) => {
    calls.push(parameters)
    return { passed: true, tests: 2 }
  }
  await runSuite(args, undefined, record, parallel)
  await runSuite(args, '1', record, parallel)
  await runSuite(args, '2', record, parallel)
  for (const invalid of [undefined, { passed: false, tests: 2 }, { passed: true, tests: 0 }])
    await assert.rejects(
      runSuite(args, '2', record, async () => invalid),
      /Incomplete/,
    )
  await assert.rejects(runSuite(args, '4', record, parallel))
  await assert.rejects(runSuite(['--test', 'tests/unit/*.test.ts'], '2', record, parallel))
  await assert.rejects(runSuite([...args, '--test-only'], '1', record, parallel))
  assert.deepEqual(calls, [
    ['--test', '--test-concurrency=1', args[1]],
    ['--test', '--test-concurrency=1', args[1]],
    ['arm', '2'],
  ])
  await assert.rejects(
    runSuite(args, '2', record, async () => {
      throw new Error('crashed')
    }),
    /crashed/,
  )
})

test('the pilot is opt-in and every unknown resource is serial', () => {
  const all = inventory(false)
  const pilot = inventory(true)
  assert.equal(pilot.length, 16)
  const { serial, parallel } = lanes([...all, 'new'])
  assert.deepEqual(parallel, pilot)
  assert.ok(serial.includes('new'))
  assert.equal(serial.length + parallel.length, all.length + 1)
  assert.throws(() => lanes([]))
  assert.throws(() => lanes(['a', 'a']))
})

test('the suite owner cleans only its temporary directory and restores the environment', async () => {
  const prior = tmpdir()
  let owned = ''
  await withSuiteTemp(async () => {
    owned = tmpdir()
    assert.notEqual(owned, prior)
    assert.equal(process.env.TMP, owned)
    writeFileSync(join(owned, 'fixture'), 'sample')
    await assert.rejects(
      withSuiteTemp(async () => 0),
      /Another suite/,
    )
  })
  assert.equal(tmpdir(), prior)
  assert.equal(existsSync(owned), false)
  await assert.rejects(
    withSuiteTemp(async () => {
      owned = tmpdir()
      throw new Error('setup')
    }),
    /setup/,
  )
  assert.equal(existsSync(owned), false)
  assert.equal(tmpdir(), prior)
})

test('the scheduler partitions the full inventory once and keeps only the listed files alone', () => {
  const files = inventory(false)
  const extra = 'tests/unit/never-reviewed.test.ts'
  const exclusive = [
    'tests/contracts/consumer-install.test.ts',
    'tests/integration/parallel-read.test.ts',
    'tests/browser/performance-measure.test.ts',
  ]
  const { parallel, serial } = suiteLanes([...files, extra])
  for (const path of exclusive) assert.ok(serial.includes(path))
  assert.ok(parallel.includes(extra), 'a new file must share the machine by default')
  for (const prefix of ['browser', 'unit', 'integration', 'contracts'])
    assert.ok(parallel.some((file) => file.startsWith('tests/' + prefix + '/')))
  assert.deepEqual([...parallel, ...serial].sort(), [...files, extra].sort())
  assert.throws(() => suiteLanes([extra, extra]))
  const motivo = 'Mede tempo e precisa da máquina.'
  const row = { arquivo: extra, motivo }
  assert.deepEqual(exclusiveFiles([row]), new Set([extra]))
  const bad = [
    null,
    [],
    [row, row],
    [{ ...row, arquivo: '../test.ts' }],
    [extra],
    [{ ...row, motivo: '' }],
  ]
  for (const value of bad) assert.throws(() => exclusiveFiles(value))
})

test('shadow plans cover indirect imports and fall back on incomplete evidence', () => {
  const source = 'src/modules/one.ts'
  const tests = ['direct', 'indirect', 'other']
  const graph = new Map([
    ['direct', [source]],
    ['indirect', ['direct']],
    ['other', ['other']],
    [source, []],
  ])
  const report = impact(tests, [source], graph)
  assert.deepEqual(report.selected, ['direct', 'indirect'])
  assert.deepEqual(report.omitted, ['other'])
  assert.equal(impact(tests, ['other'], graph).full, false)
  for (const changes of [[], ['package.json'], ['src/core/a.ts'], [source, 'src/modules/lost.ts']])
    assert.equal(impact(tests, changes, graph).full, true)
  assert.equal(impact(tests, [source], new Map()).full, true)
  const file = 'tests/unit/api-discovery.test.ts'
  const serial = 'tests/contracts/architecture.test.ts'
  const unrelated = 'tests/unit/api-workflow.test.ts'
  const inputs = [serial, file, unrelated]
  const edges = new Map([
    [file, [source]],
    [source, []],
    [unrelated, []],
  ])
  assert.deepEqual(impact(inputs, [file], edges).selected, [serial, file])
  assert.deepEqual(impact(inputs, [source], edges).selected, [serial, file])
  assert.equal(impact(inputs, [source], new Map()).full, true)
  assert.ok(graphFor([file]).get(file)?.includes('src/modules/automation/api/contract.ts'))
})

test('ordered case IDs retain parent names, occurrence and disabled files', () => {
  const file = 'tests/one'
  const rows = manifest([file, 'empty'])
  const child = { name: 'same', nesting: 1, file, details: {} }
  for (const name of ['one', 'two']) {
    rows.start({ name, nesting: 0 })
    rows.record(child, false)
    rows.record(child, false)
    rows.record({ ...child, name, nesting: 0, details: { type: 'suite' } }, false)
  }
  rows.record({ ...child, skip: true }, false)
  rows.record({ ...child, todo: true }, false)
  rows.record({ ...child, name: 'empty', file: 'empty', line: 1, column: 1 }, false)
  rows.record({ ...child, name: 'exit' }, true)
  const results = rows.results()
  assert.equal(pilotMatches(results), false)
  assert.equal(results.size, 8)
  assert.equal(results.get(JSON.stringify([file, ['one', 'same'], 2])), 'passed')
  assert.deepEqual([...results.values()].slice(-4), ['disabled', 'disabled', 'failed', 'disabled'])
})

function round(workers: number, ids = ['a', 'b']) {
  const cases = new Map<string, Verdict>(ids.map((id) => [id, 'passed']))
  return { workers, ms: workers === 1 ? 100 : 70, cases }
}

test('an omission, duplicate occurrence, disabled test or crash defeats a speedup', async () => {
  for (const ids of [['a'], ['a', 'b', 'b#2']])
    assert.equal(compare(round(1), round(2, ids)).gainPercent, null)
  for (const state of ['failed', 'disabled'] as const) {
    const changed = round(2)
    changed.cases.set('a', state)
    assert.equal(compare(round(1), changed).passed, false)
  }
  assert.deepEqual(statistics([4, 1, 6, 2]), { median: 3, p95: 6 })
  assert.throws(() => statistics([]))
  const order: number[] = []
  const report = await benchmark(true, 2, 2, async (_, workers) => {
    order.push(workers)
    return round(workers)
  })
  assert.deepEqual(order, [2, 1, 1, 2, 2, 1])
  assert.equal(report.pairs[0]?.warmup, true)
  assert.equal(report.metrics?.serial.median, 100)
  assert.equal(report.passed, true)
  const deadlines = new Set<AbortSignal>()
  await benchmark(false, 2, 1, async (_, workers, signal) => {
    assert.ok(signal)
    deadlines.add(signal)
    return round(workers)
  })
  assert.equal(deadlines.size, 2)
  let calls = 0
  const missing = await benchmark(false, 4, 3, async (_, workers) =>
    round(workers, ++calls <= 2 ? ['a', 'b'] : ['b']),
  )
  assert.equal(missing.passed, false)
  assert.equal(missing.metrics, null)
  assert.equal(calls, 4)
  await assert.rejects(benchmark(true, 8, 1))
  await assert.rejects(measure(['file'], 3))
  await assert.rejects(measure(['file'], 2, AbortSignal.abort()))
})

test('telemetry separates queue, first check, total worker time and cancellations', () => {
  const stamp = (sec: number) => new Date(sec * 1000).toISOString()
  const run = {
    created_at: stamp(1),
    run_started_at: stamp(2),
    id: 1,
    run_attempt: 2,
    head_sha: 'a',
    pull_requests: [{ base: { sha: 'b' } }],
    conclusion: 'success',
  }
  const stage = {
    name: 'Run npm run quality',
    started_at: stamp(5),
    completed_at: stamp(10),
    conclusion: 'success',
  }
  const job = {
    ...stage,
    created_at: stamp(3),
    labels: ['windows'],
    steps: [stage],
    completed_at: stamp(16),
  }
  const page = { jobs: [job, job], total_count: 2 }
  const report = telemetry(run, page)
  assert.equal(report.jobs[0]?.queueSeconds, 2)
  assert.equal(report.firstFeedbackSeconds, 8)
  assert.equal(report.runnerSeconds, 22)
  assert.equal(report.base, 'b')
  const interrupted = telemetry(
    { ...run, conclusion: 'cancelled', pull_requests: [] },
    { jobs: [{ ...job, completed_at: null, steps: [] }], total_count: 1 },
  )
  assert.equal(interrupted.state, 'cancelled')
  assert.equal(interrupted.base, null)
  assert.equal(interrupted.firstFeedbackSeconds, null)
  assert.equal(interrupted.runnerSeconds, null)
  assert.throws(() => telemetry(run, { ...page, total_count: 3 }))
  assert.throws(() =>
    telemetry(run, { jobs: [{ ...job, completed_at: stamp(0) }], total_count: 1 }),
  )
  assert.throws(() => telemetry({ ...run, created_at: 'invalid' }, page))
})
