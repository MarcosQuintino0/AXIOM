import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { record } from '../support/fixtures.js'

const owner = { organization: 'north', product: 'sales', version: 'A' }
const grant = { ...owner, asOf: '2026-04-02', blind: false, sources: ['manual'] }
const item = {
  id: 'commission',
  source: 'manual',
  kind: 'rule',
  origin: 'rule.md',
  line: 4,
  version: 'A',
  text: 'Sales commission applies',
}

function workspace(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-knowledge-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  function save(file: string, data: unknown) {
    writeFileSync(join(root, file), JSON.stringify(data))
  }
  save('scope.json', grant)
  save('input.json', { ...owner, items: [item] })
  function invoke(action: string, ...args: string[]) {
    return spawnSync(
      process.execPath,
      ['--import', 'tsx', 'scripts/knowledge.ts', action, root, 'scope.json', ...args],
      { encoding: 'utf8' },
    )
  }
  function success(action: string, ...args: string[]) {
    const result = invoke(action, ...args)
    assert.equal(result.status, 0, result.stderr)
    return result.stdout
  }
  return { root, save, invoke, success }
}

test('a reviewed export supplies the selected product history, search and offline map', (t) => {
  const { success, save } = workspace(t)
  assert.deepEqual(JSON.parse(success('sync', 'input.json')), {
    revision: 1,
    records: 1,
    conflicts: [],
    gaps: [],
  })
  assert.match(success('history'), /Sales commission applies/)
  assert.match(success('map'), /Sales commission applies/)
  const result = success('query', 'commission', '--mode', 'lexical', '--limit', '1')
  assert.match(result, /"mode": "lexical"/)
  assert.match(result, /Sales commission applies/)
  assert.doesNotMatch(
    success('query', 'commission', '--max-chars', '10'),
    /Sales commission applies/,
  )
  save('scope.json', { ...grant, product: 'other' })
  assert.doesNotMatch(success('view'), /Sales commission applies/)
})

test('invalid or mismatched commands cannot write to the product store', (t) => {
  const { root, save, invoke } = workspace(t)
  assert.equal(invoke('sync', 'input.json', 'extra').status, 1)
  assert.equal(invoke('query', 'commission', '--mode', 'other').status, 1)
  save('scope.json', { ...grant, version: 'B' })
  assert.equal(invoke('sync', 'input.json').status, 1)
  save('scope.json', { ...grant, blind: true })
  assert.match(invoke('sync', 'absent.json').stderr, /Blind/)
  assert.equal(existsSync(join(root, '.qa')), false)
})

test('a catalog preview drives the public CLI without changing the manual import contract', (t) => {
  const { root, save, success, invoke } = workspace(t)
  mkdirSync(join(root, 'inputs'))
  const path = 'inputs/rules.md'
  writeFileSync(join(root, path), 'Refunds after closing require compensation.')
  const source = { id: 'manual', component: 'billing', revision: 'r3', kind: 'rule', path }
  const file = 'catalog.json'
  save(file, { products: [{ ...owner, name: 'Sales', sources: [source] }] })
  assert.match(success('inventory', file), /billing/)
  const { token } = record(JSON.parse(success('preview', file)))
  assert.ok(typeof token === 'string')
  assert.equal(existsSync(join(root, '.qa')), false)
  assert.notEqual(invoke('apply', file, token, 'extra').status, 0)
  assert.equal(record(JSON.parse(success('apply', file, token))).revision, 1)
  for (const [task, next] of [
    ['plan', 'design-scenarios'],
    ['investigate', 'check-observable-effects'],
  ] as const) {
    const response = record(JSON.parse(success('context', file, task, 'Refunds')))
    assert.equal(response.nextAction, next)
    assert.match(String(response.context), /compensation/)
  }
  assert.match(success('map'), /compensation/)
  assert.equal(
    record(JSON.parse(success('context', file, 'plan', 'unknown'))).nextAction,
    'no-context',
  )
  save('scope.json', { ...grant, blind: true })
  assert.notEqual(invoke('context', file, 'plan', 'Refunds').status, 0)
})

test('the scenario command respects scope and checks the stored digest before planning', (t) => {
  const { root, save, invoke, success } = workspace(t)
  const model = {
    factors: { role: ['staff', 'guest'], mode: ['shop', 'app'] },
    rules: [{ id: 'fee', when: { role: 'staff' }, source: 'manual', expect: 'five percent' }],
  }
  save('model.json', model)
  assert.match(success('scenarios', 'model.json'), /five percent/)
  assert.equal(existsSync(join(root, '.qa')), false)
  success('sync', 'input.json')
  const registerStored = (extra: Record<string, string>) =>
    save('catalog.json', {
      products: [
        {
          ...owner,
          name: 'Shop',
          sources: [{ id: 'manual', kind: 'stored', ...extra }],
        },
      ],
    })
  const row = record(JSON.parse(success('view')).items[0])
  const linked = {
    ...model,
    revision: 1,
    binding: { ...owner, asOf: grant.asOf },
    rules: [{ ...model.rules[0], source: item.id, digest: row.digest }],
  }
  save('model.json', linked)
  for (const extra of [
    { component: 'orders', revision: 'r4' },
    { validFrom: '2026-01-01' },
    { validTo: '2026-01-31' },
  ] as const) {
    registerStored(extra)
    assert.match(invoke('scenarios', 'model.json', 'catalog.json').stderr, /Stored sources/)
    assert.match(invoke('context', 'catalog.json', 'plan', 'Sales').stderr, /Stored sources/)
  }
  registerStored({})
  assert.match(success('scenarios', 'model.json', 'catalog.json'), /Sales commission applies/)
  assert.notEqual(invoke('scenarios', 'model.json').status, 0)
  save('model.json', { ...linked, rules: [{ ...linked.rules[0], digest: 'expired' }] })
  assert.match(invoke('scenarios', 'model.json', 'catalog.json').stderr, /stale/)
  save('model.json', model)
  save('scope.json', { ...grant, blind: true })
  assert.match(invoke('scenarios', 'model.json').stderr, /Blind/)
  save('model.json', linked)
  assert.match(invoke('scenarios', 'model.json', 'catalog.json').stderr, /Blind/)
})
