import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { impact } from '../../src/context/impact.js'
import { impacts, type KnowledgeGraph } from '../../src/context/intelligence-graph.js'
import {
  ingestKnowledge,
  type KnowledgeConflict,
  type KnowledgeReview,
  type KnowledgeScope,
} from '../../src/context/knowledge/index.js'
import { intelligence } from '../../src/modules/intelligence.js'
import { present, runFixture } from '../support/fixtures.js'

async function workspace(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'qa-context-maintenance-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }))
  return root
}

test('workspace impact deduplicates route edges, caps evidence and separates inferred table use', async (t) => {
  const root = await workspace(t)
  await writeFile(join(root, 'fees.ts'), Array<string>(7).fill("app.get('/fees', fees)").join('\n'))
  await writeFile(join(root, 'fees.test.ts'), "fetch(\n '/fees')\nimport './fees.js'")
  await writeFile(
    join(root, 'invoices.sql'),
    'CREATE TABLE invoices (id int);\nUPDATE invoices SET id = 4;\nSELECT id FROM invoices;',
  )
  const report = await impact({
    root,
    mission: { mode: 'explore', sources: ['fees.ts', 'fees.test.ts', 'fees.ts', 'invoices.sql'] },
  })
  const byKind = (name: string) => present(report.edges.find((edge) => edge.kind === name))
  assert.deepEqual(
    byKind('declares-endpoint').evidence.map((item) => item.line),
    [1, 2, 3, 4, 5],
  )
  assert.equal(byKind('endpoint-tested-by').evidence[0]?.endLine, 2)
  assert.equal(byKind('tested-by').confidence, 'inferred')
  assert.equal(byKind('declares-table').confidence, 'observed')
  for (const name of ['writes-table', 'table-written-by', 'table-read-by'])
    assert.equal(byKind(name).confidence, 'inferred')
  assert.equal(report.coverage.tests.length, 1)
  assert.equal(report.coverage.status, 'unknown')
  assert.deepEqual(report.changes, [])
  assert.deepEqual(report.risks, [])
})

test('blind graph indexing keeps declaration order, version identity and diagnostic limitations', async (t) => {
  const root = await workspace(t)
  await writeFile(
    join(root, 'package.json'),
    JSON.stringify({ dependencies: { fees: '^1.0.0' }, devDependencies: { rates: 'local:rates' } }),
  )
  await writeFile(join(root, 'notes.md'), 'Invoice rounding rules')
  const ctx = runFixture({
    root,
    mission: {
      blind: true,
      version: 'v2',
      documents: ['notes.md'],
      sources: ['package.json', 'notes.md', 'gone.ts'],
    },
  })
  const first = await intelligence(ctx, 'graph', { limit: 100 })
  const repeat = await intelligence(ctx, 'graph', { limit: 100 })
  assert.equal(repeat.revision, first.revision)
  assert.deepEqual(first.index, { indexed: 2, reused: 0, persisted: false })
  assert.deepEqual(
    first.nodes
      .filter((n) => n.kind === 'dependency-requirement')
      .map((n) => [n.label, n.constraint])
      .sort(),
    [
      ['fees', '^1.0.0'],
      ['rates', undefined],
    ],
  )
  assert.equal(first.nodes.filter((n) => n.kind === 'document').length, 1)
  assert.ok(first.gaps.some((g) => g.code === 'source-unavailable' && g.source === 'gone.ts'))
  const diagnosis = await intelligence(ctx, 'diagnose', { files: ['outside.ts'] })
  assert.deepEqual(diagnosis.candidates, [])
  assert.ok(diagnosis.gaps.some((g) => g.code === 'diagnosis-observed-failure-unavailable'))
  assert.equal(ctx.state.intelligence?.graph?.stale, false)
  assert.equal(ctx.state.intelligence?.diagnose?.candidates, 0)
  await writeFile(join(root, 'notes.md'), 'Invoice rules changed')
  await intelligence(ctx, 'graph')
  assert.equal(ctx.state.intelligence?.diagnose?.stale, true)
})

test('a reviewed contradiction preserves both source claims and their digests', async (t) => {
  const root = await workspace(t)
  const scope: KnowledgeScope = {
    organization: 'store',
    product: 'cart',
    version: 'v1',
    asOf: '2026-12-01',
    sources: ['manual', 'contract', 'decision'],
    blind: false,
  }
  const items = ['manual', 'contract'].map((source, index) => ({
    id: source,
    kind: 'document' as const,
    source,
    version: scope.version,
    text: 'Fee ' + index,
    origin: source + '.md',
    line: 1,
    claim: { key: 'fee', value: String(index) },
  }))
  const prior = ingestKnowledge(root, scope, { items })
  const conflict: KnowledgeConflict = present(prior.conflicts[0])
  assert.equal(conflict.key, 'fee')
  assert.deepEqual(conflict.ids.toSorted(), ['contract', 'manual'])
  const review: KnowledgeReview = {
    organization: scope.organization,
    product: scope.product,
    author: 'qa',
    reviewer: 'product',
    reviewedOn: scope.asOf,
    revision: prior.revision,
    verdict: 'confirmed',
    reason: 'Both materials refer to the same checkout.',
    references: prior.items.map(({ id, digest }) => ({ id, digest })),
  }
  const saved = ingestKnowledge(root, scope, {
    items: [
      {
        kind: 'decision',
        source: 'decision',
        id: 'review',
        line: 1,
        origin: 'review.md',
        version: scope.version,
        text: 'Two different fees',
        validFrom: scope.asOf,
        validTo: '2026-12-31',
        derivedFrom: conflict.ids,
        review,
      },
    ],
  })
  assert.deepEqual(saved.conflicts, prior.conflicts)
  assert.deepEqual(saved.items.find((row) => row.id === 'review')?.review, review)
})

test('downstream paths keep the shortest route, four edges and at most 39 other nodes', () => {
  const nodes = Array.from({ length: 45 }, (_, index) => ({
    id: String(index),
    kind: 'file' as const,
    label: 'invoice-' + index,
    version: null,
    provenance: { kind: 'workspace-file' },
  }))
  const imports = (from: number, to: number) => ({
    id: from + '-' + to,
    kind: 'imports',
    from: String(from),
    to: String(to),
    confidence: 'inferred' as const,
    provenance: [],
  })
  const graph: KnowledgeGraph = {
    nodes,
    contradictions: [],
    repositories: [],
    edges: [
      imports(1, 0),
      imports(2, 1),
      imports(3, 2),
      imports(4, 3),
      imports(5, 4),
      imports(0, 3),
    ],
  }
  const routes = impacts(graph, '0')
  assert.deepEqual(
    routes.map((row) => [row.source, row.edges.length]),
    [
      ['invoice-1', 1],
      ['invoice-2', 2],
      ['invoice-3', 3],
      ['invoice-4', 4],
    ],
  )
  graph.edges.push(imports(3, 0))
  assert.deepEqual(
    impacts(graph, '0')
      .find((row) => row.source === 'invoice-3')
      ?.edges.map((row) => row.id),
    ['3-0'],
  )
  graph.edges = nodes.slice(1).map((_, i) => imports(i + 1, 0))
  const capped = impacts(graph, '0')
  assert.equal(capped.length, 39)
  assert.equal(capped.at(-1)?.source, 'invoice-39')
})
