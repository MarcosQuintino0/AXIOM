import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  CASES,
  LABORATORIES,
  syntheticBenchmark,
} from '../../examples/automation-benchmark/synthetic.js'
import {
  benchmarkCommand,
  renderBenchmark,
} from '../../src/modules/automation/maintenance/benchmark/index.js'
import type { BenchmarkReport } from '../../src/modules/automation/maintenance/benchmark/model.js'

type Input = ReturnType<typeof syntheticBenchmark>

/** Synthetic input presented as real executions, so that the whole protocol can be reached. */
function declaredReal(input = syntheticBenchmark()) {
  for (const { runs } of input.request.laboratories)
    for (const run of runs) run.executor = { id: 'maquina-1', kind: 'local' }
  return input
}

function save(t: TestContext, { request, files }: Input) {
  const root = mkdtempSync(join(tmpdir(), 'qa-benchmark-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const [path, content] of Object.entries({ ...files, 'pedido.json': request })) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), JSON.stringify(content))
  }
  return root
}

const run = (t: TestContext, input: Input) => benchmarkCommand(save(t, input), 'pedido.json')

function first<T>(items: readonly T[] | undefined): T {
  const [item] = items ?? []
  assert.ok(item !== undefined)
  return item
}

const criteria = (report: BenchmarkReport) =>
  Object.fromEntries(
    first(first(report.laboratories).qualification).criteria.map((item) => [
      item.code,
      [item.verdict, ...item.reasons],
    ]),
  )

/** Change one saved file in place through its parsed content. */
function edit(input: Input, path: string, change: (text: string) => string) {
  assert.ok(input.files[path], path)
  const before = JSON.stringify(input.files[path])
  const after = change(before)
  assert.notEqual(after, before)
  input.files[path] = JSON.parse(after) as unknown
}

test('qualifies two products from native reports and captures without granting acceptance', async (t) => {
  const report = await run(t, declaredReal())
  assert.equal(report.status, 'evidence-sufficient')
  assert.equal(report.acceptance, 'not-granted')
  assert.deepEqual(report.coverage, {
    required: ['pedidos-local', 'reservas-local'],
    covered: ['pedidos-local', 'reservas-local'],
    missing: [],
    reasons: [],
  })
  for (const laboratory of report.laboratories) {
    const qualification = first(laboratory.qualification)
    assert.deepEqual(
      qualification.criteria.map(({ verdict }) => verdict),
      Array.from({ length: 7 }, () => 'met'),
    )
    assert.equal(first(qualification.defects).state, 'detected')
    assert.equal(first(qualification.controls).state, 'accepted')
    const [reference, candidate] = laboratory.performance.profiles
    assert.ok(reference && candidate)
    assert.equal(reference.duration?.median, 8055)
    assert.equal(candidate.duration?.median, 4455)
    assert.equal(reference.job.setup?.median, 3000)
    assert.equal(reference.job.artifacts, null)
    assert.equal(reference.job.tokens, null)
  }
})

test('keeps the shipped example pending because its executors are synthetic', async (t) => {
  const report = await run(t, syntheticBenchmark())
  assert.equal(report.status, 'pending')
  assert.deepEqual(report.coverage.covered, [])
  const { protocol, gain } = criteria(report)
  assert.ok(protocol)
  assert.equal(protocol[0], 'pending')
  assert.ok(protocol.includes('executor-synthetic'))
  assert.deepEqual(gain, ['pending', 'quality-first'])
})

test('generates the shipped example without replacing files', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'qa-benchmark-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const script = fileURLToPath(
    new URL('../../examples/automation-benchmark/generate.ts', import.meta.url),
  )
  const generate = () =>
    spawnSync(process.execPath, ['--import', 'tsx', script, root], { encoding: 'utf8' })
  const created = generate()
  assert.equal(created.status, 0, created.stderr)
  const saved = readFileSync(join(root, 'pedido.json'), 'utf8')
  assert.deepEqual(JSON.parse(saved), JSON.parse(JSON.stringify(syntheticBenchmark().request)))
  const repeated = generate()
  assert.equal(repeated.status, 1)
  assert.match(repeated.stderr, /EEXIST/u)
})

test('does not qualify one product on its own', async (t) => {
  const report = await run(t, declaredReal(syntheticBenchmark(LABORATORIES.slice(0, 1))))
  assert.equal(first(first(report.laboratories).qualification).status, 'evidence-sufficient')
  assert.equal(report.status, 'pending')
  assert.deepEqual(report.coverage.reasons, ['products-insufficient: 1/2'])
})

