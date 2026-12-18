import assert from 'node:assert/strict'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { resolveProduct } from '../../src/cli/product/profile.js'

const delivery = {
  organization: 'north',
  product: 'sales',
  version: 'A',
  environment: 'lab',
  profile: 'web',
  components: { api: '1', web: '2' },
}
const mission = {
  mode: 'explore',
  authorized: true,
  blind: false,
  environment: 'lab',
  project: 'sales',
  version: 'A',
  mapDelivery: delivery,
}
const grant = {
  organization: 'north',
  product: 'sales',
  version: 'A',
  asOf: '2026-04-02',
  sources: ['manual'],
}

function save(file: string, data: unknown) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(data))
}

function fixture(t: TestContext) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'qa-product-')))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const workspace = join(base, 'missions', 'sales')
  const registry = join(base, 'private', 'registry.json')
  const home = join(base, 'private', 'products', 'north-sales')
  const profile = { id: 'north-sales', workspace, delivery, access: 'read', integrations: ['jira'] }
  const products = (list: unknown[]) => save(registry, { schema: 1, products: list })
  save(join(workspace, 'mission.json'), mission)
  save(join(home, 'scope.json'), { ...grant, blind: false })
  products([profile])
  return { base, workspace, registry, home, profile, products }
}

test('resolves the exact workspace and real subfolders without writing', (t) => {
  const { base, workspace, registry, home } = fixture(t)
  const nested = join(workspace, 'specs', 'checkout')
  mkdirSync(nested, { recursive: true })
  for (const cwd of [workspace, nested]) {
    const resolved = resolveProduct(cwd, registry)
    assert.ok(resolved)
    assert.equal(resolved.home, home)
    assert.equal(resolved.root, workspace)
    assert.equal(resolved.profile.id, 'north-sales')
    assert.equal(resolved.mission.blind, false)
    assert.equal(resolved.scope.product, 'sales')
  }
  assert.deepEqual(readdirSync(home), ['scope.json'])
  mkdirSync(workspace + '-copy')
  assert.equal(resolveProduct(workspace + '-copy', registry), undefined)
  assert.equal(resolveProduct(base, registry), undefined)
  assert.equal(resolveProduct(workspace, undefined), undefined)
  assert.equal(resolveProduct(workspace, ''), undefined)
})

test('refuses overlapping workspaces instead of choosing one', (t) => {
  const { base, workspace, registry, profile, products } = fixture(t)
  products([profile, { ...profile, id: 'north-all', workspace: join(base, 'missions') }])
  assert.throws(() => resolveProduct(workspace, registry), /Ambiguous/)
  products([profile, profile])
  assert.throws(() => resolveProduct(workspace, registry), /Duplicate/)
})

test('rejects invalid registries and profiles', (t) => {
  const { workspace, registry, profile, products } = fixture(t)
  assert.throws(() => resolveProduct(workspace, 'private/registry.json'), /absolute/)
  const invalid = [
    { ...profile, extra: true },
    { ...profile, id: 'con' },
    { ...profile, id: '../escape' },
    { ...profile, access: 'write' },
    { ...profile, workspace: 'missions/sales' },
    { ...profile, delivery: { ...delivery, components: {} } },
  ]
  for (const entry of invalid) {
    products([entry])
    assert.throws(() => resolveProduct(workspace, registry))
  }
  save(registry, { schema: 2, products: [profile] })
  assert.throws(() => resolveProduct(workspace, registry), /schema 1/)
})

test('checks the mission before opening the product home', (t) => {
  const { workspace, registry } = fixture(t)
  const file = join(workspace, 'mission.json')
  const cases: [Record<string, unknown>, RegExp][] = [
    [{ blind: undefined }, /Blind/],
    [{ blind: true }, /Blind/],
    [{ authorized: false }, /authorized/],
    [{ environment: 'staging' }, /lab/],
    [{ project: 'billing' }, /project/],
    [{ version: 'B' }, /project or version/],
    [{ mapDelivery: undefined }, /delivery mismatch/],
    [{ mapDelivery: { ...delivery, components: { api: '1' } } }, /delivery mismatch/],
  ]
  for (const [change, message] of cases) {
    save(file, { ...mission, ...change })
    assert.throws(() => resolveProduct(workspace, registry), message)
  }
})

test('requires a matching private scope outside the workspace', (t) => {
  const { base, workspace, registry, home, profile, products } = fixture(t)
  save(join(home, 'scope.json'), { ...grant, blind: false, version: 'B' })
  assert.throws(() => resolveProduct(workspace, registry), /scope does not match/)
  save(join(home, 'scope.json'), { ...grant, blind: true })
  assert.throws(() => resolveProduct(workspace, registry), /Blind/)
  const inner = join(workspace, 'registry.json')
  save(inner, { schema: 1, products: [profile] })
  save(join(workspace, 'products', 'north-sales', 'scope.json'), { ...grant, blind: false })
  assert.throws(() => resolveProduct(workspace, inner), /outside/)
  const linked = join(base, 'missions', 'linked')
  symlinkSync(workspace, linked, 'junction')
  products([{ ...profile, workspace: linked }])
  assert.throws(() => resolveProduct(workspace, registry), /links/)
})

test('an unrelated workspace replaced by a file does not prevent selecting a valid profile', (t) => {
  const { base, workspace, registry, profile, products } = fixture(t)
  const other = join(base, 'other')
  writeFileSync(other, 'unrelated')
  products([profile, { ...profile, id: 'other', workspace: other }])
  assert.equal(resolveProduct(workspace, registry)?.profile.id, profile.id)
})
