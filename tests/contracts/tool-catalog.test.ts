import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'

import { readContracts } from '../../scripts/documentation/contracts.js'
import { skillFolder } from '../../scripts/skill-sources.js'
import { discover, toolCatalog } from '../../scripts/tool-catalog/catalog.js'
import { descriptors } from '../../scripts/tool-catalog/descriptors.js'
import { usageSummary } from '../../scripts/tool-catalog/metrics.js'
import { present, record } from '../support/fixtures.js'

const repo = fileURLToPath(new URL('../..', import.meta.url))
const registry = descriptors(repo)
const extension = {
  id: 'receipt',
  kind: 'module',
  symbol: 'runReceipt',
  version: 1,
  capabilities: ['reporting'],
  resources: ['node'],
  effects: [],
  determinism: 'fixed',
  input: 'Synthetic line items',
  output: 'Item count',
  example: 'runReceipt(items)',
}
const profile = 'skills/qa-synthetic/contracts/capabilities.json'
const toolPath = 'quality/tools/receipt.json'

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-tool-catalog-'))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))
  function path(name: string) {
    const file = join(root, name)
    mkdirSync(dirname(file), { recursive: true })
    return file
  }
  function json(name: string, data: unknown) {
    writeFileSync(path(name), JSON.stringify(data))
  }
  for (const file of [
    'package.json',
    'src/cli.ts',
    'src/cli/workspace.ts',
    'src/modules/lifecycle-regression.ts',
    ...registry
      .filter((tool) => tool.kind === 'module')
      .map((tool) => 'src/tools/' + tool.id + '.ts'),
  ]) {
    copyFileSync(join(repo, file), path(file))
  }
  const declarations = (tools: unknown[]) => json('quality/tools.json', { schema: 1, tools })
  declarations(registry)
  json(profile, { name: 'qa-synthetic', tools: ['run', 'npm'] })
  function invoke(args: string[], optIn = false) {
    return spawnSync(
      process.execPath,
      ['--import', import.meta.resolve('tsx'), join(repo, 'scripts/tools.ts'), ...args],
      {
        cwd: root,
        encoding: 'utf8',
        timeout: 30000,
        env: { ...process.env, QA_TOOL_METRICS: optIn ? '1' : '' },
      },
    )
  }
  return { root, json, path, invoke, declarations, load: () => toolCatalog(root) }
}

test('every active QA command and skill reference resolves in both directions', () => {
  const catalog = toolCatalog(repo)
  const actual = catalog.tools.filter((tool) => tool.kind === 'qa').map((tool) => tool.id)
  assert.deepEqual(new Set(actual), readContracts(repo).commands)
  for (const skill of catalog.skills) {
    const profile = record(
      JSON.parse(
        readFileSync(join(skillFolder(repo, skill), 'contracts/capabilities.json'), 'utf8'),
      ),
    )
    assert.ok(Array.isArray(profile.tools))
    assert.deepEqual(
      new Set(discover(catalog, { skill }).map((tool) => tool.id)),
      new Set(profile.tools),
    )
  }
  const reports = discover(catalog, { capability: 'reporting' })
  assert.ok(reports.some((tool) => tool.id === 'skills:dashboard'))
  assert.ok(reports.some((tool) => tool.id === 'close'))
  assert.ok(
    discover(catalog, { skill: 'qa-investigar', capability: 'evidence' }).some(
      (tool) => tool.id === 'run',
    ),
  )
  assert.deepEqual(discover(catalog, { skill: 'qa-investigar', capability: 'unregistered' }), [])
  assert.throws(() => discover(catalog, { skill: 'qa-unknown' }), /Unknown skill/)
})

test('an independently registered helper is discoverable without importing or executing the implementation', (t) => {
  const { json, path, load } = fixture(t)
  json(toolPath, extension)
  json(profile, { name: 'qa-synthetic', tools: ['receipt'] })
  const source = path('src/tools/receipt.ts')
  writeFileSync(
    source,
    "throw new Error('Must not load')\nexport function runReceipt(items:string[]){return items.length}",
  )
  const [tool] = discover(load(), { capability: 'reporting', skill: 'qa-synthetic' })
  assert.deepEqual(tool, {
    ...extension,
    entry: 'src/tools/receipt.ts#runReceipt',
    skills: ['qa-synthetic'],
  })
  writeFileSync(
    source,
    'export function runReceipt(items:string[],kind:string){return kind+items.length}',
  )
  assert.throws(load, /arity/)
  writeFileSync(source, 'function runReceipt(items:string[]){return items.length}')
  assert.throws(load, /Missing exported function/)
  json(toolPath, { ...extension, id: 'other' })
  assert.throws(load, /filename/)
})

