import assert from 'node:assert/strict'
import test from 'node:test'

import type { EvidenceGap } from '../../src/context/evidence-types.js'
import { declaredRules, type IndexedFile } from '../../src/context/intelligence-evidence.js'
import { assembleGraph, invalidated, retrieve } from '../../src/context/intelligence-graph.js'
import { cachedIndex, type IntelligenceStore } from '../../src/context/intelligence-store.js'

const document: IndexedFile = {
  kind: 'document',
  source: 'manual.md',
  hash: 'v1-document',
  lines: 2,
  signals: [],
  excerpts: [],
  dependencies: [],
  gaps: [],
}
const files = new Map([[document.source, document]])
const rule = {
  subject: 'Fees',
  statement: 'Apply once',
  value: 'once',
  scope: 'Order',
  source: 'manual.md',
  line: 2,
}

test('mission rules retain the verified line and document hash before adding ticket criteria', () => {
  const gaps: EvidenceGap[] = []
  const rows = declaredRules(
    {
      mode: 'ticket',
      ticket: { id: 'T1', acceptanceCriteria: ['', 'Charge once'] },
      rules: [
        rule,
        { ...rule, line: 3 },
        { ...rule, expires: 'bad date' },
        { ...rule, version: 'v2' },
        { ...rule, expires: '2000-01-01' },
      ],
    },
    files,
    'v1',
    gaps,
  )
  assert.equal(rows.length, 2)
  assert.equal(rows[0]?.sourceHash, document.hash)
  assert.equal(rows[0]?.line, 2)
  assert.equal(rows[1]?.field, 'ticket.acceptanceCriteria.1')
  assert.equal(rows[1]?.scope, 'T1')
  assert.deepEqual(
    gaps.map((gap) => gap.code),
    ['rule-invalid', 'rule-invalid', 'rule-version-mismatch', 'rule-expired'],
  )
})

test('a ticket limit is applied before skipping empty criteria and exploration ignores ticket criteria', () => {
  const criteria = ['', ...Array.from({ length: 20 }, (_, i) => String(i))]
  const ticket = { id: 'T1', acceptanceCriteria: criteria }
  const gaps: EvidenceGap[] = []
  const rows = declaredRules({ mode: 'ticket', ticket }, files, null, gaps)
  assert.equal(rows.length, 19)
  assert.equal(rows.at(-1)?.statement, '18')
  assert.deepEqual(gaps, [{ code: 'rule-limit' }])
  assert.deepEqual(declaredRules({ mode: 'explore', ticket }, files, null, gaps), [])
  assert.equal(gaps.length, 1)
})

test('conflicting values stay linked to their original claims and other scopes remain separate', () => {
  const gaps: EvidenceGap[] = []
  const rules = declaredRules(
    {
      rules: [
        rule,
        { ...rule, subject: ' FEES ', value: ' ONCE ' },
        { ...rule, subject: 'fees', scope: 'order', value: 'twice' },
        { ...rule, scope: 'Returns', value: 'never' },
      ],
    },
    files,
    'v1',
    gaps,
  )
  const graph = assembleGraph({
    indexed: [document],
    repositories: [],
    changes: [],
    rules,
    history: [],
    metadata: [],
    version: 'v1',
    gaps,
  })
  assert.deepEqual(gaps, [])
  assert.equal(graph.contradictions.length, 1)
  const conflict = graph.contradictions[0]
  assert.ok(conflict)
  assert.equal(conflict.scope, 'order')
  assert.equal(conflict.alternatives.length, 3)
  const alternatives = graph.edges.filter(
    (edge) => edge.from === conflict.id && edge.kind === 'disagrees-on',
  )
  assert.deepEqual(
    new Set(alternatives.map((edge) => edge.to)),
    new Set(conflict.alternatives.map((claim) => claim.id)),
  )
  const view = retrieve(graph, 'fees', 1)
  assert.equal(view.nodes[0]?.kind, 'contradiction')
  assert.equal(view.nodes[0]?.id, conflict.id)
})

test('lost, expired and superseded evidence have distinct invalidation reasons', () => {
  const gaps: EvidenceGap[] = []
  const previous = {
    revision: 'r1',
    graph: {
      edges: [],
      nodes: [
        { id: 'A', kind: 'rule', provenance: { kind: 'mission-rule', expires: '2000-01-01' } },
        { id: 'B', kind: 'rule', provenance: { kind: 'confirmed-rule' } },
        { id: 'C', kind: 'file', provenance: { kind: 'workspace-file' } },
        { id: 'D', kind: 'file', provenance: { kind: 'workspace-file' } },
      ],
    },
  }
  const graph = assembleGraph({
    indexed: [],
    repositories: [],
    changes: [],
    rules: [],
    history: [],
    metadata: [],
    version: 'v2',
    gaps,
  })
  graph.nodes.push({
    id: 'D',
    label: 'fees.ts',
    kind: 'file',
    version: 'v2',
    provenance: { kind: 'workspace-file', hash: 'changed' },
  })
  assert.deepEqual(invalidated(previous, graph, 'r1', gaps), [])
  assert.deepEqual(
    invalidated(previous, graph, 'r2', gaps).map((item) => item.reason),
    ['expired', 'confirmation-unavailable', 'no-longer-observed', 'superseded'],
  )
})

test('a corrupt cached entry triggers one rebuild while a valid empty array is reused', async () => {
  const stats = { indexed: 0, reused: 0 }
  const gaps: EvidenceGap[] = []
  const cache = new Map<string, unknown>([['fees', 5]])
  const store: IntelligenceStore = {
    cacheGet(key) {
      return cache.get(key)
    },
    cachePut(key, value) {
      cache.set(key, value)
    },
    commit() {
      throw Error('Unexpected commit')
    },
    close() {},
  }
  let calls = 0
  const fetch = () =>
    cachedIndex({ store, stats, gaps }, 'fees', {
      build: () => {
        calls++
        return [] as unknown[]
      },
      decode: (value) => (Array.isArray(value) ? value : null),
    })
  assert.deepEqual(await fetch(), [])
  assert.deepEqual(await fetch(), [])
  assert.equal(calls, 1)
  assert.deepEqual(stats, { indexed: 1, reused: 1 })
  assert.deepEqual(gaps, [{ code: 'index-entry-unavailable' }])
})

test('a failed cache read records a gap and rebuilds the requested key exactly once', async () => {
  const stats = { indexed: 0, reused: 0 }
  const gaps: EvidenceGap[] = []
  const stored: unknown[] = []
  const store: IntelligenceStore = {
    cacheGet() {
      throw new Error('Cannot read cache')
    },
    cachePut(key, value) {
      stored.push({ key, value })
    },
    commit() {
      throw new Error('Unexpected commit')
    },
    close() {},
  }
  const result = await cachedIndex({ store, stats, gaps }, 'fees', {
    build: () => ['reconstructed'],
    decode: () => null,
  })
  assert.deepEqual(result, ['reconstructed'])
  assert.deepEqual(stored, [{ key: 'fees', value: ['reconstructed'] }])
  assert.deepEqual(stats, { indexed: 1, reused: 0 })
  assert.deepEqual(gaps, [{ code: 'index-entry-unavailable' }])
})