test('keeps a required laboratory without evidence as missing', async (t) => {
  const input = declaredReal()
  const report = await run(t, {
    ...input,
    request: { ...input.request, coverage: ['estoque-ci'] } as Input['request'],
  })
  assert.equal(report.status, 'pending')
  assert.deepEqual(report.coverage.missing, ['estoque-ci'])
})

test('measures a diagnostic without qualifying it', async (t) => {
  const input = declaredReal()
  input.request.purpose = 'diagnostic'
  const report = await run(t, input)
  assert.equal(report.status, 'diagnostic')
  assert.ok(report.laboratories.every(({ qualification }) => qualification.length === 0))
  assert.ok(first(first(report.laboratories).performance.comparisons).gain)
})

test('rejects a candidate that compares another expected value, however fast it is', async (t) => {
  const input = declaredReal()
  edit(input, 'saida/pedidos-local/pedidos-local-p03-b-captura.json', (text) =>
    text
      .replaceAll(String.raw`\"expected\":10,`, String.raw`\"expected\":11,`)
      .replaceAll(String.raw`\"actual\":10,`, String.raw`\"actual\":11,`),
  )
  const report = await run(t, input)
  const { equivalence, gain } = criteria(report)
  assert.ok(equivalence)
  assert.equal(equivalence[0], 'not-met')
  assert.ok(equivalence.includes('expected-differs: pair 3'))
  assert.deepEqual(gain, ['pending', 'quality-first'])
  assert.equal(report.status, 'rejected')
})

test('does not count a preparation failure as a detected defect', async (t) => {
  const input = declaredReal()
  const path = 'saida/pedidos-local/pedidos-local-estoque-nao-volta-captura.json'
  edit(input, path, (text) =>
    text.replace(
      String.raw`{\"phase\":\"preparation\",\"status\":\"passed\"}`,
      String.raw`{\"phase\":\"preparation\",\"status\":\"failed\"}`,
    ),
  )
  const report = await run(t, input)
  const defect = first(first(first(report.laboratories).qualification).defects)
  assert.deepEqual([defect.state, defect.reason], ['pending', 'preparation-failed'])
  assert.equal(report.status, 'pending')
})

test('does not qualify a candidate and its trials in a scope other than the reference one', async (t) => {
  for (const [from, to] of [
    ['"organization":"exemplo"', '"organization":"outra"'],
    ['"project":"pedidos-api"', '"project":"outro-api"'],
  ] as const) {
    const input = declaredReal()
    const moved = Object.keys(input.files).filter(
      (path) =>
        path.startsWith('saida/pedidos-local/') &&
        /-(?:plano|captura)\.json$/u.test(path) &&
        !/-a-(?:plano|captura)\.json$/u.test(path),
    )
    for (const path of moved) edit(input, path, (text) => text.replace(from, to))
    const report = await run(t, input)
    const { evidence, controls, defects } = criteria(report)
    assert.equal(report.status, 'pending')
    assert.equal(evidence?.[0], 'pending')
    assert.ok(evidence?.includes('capture-scope-differs: pedidos-local-p01-b'))
    assert.deepEqual(controls, ['pending', 'scope-differs: pedidos-local-outra-correta'])
    assert.deepEqual(defects, ['pending', 'scope-differs: pedidos-local-estoque-nao-volta'])
  }
})

test('does not count a defect that passed on an unplanned retry as detected', async (t) => {
  const input = declaredReal()
  const folder = 'saida/pedidos-local/pedidos-local-'
  const passing = JSON.parse(
    JSON.stringify(input.files[folder + 'outra-correta-captura.json']),
  ) as {
    attempts: { packets: string[] }[]
  }
  const { packets, ...attempt } = first(passing.attempts)
  const retried = {
    ...attempt,
    retry: 1,
    packets: packets.map((packet) => packet.replace('"retry":0', '"retry":1')),
  }
  edit(input, folder + 'estoque-nao-volta-captura.json', (text) =>
    text.replace('"attempts":[', '"attempts":[' + JSON.stringify(retried) + ','),
  )
  const report = await run(t, input)
  const defect = first(first(first(report.laboratories).qualification).defects)
  assert.deepEqual([defect.state, defect.reason], ['pending', 'retry-unplanned'])
  assert.equal(report.status, 'pending')
})

test('does not qualify one delivery used as both control and defect, with distinct runs', async (t) => {
  const input = declaredReal()
  const defect = 'saida/pedidos-local/pedidos-local-estoque-nao-volta-'
  for (const path of [defect + 'plano.json', defect + 'captura.json'])
    edit(input, path, (text) =>
      text.replace('"delivery":"estoque-nao-volta"', '"delivery":"outra-correta"'),
    )
  const report = await run(t, input)
  assert.notEqual(report.status, 'evidence-sufficient')
  const { controls, defects } = criteria(report)
  assert.deepEqual(controls, ['pending', 'delivery-role-conflict: pedidos-local-outra-correta'])
  assert.deepEqual(defects, ['pending', 'delivery-role-conflict: pedidos-local-estoque-nao-volta'])
})