test('invalid descriptors and incomplete capability contracts cannot masquerade as usable tools', (t) => {
  const { json, load, declarations } = fixture(t)
  const original = present(registry.find((tool) => tool.id === 'run'))
  for (const patch of [
    { version: 0 },
    { capabilities: [] },
    { input: ' ' },
    { effects: ['unknown'] },
    { output: '' },
    { extra: true },
    { resources: [] },
    { determinism: 'maybe' },
    { example: 'qa run' },
    { example: 'qa run bad.txt' },
    { example: 'qa plan sample.json' },
    { effects: [] },
  ]) {
    declarations(registry.map((tool) => (tool === original ? { ...tool, ...patch } : tool)))
    assert.throws(load, /tools\.json|example|requirements|arguments/i)
  }
  declarations([...registry, original])
  assert.throws(load, /Duplicate tool/)
  declarations(registry.filter((tool) => tool.id !== 'brief'))
  assert.throws(load, /Unregistered QA command/)
  declarations(registry)
  json(profile, { name: 'qa-synthetic', tools: ['missing'] })
  assert.throws(load, /Unknown tool missing/)
  json(profile, { name: 'qa-other', tools: ['run'] })
  assert.throws(load, /Skill name mismatch/)
})

test('discovery is read-only and validation replaces stale evidence after an invalid change', (t) => {
  const { root, json, invoke } = fixture(t)
  const result = invoke(['list', '--skill', 'qa-synthetic', '--capability', 'evidence'])
  assert.equal(result.status, 0, result.stderr)
  const items = record(JSON.parse(result.stdout)).tools
  assert.ok(Array.isArray(items))
  assert.deepEqual(
    items.map((item) => record(item).id),
    ['run'],
  )
  assert.equal(existsSync(join(root, 'artifacts')), false)
  const report = () =>
    record(JSON.parse(readFileSync(join(root, 'artifacts/engineering/tools.json'), 'utf8')))
  assert.equal(invoke(['validate']).status, 0)
  assert.equal(report().status, 'passed')
  json(profile, { name: 'qa-synthetic', tools: ['unbound'] })
  assert.equal(invoke(['validate']).status, 1)
  assert.equal(report().status, 'failed')
  assert.equal(report().tools, undefined)
  assert.equal(existsSync(join(root, 'artifacts/tool-metrics')), false)
})

test('only explicit local measurements with bounded fields are persisted and versions stay separate', (t) => {
  const { root, invoke, declarations, load } = fixture(t)
  const file = join(root, 'artifacts/tool-metrics/usage.jsonl')
  const args = ['record', 'run', '--outcome', 'passed', '--duration-ms', '120']
  assert.equal(invoke(args).status, 1)
  assert.equal(invoke([...args, '--product', 'private-example'], true).status, 1)
  assert.equal(
    invoke(['record', 'run', '--outcome', 'free-text', '--duration-ms', '0'], true).status,
    1,
  )
  assert.equal(
    invoke(['record', 'run', '--outcome', 'failed', '--duration-ms', '86400001'], true).status,
    1,
  )
  assert.equal(existsSync(file), false)
  assert.deepEqual(usageSummary(root, load()), [])
  assert.equal(invoke(args, true).status, 0)
  const event = { tool: 'run', version: 1, outcome: 'passed', durationMs: 120 }
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), event)
  declarations(registry.map((tool) => (tool.id === 'run' ? { ...tool, version: 2 } : tool)))
  assert.equal(
    invoke(['record', 'run', '--outcome', 'blocked', '--duration-ms', '0'], true).status,
    0,
  )
  const [first, second] = usageSummary(root, load())
  assert.equal(first?.version, 1)
  assert.equal(first?.averageDurationMs, 120)
  assert.equal(second?.version, 2)
  assert.deepEqual(second?.outcomes, { passed: 0, failed: 0, blocked: 1 })
  assert.equal(second?.averageDurationMs, 0)
  writeFileSync(file, JSON.stringify({ ...event, product: 'private-example' }))
  assert.throws(() => usageSummary(root, load()), /^Error: Invalid local tool metric on line 1$/)
})

test('tools building a revision declare their possible persistent cache effect', () => {
  for (const id of ['graph', 'predict', 'diagnose']) {
    assert.ok(registry.find((tool) => tool.id === id)?.effects.includes('cache'), id)
  }
})
