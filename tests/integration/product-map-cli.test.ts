import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'

import { main } from '../../src/cli.js'
import type { ProductInput, ProductReport } from '../../src/contracts/product-map.js'
import { read } from '../../src/core/persistence/json.js'

const demo = fileURLToPath(new URL('../../examples/product-map/', import.meta.url))
const tool = fileURLToPath(new URL('../../src/cli.mjs', import.meta.url))
interface Output {
  directory: string
  changes: string[]
  unavailable: string[]
  signals: number
  withheld: number
}
function rootOf(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'map-qa-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}
function json(root: string, file: string, data: unknown) {
  writeFileSync(join(root, file), JSON.stringify(data))
}
function catalog() {
  return read<ProductInput>(join(demo, 'catalog.json'))
}
function execute(root: string, data: unknown, action = 'render', ...grants: string[]) {
  json(root, 'catalog.json', data)
  return main<Output>(root, ['product-map', action, 'catalog.json', ...grants])
}

test('the installed launcher emits two portable PDFs and reproducible offline maps without touching the project', async (t) => {
  const root = rootOf(t)
  const data = catalog()
  const first = await execute(root, data)
  const result = spawnSync(
    process.execPath,
    [tool, '--root', root, 'product-map', 'pdf', 'catalog.json'],
    { encoding: 'utf8' },
  )
  assert.equal(result.status, 0, result.stderr)
  const out = JSON.parse(result.stdout) as Output
  assert.notEqual(first.directory, out.directory)
  assert.equal(readFileSync(join(root, 'catalog.json'), 'utf8'), JSON.stringify(data))
  for (const name of ['frontend', 'backend']) {
    const html = readFileSync(join(out.directory, name + '.html'), 'utf8')
    assert.equal(html, readFileSync(join(first.directory, name + '.html'), 'utf8'))
    assert.match(html, /Pedidos/)
    assert.doesNotMatch(html, /<script\b/i)
    assert.equal(
      readFileSync(join(out.directory, name + '.pdf'))
        .subarray(0, 5)
        .toString(),
      '%PDF-',
    )
  }
  const report = read<ProductReport>(join(out.directory, 'report.json'))
  assert.equal(report.frontend.pending, 1)
  assert.equal(report.frontend.eligible, 4)
  assert.equal(report.frontend.covered, 2)
  assert.equal(report.frontend.failures, 1)
  assert.equal(report.backend.percent, 75)
  assert.equal(report.backend.failures, 1)
})

test('a read-only multi-project inventory cannot grant credit, and a new exception invalidates only its dependents', async (t) => {
  const root = rootOf(t)
  const specs = read<{
    sources: { id: string; module: string; kind: string; path: string; root?: string }[]
  }>(join(demo, 'sources.json'))
  for (const source of specs.sources) source.root = 'project'
  json(root, 'files.json', specs)
  const grants = 'project=' + demo
  const first = await main<Output>(root, ['product-map', 'scan', 'files.json', grants])
  assert.ok(first.signals >= 3)
  const draft = read<ProductInput & { inventory: unknown }>(join(first.directory, 'draft.json'))
  assert.ok(draft.criteria.some((c) => c.layer === 'frontend'))
  assert.ok(draft.criteria.some((c) => c.operation === 'PATCH /pedidos/{id}'))
  assert.ok(draft.criteria.every((c) => c.authority === 'candidate'))
  const input = { ...catalog(), inventory: draft.inventory }
  const example = input.criteria[1]!
  input.criteria.push({ ...example, id: 'x', module: 'Outros' })
  const unchanged = await execute(root, input, 'render', grants)
  assert.deepEqual(unchanged.changes, [])
  const before = read<ProductReport>(join(unchanged.directory, 'report.json'))
  assert.equal(before.frontend.covered, 2)
  writeFileSync(join(root, 'exception.md'), '# Exception for last year')
  specs.sources.push({ id: 'new-rule', kind: 'document', path: 'exception.md', module: 'Pedidos' })
  json(root, 'files.json', specs)
  const after = await execute(root, input, 'render', grants)
  assert.deepEqual(after.changes, ['new-rule'])
  const current = read<ProductReport>(join(after.directory, 'report.json'))
  assert.equal(current.frontend.pending, 5)
  assert.equal(current.frontend.eligible, 1)
  assert.equal(current.frontend.covered, 0)
  assert.equal(current.backend.percent, null)
  assert.equal(read<ProductReport>(join(unchanged.directory, 'report.json')).frontend.covered, 2)
  await assert.rejects(execute(root, input), /grant/)
})

test('missing, changed or removed shared sources keep old expectations out of the denominator', async (t) => {
  const root = rootOf(t)
  const model = catalog()
  const spec = {
    schema: 1,
    delivery: model.delivery,
    sources: [{ id: 'shared', path: 'source.md', kind: 'document' }],
  }
  json(root, 'files.json', spec)
  writeFileSync(join(root, 'source.md'), '# First policy')
  const result = await main<Output>(root, ['product-map', 'scan', 'files.json'])
  const data = read<{ inventory: unknown }>(join(result.directory, 'draft.json'))
  const input = { ...model, inventory: data.inventory }
  writeFileSync(join(root, 'source.md'), '# Replacement')
  for (const kind of ['changed', 'unavailable', 'removed']) {
    if (kind === 'unavailable') rmSync(join(root, 'source.md'))
    if (kind === 'removed') json(root, 'files.json', { ...spec, sources: [] })
    const out = await execute(root, input)
    const report = read<ProductReport>(join(out.directory, 'report.json'))
    assert.equal(report.frontend.eligible, 0)
    assert.equal(report.backend.eligible, 0)
    assert.deepEqual(out.changes, ['shared'])
  }
  json(root, 'files.json', spec)
  const partial = await main<Output>(root, ['product-map', 'scan', 'files.json'])
  assert.deepEqual(partial.unavailable, ['shared'])
  assert.equal(partial.signals, 0)
})

test('input inconsistencies fail before writing any partial snapshot', async (t) => {
  const root = rootOf(t)
  const model = catalog(),
    criterion = model.criteria[0]!,
    binding = model.bindings[0]!,
    observation = model.observations[0]!
  const variations = [
    { schema: 2 },
    { extra: true },
    { criteria: [criterion, criterion] },
    { criteria: [{ ...criterion, id: ' ' }] },
    { criteria: [{ ...criterion, authority: 'guess' }] },
    { bindings: [binding, binding] },
    { bindings: [{ ...binding, criterion: 'missing' }] },
    { observations: [{ ...observation, binding: 'missing' }] },
    { observations: [observation, { ...observation, outcome: 'failed' }] },
    { observations: [{ ...observation, checked: 'true' }] },
    { observations: [{ ...observation, delivery: { ...model.delivery, product: 'other' } }] },
    { bindings: null },
    { delivery: { ...model.delivery, components: {} } },
    { delivery: { ...model.delivery, profile: 'line\nbreak' } },
    { sessions: [{ path: 'dir', session: 'm1', missionHash: 'a', links: [{ step: 0 }] }] },
    { inventory: { file: '../references.json', baseline: [] } },
  ]
  for (const change of variations) await assert.rejects(execute(root, { ...model, ...change }))
  for (const args of [
    [],
    ['other', 'file.json'],
    ['render', 'x.txt'],
    ['scan', 'a.json', 'missing'],
    ['scan', 'a.json', 'name=relative'],
  ]) {
    await assert.rejects(main(root, ['product-map', ...args]))
  }
  assert.deepEqual(readdirSync(root), ['catalog.json'])
  const once = await execute(root, model)
  const again = await execute(root, {
    ...model,
    observations: [...model.observations, observation],
  })
  assert.deepEqual(
    readFileSync(join(once.directory, 'report.json')),
    readFileSync(join(again.directory, 'report.json')),
  )
})

test('an unavailable knowledge record cannot reappear as a local approval in any output', async (t) => {
  const root = rootOf(t)
  const model = catalog()
  const item = model.criteria[1]!
  const scope = {
    organization: 'example',
    product: 'example',
    version: model.delivery.version,
    asOf: '2026-06-01',
    sources: ['manual'],
    blind: false,
  }
  json(root, 'scope.json', scope)
  const knowledge = {
    scopeFile: 'scope.json',
    references: [{ criterion: item.id, item: 'rule', decision: 'review', digest: 'a'.repeat(64) }],
  }
  await assert.rejects(execute(root, { ...model, knowledge }), /scope mismatch/)
  const delivery = { ...model.delivery, organization: scope.organization, product: scope.product }
  const input = { ...model, delivery, knowledge, observations: [] }
  const result = await execute(root, input)
  assert.equal(result.withheld, 1)
  for (const file of ['report.json', 'frontend.html', 'backend.html']) {
    assert.equal(readFileSync(join(result.directory, file), 'utf8').includes(item.expected), false)
  }
  await assert.rejects(
    execute(root, { ...input, criteria: [], bindings: [] }),
    /knowledge criterion/,
  )
})

test('an invalid session cannot supply achievements or create a session on read', async (t) => {
  const root = rootOf(t)
  mkdirSync(join(root, 'session'))
  const session = {
    session: 'X',
    missionHash: 'a'.repeat(64),
    path: 'session',
    links: [
      {
        binding: catalog().bindings[0]!.id,
        rule: 'C1',
        link: 'L1',
        run: 'E1',
        step: 1,
        planHash: 'a'.repeat(64),
        resultHash: 'f'.repeat(64),
      },
    ],
  }
  await assert.rejects(execute(root, { ...catalog(), sessions: [session] }))
  assert.deepEqual(readdirSync(join(root, 'session')), [])
})

test('the longest accepted OpenAPI path round-trips, repeated sources share a draft, and placeholders cannot earn credit', async (t) => {
  const root = rootOf(t)
  const path = '/' + 'x'.repeat(499)
  const value = { openapi: '3.0.0', paths: { [path]: { patch: {} } } }
  json(root, 'contract.json', value)
  const sources = ['guide', 'implementation'].map((id) => ({
    id,
    module: 'Same',
    kind: 'openapi',
    path: 'contract.json',
  }))
  json(root, 'files.json', { schema: 1, delivery: catalog().delivery, sources })
  const result = await main<Output>(root, ['product-map', 'scan', 'files.json'])
  const draft = read<ProductInput>(join(result.directory, 'draft.json'))
  assert.equal(draft.criteria.length, 1)
  assert.equal(draft.criteria[0]?.operation, 'PATCH ' + path)
  const other = await execute(root, draft)
  assert.deepEqual(other.changes, [])
  const row = draft.criteria[0]!
  row.authority = 'approved'
  row.reviewer = 'Owner'
  await assert.rejects(execute(root, draft), /Replace the draft/)
})

test('the same external run ID in two releases retains the older record without poisoning the current result', async (t) => {
  const root = rootOf(t)
  const data = catalog()
  const obs = data.observations[1]!
  data.observations.push({
    ...obs,
    delivery: { ...obs.delivery, version: 'prior' },
    outcome: 'failed',
  })
  const out = await execute(root, data)
  const report = read<ProductReport>(join(out.directory, 'report.json'))
  assert.equal(report.frontend.unstable, 0)
  assert.equal(report.frontend.verified, 2)
  const cases = report.frontend.modules.flatMap((m) =>
    m.areas.flatMap((a) => a.rows.flatMap((r) => r.tests)),
  )
  assert.deepEqual(
    cases
      .find((c) => c.id === obs.binding)
      ?.attempts.map((a) => a.execution)
      .sort(),
    ['historical', 'passed'],
  )
})
