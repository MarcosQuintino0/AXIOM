import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { type Dependency, inspectArchitecture } from '../../scripts/architecture.js'
import { readBase } from '../../scripts/engineering/base.js'
import { couplingDelta, summarizeSources } from '../../scripts/engineering/map.js'
import { parsePolicy, policyPath, reviewDecisions } from '../../scripts/engineering/policy.js'
import {
  advisories,
  mappedCoverage,
  priorityFor,
  readCoverage,
  readReviews,
} from '../../scripts/engineering/priority.js'
import { present } from '../support/fixtures.js'

const decision = 'docs/engenharia/mapa-dependencias.md'
const core = { name: 'core', allows: ['core'], decision, reason: 'Local session' }
const adapter = { name: 'adapter', allows: ['core'], decision, reason: 'Route requests' }

test('new layers, removed layers and boundary changes require a changed decision scoped to the layer', () => {
  const old = 'Rules for core.\nTests for adapter.'
  const base = new Map([
    [policyPath, JSON.stringify([core])],
    [decision, old],
  ])
  const before = new Map([[decision, old + '\nAn unrelated edit.']])
  const rules = [core, adapter]
  const rejected = reviewDecisions(rules, before, base)
  assert.deepEqual(rejected.changes, ['adapter'])
  assert.equal(rejected.issues[0]?.code, 'decision')
  const document = new Map([[decision, old + '\nThe adapter uses core to persist results.']])
  assert.deepEqual(reviewDecisions(rules, document, base).issues, [])
  const next = new Map([
    [policyPath, JSON.stringify(rules)],
    [decision, old],
  ])
  assert.deepEqual(reviewDecisions([core], before, next).changes, ['adapter'])
  const different = [core, { ...adapter, allows: ['core', 'adapter'] }]
  assert.equal(reviewDecisions(different, before, next).issues.length, 1)
  assert.equal(reviewDecisions(different, document, next).issues.length, 0)
  assert.equal(reviewDecisions([core], new Map([[decision, 'score']]), null).issues.length, 1)
  assert.equal(reviewDecisions([core], new Map(), null).issues.length, 1)
})

test('each policy origin and destination is unique, declared, and backed by local documentation', () => {
  assert.deepEqual(parsePolicy(JSON.stringify([core])), [core])
  for (const sample of [
    [core, core],
    [adapter],
    [{ ...core, allows: ['core', 'core'] }],
    [{ ...core, decision: 'elsewhere.md' }],
    [{ ...core, reason: ' ' }],
  ]) {
    assert.throws(() => parsePolicy(JSON.stringify(sample)))
  }
  assert.throws(() => readBase('.', 'wrong', ['src']), /base revision/)
})

function folder(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-architecture-evidence-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const name of [
    'src/cli',
    'src/core/products',
    'src/tools',
    'src/modules',
    'coverage',
    'quality',
    'tests',
  ])
    mkdirSync(join(root, name), { recursive: true })
  return root
}

test('the graph distinguishes shared type-only contracts, CLI ranking and product code in core', (t) => {
  const root = folder(t)
  const src = join(root, 'src')
  writeFileSync(join(src, 'tools/model.ts'), 'export interface Request { name:string }')
  writeFileSync(join(src, 'tools/internal-name.ts'), 'export interface Local { name:string }')
  writeFileSync(join(src, 'modules/load.ts'), "import type {Request} from '../tools/model.js'")
  writeFileSync(
    join(src, 'cli/show.ts'),
    'export function show(items:number[]){return items.sort((left,right)=>left-right)}',
  )
  writeFileSync(
    join(src, 'cli/help.ts'),
    "export function help(){return 'items.reduce((a,b)=>a+b)'}",
  )
  writeFileSync(join(src, 'core/products/item.ts'), 'export const id=1')
  const graph = inspectArchitecture(src)
  const nodes = summarizeSources(graph.sources, new Map(), {})
  assert.deepEqual(
    graph.issues.map((row) => row.code),
    ['product-core'],
  )
  assert.deepEqual(
    advisories(nodes, graph.facts).map((row) => [row.file, row.code]),
    [
      ['cli/show.ts', 'cli-logic'],
      ['tools/model.ts', 'contract-location'],
    ],
  )
})

test('coupling compares distinct runtime imports, replacements and new consumers independently', () => {
  const edge = (target: string, kind: Dependency['kind'] = 'runtime') => ({ target, kind, line: 1 })
  const node = (links: Dependency[], consumers: string[]) => ({
    path: 'a',
    imports: links,
    consumers,
    runtime: links.length,
    changes: 0,
    debt: {},
  })
  const prior = node([edge('B'), edge('C')], ['U'])
  const current = node([edge('B'), edge('D'), edge('D'), edge('X', 'type')], ['U', 'V'])
  assert.deepEqual(couplingDelta(current, prior), {
    imports: 0,
    consumers: 1,
    added: ['D'],
    removed: ['C'],
  })
  assert.deepEqual(couplingDelta(current, undefined), {
    imports: 2,
    consumers: 2,
    added: ['B', 'D'],
    removed: [],
  })
})

