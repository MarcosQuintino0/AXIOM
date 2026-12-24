import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { queryOptions } from '../../scripts/knowledge-options.js'
import { boundedContext, compactContext } from '../../scripts/knowledge-transport.js'
import { type KnowledgeView, readKnowledge } from '../../src/context/knowledge/index.js'
import { applyPreview, preview, readCollection } from '../../src/context/knowledge/onboarding.js'
import { searchKnowledge } from '../../src/modules/knowledge/index.js'
import { taskContext } from '../../src/modules/knowledge/task.js'
import { record } from '../support/fixtures.js'

const catalog = 'catalog.json'
const text = 'cancel sale'
const ruleText = 'Cancel sale returns "stock" 🧾.'
const exceptionText = 'Exceto pedido faturado.'
const privateText = 'Cancel sale private margin.'
const owner = { organization: 'north', product: 'sales', version: '2' }
const grant = { ...owner, asOf: '2026-12-14', blind: false, sources: ['manual'] }

function workspace(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-transport-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const save = (path: string, value: unknown) =>
    writeFileSync(join(root, path), JSON.stringify(value))
  mkdirSync(join(root, 'inputs'))
  writeFileSync(join(root, 'inputs/manual.md'), ruleText + '\n' + exceptionText)
  writeFileSync(join(root, 'inputs/other.md'), privateText)
  const sources = ['manual', 'other'].map((id) => {
    return { id, kind: 'rule', component: 'app', revision: 'r1', path: 'inputs/' + id + '.md' }
  })
  save('scope.json', grant)
  save(catalog, { products: [{ ...owner, name: 'Sales', sources }] })
  const { token } = preview(root, grant, catalog)
  assert.ok(token)
  applyPreview(root, grant, catalog, token)
  function invoke(action: string, ...args: string[]) {
    return spawnSync(
      process.execPath,
      ['--import', 'tsx', 'scripts/knowledge.ts', action, root, 'scope.json', ...args],
      { encoding: 'utf8' },
    )
  }
  function success(action: string, ...args: string[]) {
    const response = invoke(action, ...args)
    assert.equal(response.status, 0, response.stderr)
    return response.stdout
  }
  return { root, save, invoke, success }
}

/** Rebuild the payload from received JSON, independently of the production helper. */
function received(output: string) {
  const { organization, product, version, revision, asOf, hits } = record(JSON.parse(output))
  assert.ok(Array.isArray(hits))
  return hits.length ? JSON.stringify({ organization, product, version, revision, asOf, hits }) : ''
}

function assertLossless(result: Parameters<typeof compactContext>[0]) {
  const before = structuredClone(result)
  const { context, ...rest } = result
  const compact = compactContext(result)
  assert.deepEqual(compact, { transport: { format: 'knowledge-compact', version: 1 }, ...rest })
  assert.equal('context' in compact, false)
  assert.equal(boundedContext(compact), context)
  assert.equal(received(JSON.stringify(compact)), context)
  assert.deepEqual(result, before)
}

test('compact results drop only the duplicate context and rebuild it exactly', (t) => {
  const { root } = workspace(t)
  const view = readCollection(root, grant, catalog)
  for (const extras of [{}, { continuation: true }, { limit: 1 }, { maxChars: 1 }]) {
    assertLossless(searchKnowledge(view, { text, ...extras }))
    assertLossless(taskContext(view, 'plan', { text, ...extras }))
  }
  assertLossless(taskContext(view, 'investigate', { text: 'unknown' }))
})

test('conflicts, exclusions, gaps and alerts survive the compact transport', (t) => {
  const { root } = workspace(t)
  const stored = readCollection(root, grant, catalog)
  const [first, second] = stored.items
  assert.ok(first && second)
  const view: KnowledgeView & { excluded: string[] } = {
    ...stored,
    items: [
      { ...first, claim: { key: 'stock', value: 'returned' } },
      { ...second, claim: { key: 'stock', value: 'kept' } },
    ],
    conflicts: [{ key: 'stock', ids: [first.id, second.id] }],
    gaps: [{ source: 'lab', reason: 'missing' }],
    excluded: ['unregistered'],
  }
  const result = taskContext(view, 'plan', { text })
  assert.equal(result.conflicts.length, 1)
  assertLossless(result)
  const compact = compactContext({
    ...result,
    alerts: [{ kind: 'direct-refutation', rule: first.id, count: 1, decisions: ['review'] }],
  })
  const { alerts, citations, excluded, gaps, nextAction } = record(compact)
  assert.deepEqual(alerts, [
    { kind: 'direct-refutation', rule: first.id, count: 1, decisions: ['review'] },
  ])
  assert.deepEqual(citations, result.citations)
  assert.deepEqual(excluded, ['unregistered'])
  assert.deepEqual(gaps, view.gaps)
  assert.equal(nextAction, 'resolve-conflict')
})