test('rejects a candidate that drops the readback phase while its readings stay green', async (t) => {
  const input = declaredReal()
  edit(input, 'saida/pedidos-local/pedidos-local-p03-b-captura.json', (text) =>
    text.replace(String.raw`{\"phase\":\"readback\",\"status\":\"passed\"},`, ''),
  )
  const report = await run(t, input)
  const { equivalence, gain } = criteria(report)
  assert.deepEqual(equivalence, ['not-met', 'phases-differ: pair 3'])
  assert.deepEqual(gain, ['pending', 'quality-first'])
  assert.equal(report.status, 'rejected')
})

interface CapturedReport {
  attempts: { caseId: string; packets: string[] }[]
}

/** Read first, in every attempt, the ID of an item that each execution creates and binds. */
function withItemId(text: string, run: string) {
  const captured = JSON.parse(text) as CapturedReport
  for (const attempt of captured.attempts)
    attempt.packets = attempt.packets.map((body) => {
      const packet = JSON.parse(body) as { readings: unknown[] }
      const id = 'item-' + run + '-' + attempt.caseId
      packet.readings.unshift({
        criterion: 'pedido.itens.identidade',
        subject: { stage: 'persistence', target: 'pedido', field: 'itens.0.id' },
        expected: id,
        actual: id,
        outcome: 'match',
        entity: { alias: 'item', field: 'id', actual: id, expected: id },
      })
      return JSON.stringify(packet)
    })
  return JSON.stringify(captured)
}

test('qualifies new item IDs under a nested path when every capture binds them', async (t) => {
  const input = declaredReal()
  const captures = Object.keys(input.files).filter((path) => path.endsWith('-captura.json'))
  for (const path of captures) edit(input, path, (text) => withItemId(text, path))
  const report = await run(t, input)
  assert.deepEqual(
    report.laboratories.flatMap(({ qualification }) =>
      qualification.flatMap((view) => view.criteria.flatMap(({ reasons }) => reasons)),
    ),
    [],
  )
  assert.equal(report.status, 'evidence-sufficient')
})

test('refuses one execution cited by two laboratories', async (t) => {
  const input = declaredReal()
  const copy = 'saida/reservas-local/reservas-local-p01-a.json'
  input.files[copy] = input.files['saida/pedidos-local/pedidos-local-p01-a.json']
  await assert.rejects(run(t, input), /Two laboratories cite the same Playwright report/u)
})

test('returns the same private report twice and writes nothing', async (t) => {
  const input = declaredReal()
  const root = save(t, input)
  const before = readdirSync(root, { recursive: true }).toSorted()
  const report = await benchmarkCommand(root, 'pedido.json')
  assert.deepEqual(await benchmarkCommand(root, 'pedido.json'), report)
  assert.deepEqual(readdirSync(root, { recursive: true }).toSorted(), before)
  const text = JSON.stringify(report)
  assert.ok(!text.includes(root))
  assert.doesNotMatch(text, /pedido-pedidos-local|0000-4000|devolve o estoque|exemplo/u)
  assert.ok(CASES.every((id) => text.includes(id)))
})

test('renders the report as one offline page', async (t) => {
  const page = renderBenchmark(await run(t, declaredReal()))
  assert.match(page, /^<!doctype html>/iu)
  assert.match(page, /Content-Security-Policy/u)
  assert.doesNotMatch(page, /<script|https?:|src=/iu)
  for (const { product, version } of LABORATORIES) {
    assert.ok(page.includes(product))
    assert.ok(page.includes(version))
  }
})

test('documents requests that the command accepts', async (t) => {
  const guide = readFileSync(new URL('../../docs/automacao-benchmark.md', import.meta.url), 'utf8')
  const documented = first([...guide.matchAll(/```json\r?\n([\s\S]*?)```/gu)])[1]
  const { files } = syntheticBenchmark()
  const [reference, candidate] = ['a', 'b'].map(
    (side) => files['saida/pedidos-local/pedidos-local-p01-' + side + '.json'],
  )
  const root = save(t, {
    request: JSON.parse(documented ?? '') as Input['request'],
    files: { 'saida/p01-a.json': reference, 'saida/p01-b.json': candidate },
  })
  const report = await benchmarkCommand(root, 'pedido.json')
  assert.equal(report.status, 'diagnostic')
  assert.deepEqual(first(report.laboratories).runs[1]?.issues.includes('workers-differ'), true)
})
