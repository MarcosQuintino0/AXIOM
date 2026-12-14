import assert from 'node:assert/strict'
import test from 'node:test'

import { assembleGraph } from '../../src/context/intelligence-graph.js'
import type { RunRecord } from '../../src/contracts/planning.js'
import type { GapReporter } from '../../src/modules/coverage-review/gaps.js'
import { runGaps } from '../../src/modules/coverage-review/run-gaps.js'
import { type EvidenceReader, snapshot } from '../../src/modules/coverage-review/snapshot.js'

test('a schema change and a provider produce distinct graph edges with matching metadata', () => {
  const graph = assembleGraph({
    indexed: [],
    repositories: [],
    changes: [
      {
        source: 'db.ts',
        path: 'repo',
        repository: 'demo',
        base: 'base',
        head: 'head',
        status: 'M',
        layer: 'backend',
        lines: [],
        terms: [],
        features: [],
        signals: [
          { type: 'endpoint', role: 'provider', value: '/cart', line: 2, side: 'head' },
          { type: 'table', role: 'schema', value: 'cart', line: 3, side: 'head' },
          { type: 'table', role: 'read', value: 'other', line: 4, side: 'head' },
        ],
      },
    ],
    rules: [],
    history: [],
    metadata: [{ source: 'db.ts', table: 'cart', columns: [], hash: 'hash' }],
    version: null,
    gaps: [],
  })
  const kinds = graph.edges.map((edge) => edge.kind)
  for (const kind of ['changed-interface', 'changed-schema', 'grants-schema', 'schema-name-match'])
    assert.equal(kinds.filter((item) => item === kind).length, 1, kind)
  assert.ok(!graph.nodes.some((row) => row.label === 'other'))
})

test('a blocked run distinguishes pending assertions from unmapped checks', () => {
  const run: RunRecord = { id: 'R1', status: 'interrupted', steps: 1, checked: true }
  const getEvidence: EvidenceReader = () => ({
    run,
    signature: 'plan',
    plan: { steps: [{ action: 'assert' }] },
    result: { status: 'interrupted' },
    reached: new Map(),
    checked: new Map(),
    unchecked: [1],
  })
  const view = snapshot(
    { schema: 1, rules: [], links: [], decisions: [], reviews: [], hypotheses: [] },
    getEvidence,
  )
  const rows: Parameters<GapReporter>[0][] = []
  for (const automatic of [true, false])
    runGaps({
      view,
      cases: [],
      getEvidence,
      runs: [run],
      automatic,
      flag: (item) => rows.push(item),
    })
  assert.deepEqual(
    rows.filter((item) => item.kind === 'unmapped-experiment').map((item) => item.rank),
    [3, 15],
  )
  assert.deepEqual(
    rows.filter((item) => item.kind === 'blocked-experiment').map((item) => item.subject),
    ['R1', 'R1'],
  )
  assert.deepEqual(
    rows.filter((item) => item.kind === 'unreached-assertions').map((item) => item.assertions),
    [[1], [1]],
  )
})