const coverage = {
  statementMap: { 0: { start: { line: 1 } }, 1: { start: { line: 1 } }, 2: { start: { line: 2 } } },
  s: { 0: 0, 1: 1, 2: 0 },
  branchMap: {},
  b: {},
}

test('line counts come from mapped statements and stale or broken coverage is not a zero score', (t) => {
  const root = folder(t)
  const file = join(root, 'src/tools/model.ts')
  const report = join(root, 'coverage/coverage-final.json')
  writeFileSync(file, 'export const x = 1')
  assert.equal(readCoverage(root, ['tools/model.ts']).records.size, 0)
  writeFileSync(report, JSON.stringify({ [file]: coverage }))
  assert.deepEqual(mappedCoverage(coverage), { covered: 1, total: 2, percent: 50 })
  assert.equal(readCoverage(root, ['tools/model.ts']).records.get('tools/model.ts')?.percent, 50)
  utimesSync(report, 0, 0)
  assert.match(readCoverage(root, ['tools/model.ts']).warnings.join(' '), /anterior/)
  writeFileSync(report, 'bad')
  assert.match(readCoverage(root, ['tools/model.ts']).warnings.join(' '), /validar/)
})

function evaluationFixture(t: TestContext) {
  const root = folder(t)
  const directory = join(root, 'src')
  const path = 'modules/report.ts'
  writeFileSync(
    join(directory, path),
    'export function report(n:number){if(n>0)return n; return 0}',
  )
  const graph = inspectArchitecture(directory)
  const node = present(summarizeSources(graph.sources, new Map([[path, 4]]), {})[0])
  const inputs = {
    facts: present(graph.facts.get(path)),
    commits: 10,
    review: null,
    coverage: null,
    delta: null,
  }
  return { root, path, node, inputs }
}

test('insufficient history, coverage at the threshold and stable coupling never increase priority', (t) => {
  const { node, inputs } = evaluationFixture(t)
  const clean = {
    ...inputs,
    commits: 4,
    coverage: { covered: 9, total: 10, percent: 90 },
    delta: { imports: 0, consumers: 0, added: [], removed: [] },
  }
  assert.equal(priorityFor(node, clean).points, 0)
  assert.equal(priorityFor(node, { ...clean, commits: 40 }).points, 1)
  assert.equal(priorityFor(node, { ...clean, commits: 41 }).points, 0)
  assert.ok(priorityFor(node, { ...clean, commits: 0 }).missing.includes('histórico Git'))
})

test('review ranking distinguishes unknown and measured zero defects and only breaks ties on effort', (t) => {
  const { root, path, node, inputs } = evaluationFixture(t)
  const unknown = priorityFor(node, inputs)
  assert.equal(unknown.complexity, 2)
  assert.equal(unknown.points, 1)
  assert.ok(unknown.missing.includes('defeitos confirmados'))
  const review = {
    file: path,
    reason: 'Reviewed evidence',
    importance: 'high',
    effort: 'large',
    confirmed: [],
  }
  const register = join(root, 'quality/architecture-evidence.json')
  writeFileSync(register, JSON.stringify([review]))
  const known = present(readReviews(root).get(path))
  const checked = priorityFor(node, { ...inputs, review: known })
  assert.equal(checked.points, 3)
  assert.ok(!checked.missing.includes('defeitos confirmados'))
  const confirmed = [{ id: 'case', source: 'tests/issue.test.ts' }]
  writeFileSync(register, JSON.stringify([{ ...review, confirmed }]))
  assert.throws(() => readReviews(root), /reference/)
  writeFileSync(join(root, 'tests/issue.test.ts'), '// synthetic proof')
  const evidence = present(readReviews(root).get(path))
  const all = {
    ...inputs,
    facts: { ...inputs.facts, lines: 350, complexity: 10 },
    coverage: mappedCoverage(coverage),
    delta: { imports: 1, consumers: 0, added: ['core/store.ts'], removed: [] },
    review: evidence,
  }
  const ranked = priorityFor({ ...node, runtime: 8 }, all)
  assert.equal(ranked.points, 10)
  assert.deepEqual(ranked.missing, [])
  const easier = priorityFor(
    { ...node, runtime: 8 },
    { ...all, review: { ...evidence, effort: 'small' } },
  )
  assert.ok(easier.rank > ranked.rank)
  assert.equal(easier.points, ranked.points)
})
