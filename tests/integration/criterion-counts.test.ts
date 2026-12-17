import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'

import { main } from '../../src/cli.js'
import type {
  Binding,
  MapCounts,
  MapRow,
  Observation,
  ProductInput,
  ProductReport,
} from '../../src/contracts/product-map.js'
import { read } from '../../src/core/persistence/json.js'

// Related proofs kept elsewhere: an identical repeated observation is idempotent
// (product-map-cli.test.ts, "input inconsistencies fail..."), disagreeing runs are unstable
// for the criterion query (product-map-evidence-criterion-isolation.test.ts) and the engine
// reports a null percentage without eligible criteria (unit/product-map-engine.test.ts).

const demo = fileURLToPath(new URL('../../examples/product-map/', import.meta.url))

type Layer = ProductReport['frontend']

interface Rendered {
  directory: string
  report: ProductReport
}

function catalog(): ProductInput {
  return read<ProductInput>(join(demo, 'catalog.json'))
}

async function render(t: TestContext, input: ProductInput): Promise<Rendered> {
  const root = mkdtempSync(join(tmpdir(), 'map-counts-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  writeFileSync(join(root, 'catalog.json'), JSON.stringify(input))
  const { directory } = await main<{ directory: string }>(root, [
    'product-map',
    'render',
    'catalog.json',
  ])
  return { directory, report: read<ProductReport>(join(directory, 'report.json')) }
}

function countsOf(layer: Layer): MapCounts {
  const { approved, eligible, covered, percent, pending, verified, failures, unstable } = layer
  return { approved, eligible, covered, percent, pending, verified, failures, unstable }
}

function rowOf(layer: Layer, id: string): MapRow {
  const rows = layer.modules.flatMap(({ areas }) => areas.flatMap(({ rows: items }) => items))
  const matches = rows.filter((row) => row.id === id)
  assert.equal(matches.length, 1, `criterion ${id} must appear exactly once`)
  const [row] = matches
  assert.ok(row)
  return row
}

function bindingOf(input: ProductInput, id: string): Binding {
  const binding = input.bindings.find((item) => item.id === id)
  assert.ok(binding, `missing binding ${id}`)
  return binding
}

function report(
  input: ProductInput,
  binding: string,
  run: string,
  outcome: Observation['outcome'],
): Observation {
  const template = input.observations[0]
  assert.ok(template)
  return { ...template, binding, run, outcome }
}

test('five distinct passing reports on one reviewed test count its criterion once and leave the backend untouched', async (t) => {
  const baseline = await render(t, catalog())
  const input = catalog()
  for (const index of [2, 3, 4, 5]) {
    input.observations.push(report(input, 'UI-05', `lab-0${index}/UI-05`, 'passed'))
  }
  const { report: result } = await render(t, input)
  assert.deepEqual(countsOf(result.frontend), countsOf(baseline.report.frontend))
  assert.equal(result.frontend.covered, 2)
  assert.equal(result.frontend.eligible, 4)
  assert.equal(result.frontend.verified, 2)
  assert.deepEqual(result.backend, baseline.report.backend)
  const row = rowOf(result.frontend, 'F121')
  assert.equal(row.covered, true)
  assert.deepEqual(
    row.tests.map(({ id }) => id),
    ['UI-05'],
  )
  const [single] = row.tests
  assert.equal(single?.runs.length, 5)
  assert.equal(single?.attempts.length, 5)
  assert.equal(single?.execution, 'passed')
})

test('a second reviewed test and a diverging report still count one criterion once', async (t) => {
  const input = catalog()
  input.bindings.push({ ...bindingOf(input, 'UI-05'), id: 'UI-05-copy' })
  input.observations.push(
    report(input, 'UI-05', 'lab-02/UI-05', 'failed'),
    report(input, 'UI-05-copy', 'lab-01/UI-05-copy', 'passed'),
  )
  const { report: result } = await render(t, input)
  assert.equal(result.frontend.eligible, 4)
  assert.equal(result.frontend.covered, 2)
  assert.equal(result.frontend.percent, 50)
  assert.equal(result.frontend.verified, 2)
  assert.equal(result.frontend.unstable, 1)
  assert.equal(result.frontend.failures, 1)
  const row = rowOf(result.frontend, 'F121')
  assert.deepEqual(
    row.tests.map(({ id }) => id),
    ['UI-05', 'UI-05-copy'],
  )
  assert.equal(row.execution, 'unstable')
  assert.equal(result.backend.covered, 3)
})

test('a test named exactly like a criterion earns no credit without a complete review', async (t) => {
  const input = catalog()
  const reopen = input.criteria.find(({ id }) => id === 'F123')
  const notes = input.criteria.find(({ id }) => id === 'F124')
  assert.ok(reopen && notes)
  const reviewed = bindingOf(input, 'UI-05')
  const shared = { revision: '1', kind: 'automated', testRevision: 'r1' } as const
  const declared: Binding = {
    ...shared,
    id: 'UI-07',
    criterion: 'F123',
    test: reopen.expected,
    status: 'declared',
  }
  const unasserted: Binding = {
    ...shared,
    id: 'UI-08',
    criterion: 'F124',
    test: notes.expected,
    status: 'reviewed',
    reviewer: 'QA · demonstração',
  }
  const elsewhere: Binding = { ...reviewed, id: 'UI-09', criterion: 'F121', test: notes.expected }
  input.bindings.push(declared, unasserted, elsewhere)
  for (const id of ['UI-07', 'UI-08']) {
    input.observations.push(report(input, id, `lab-01/${id}`, 'passed'))
  }
  const { report: result } = await render(t, input)
  assert.equal(result.frontend.covered, 2)
  assert.equal(result.frontend.percent, 50)
  assert.equal(result.frontend.verified, 2)
  for (const id of ['F123', 'F124']) {
    const row = rowOf(result.frontend, id)
    assert.equal(row.covered, false)
    assert.equal(row.execution, 'inconclusive')
    assert.ok(row.tests.every(({ credited }) => !credited))
    assert.ok(row.reasons.includes('Vínculo sem revisão completa da comparação.'))
  }
  assert.equal(rowOf(result.frontend, 'F121').covered, true)
})

test('a layer without eligible criteria shows no basis while an uncovered layer shows 0%', async (t) => {
  const input = catalog()
  for (const criterion of input.criteria) {
    if (criterion.layer === 'frontend') criterion.authority = 'candidate'
  }
  const backend = new Set(
    input.criteria.filter(({ layer }) => layer === 'backend').map(({ id }) => id),
  )
  input.bindings = input.bindings.filter(({ criterion }) => !backend.has(criterion))
  const kept = new Set(input.bindings.map(({ id }) => id))
  input.observations = input.observations.filter(({ binding }) => kept.has(binding))
  const { directory, report: result } = await render(t, input)
  assert.equal(result.frontend.eligible, 0)
  assert.equal(result.frontend.percent, null)
  assert.equal(result.frontend.pending, 5)
  assert.equal(result.backend.eligible, 4)
  assert.equal(result.backend.covered, 0)
  assert.equal(result.backend.percent, 0)
  // Both offline files embed both layers. Only the initially selected panel differs.
  for (const layer of ['frontend', 'backend']) {
    const html = readFileSync(join(directory, layer + '.html'), 'utf8')
    const views = html.split('<div class="view ').slice(1)
    assert.equal(views.length, 2)
    const active = views.filter((view) => view.startsWith(layer + ' initial"'))
    assert.equal(active.length, 1)
    const values = Array.from(
      active.join('').matchAll(/class="pct[^"]*">([^<]+)</g),
      (match) => match[1],
    )
    const expected = layer === 'frontend' ? 'Sem base' : '0%'
    assert.ok(values.length > 0)
    assert.deepEqual(values, Array(values.length).fill(expected))
  }
})