test('a changed context shape is refused without exposing its content', (t) => {
  const { root } = workspace(t)
  const result = searchKnowledge(readKnowledge(root, grant), { text })
  const extended = JSON.stringify({ ...record(JSON.parse(result.context)), extra: privateText })
  const changed = [
    { ...result, context: extended, usedChars: extended.length },
    { ...result, context: '', usedChars: 0 },
    { ...result, hits: [] },
    { ...result, revision: result.revision + 1 },
    { ...result, usedChars: result.usedChars + 1 },
  ]
  for (const item of changed) {
    assert.throws(() => compactContext(item), {
      message: 'Compact transport cannot reproduce the knowledge context',
    })
  }
})

test('shared query options forward each pilot flag and refuse the transport flag', () => {
  const base = { mode: 'hybrid', limit: 5, maxChars: 6000, continuation: false }
  assert.deepEqual(queryOptions([]), base)
  assert.deepEqual(queryOptions(['--continuation']), { ...base, continuation: true })
  for (const flag of ['definitions', 'reviews', 'terminology']) {
    assert.deepEqual(queryOptions(['--' + flag]), { ...base, [flag]: true })
    assert.throws(() => queryOptions(['--' + flag + '=false']))
  }
  assert.throws(() => queryOptions(['--compact']), /--compact/)
})

test('the CLI is unchanged by default and compact only on request', (t) => {
  const { root, success } = workspace(t)
  const print = (value: unknown) => JSON.stringify(value, null, 2) + '\n'
  const options = { mode: 'lexical', limit: 1, continuation: true } as const
  const flags = ['--mode', 'lexical', '--limit', '1', '--continuation']
  const view = readCollection(root, grant, catalog)
  const cases = [
    {
      args: ['query', text],
      plain: searchKnowledge(readKnowledge(root, grant), { text }),
      tuned: searchKnowledge(readKnowledge(root, grant), { text, ...options }),
    },
    {
      args: ['context', catalog, 'plan', text],
      plain: taskContext(view, 'plan', { text }),
      tuned: taskContext(view, 'plan', { text, ...options }),
    },
  ]
  for (const { args, plain, tuned } of cases) {
    const [action = '', ...rest] = args
    assert.equal(success(action, ...rest), print(plain))
    assert.equal(success(action, ...rest, ...flags), print(tuned))
    const output = success(action, ...rest, ...flags, '--compact')
    assert.equal(output, print(compactContext(tuned)))
    assert.equal(received(output), tuned.context)
    assert.match(output, /"relation": "following-line"/)
    assert.doesNotMatch(output, /private margin/)
  }
})

test('the CLI combines the new pilot flags with an exact compact response', (t) => {
  const { success } = workspace(t)
  const pilots = ['--definitions', '--reviews', '--terminology']
  for (const [action, ...args] of [
    ['query', text],
    ['context', catalog, 'investigate', text],
  ] as const) {
    const full = record(JSON.parse(success(action, ...args, ...pilots)))
    const output = success(action, ...args, ...pilots, '--compact')
    assert.equal(received(output), full.context)
  }
})

test('query text, catalog arguments and other actions never act as the transport flag', (t) => {
  const { invoke, success } = workspace(t)
  const literal = record(JSON.parse(success('context', catalog, 'plan', '--compact')))
  assert.equal('transport' in literal, false)
  assert.equal('context' in literal, true)
  const refused = [
    ['query', '--compact'],
    ['query', text, '--compact', '--limit', '1'],
    ['query', text, '--compact', '--compact'],
    ['query', text, '--mode', '--compact'],
    ['query', text, '--compact=true'],
    ['context', '--compact', 'plan', text],
    ['context', catalog, '--compact', text],
    ['context', catalog, 'plan', '--compact', text],
    ['inventory', catalog, '--compact'],
    ['preview', catalog, '--compact'],
    ['view', '--compact'],
  ]
  for (const [action = '', ...args] of refused) {
    const response = invoke(action, ...args)
    assert.equal(response.status, 1, [action, ...args].join(' '))
    assert.equal(response.stdout, '')
  }
})

test('compact requests keep the blind and source restrictions', (t) => {
  const { save, invoke, success } = workspace(t)
  save('scope.json', { ...grant, sources: [] })
  const output = success('query', text, '--compact')
  assert.equal(received(output), '')
  assert.doesNotMatch(output, /Cancel sale/)
  save('scope.json', { ...grant, blind: true })
  for (const [action, ...args] of [
    ['query', text],
    ['context', catalog, 'plan', text],
  ] as const) {
    const response = invoke(action, ...args, '--compact')
    assert.equal(response.status, 1)
    assert.match(response.stderr, /Blind/)
    assert.equal(response.stdout, '')
  }
})
