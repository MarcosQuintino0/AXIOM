import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { checkRepository, Registry } from '../../src/modules/axiom/products.js'

function temp(context: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-products-'))
  context.after(() => rmSync(folder, { recursive: true, force: true }))
  return folder
}
const repository = (name: string, over: Record<string, unknown> = {}) => ({
  name,
  host: 'github',
  role: 'tests',
  folder: '',
  ...over,
})

test('a repository is validated before it is kept', () => {
  assert.deepEqual(checkRepository(repository(' owner/name ')), repository('owner/name'))
  assert.equal(checkRepository(repository('a/b/c', { host: 'gitlab' })).name, 'a/b/c')
  for (const bad of [
    null,
    repository('owner'),
    repository('a/b/c'),
    repository('../etc'),
    repository('owner/na me'),
    repository('owner/name?x=1'),
    repository('owner/name\n'.repeat(2)),
    repository('owner/name', { host: 'bitbucket' }),
    repository('owner/name', { role: 'admin' }),
    repository('owner/name', { folder: 'relative/clone' }),
    repository('owner/name', { folder: '..' }),
    repository('owner/name', { folder: 42 }),
  ])
    assert.throws(() => checkRepository(bad), Error, JSON.stringify(bad))
  const folder = join(tmpdir(), 'clone')
  assert.equal(checkRepository(repository('owner/name', { folder })).folder, folder)
})

test('slug is stable, unique and never takes the reserved demo address', (context) => {
  const registry = new Registry(temp(context))
  assert.equal(registry.add({ name: ' Loja Ação 2 ', base: '' }).id, 'loja-acao-2')
  assert.throws(() => registry.add({ name: 'loja  acao 2', base: '' }), /Já existe/)
  for (const name of ['demo', 'Demo', ' DEMO! '])
    assert.throws(() => registry.add({ name, base: '' }), /Já existe/)
  for (const name of ['', '   ', '!!!'])
    assert.throws(() => registry.add({ name, base: '' }), /nome do produto/)
  assert.equal(registry.list().length, 1)
})

test('base accepts only a loopback origin with a port', (context) => {
  const registry = new Registry(temp(context))
  for (const base of [
    'http://localhost:3000',
    'https://127.0.0.1:3000',
    'http://10.0.0.1:3000',
    'http://127.0.0.1',
    'http://127.0.0.1:3000/api',
    'http://127.0.0.1:99999',
    'http://user@127.0.0.1:3000',
  ])
    assert.throws(() => registry.add({ name: 'Loja', base }), Error, base)
  assert.equal(
    registry.add({ name: 'Loja', base: 'http://127.0.0.1:3000/' }).base,
    'http://127.0.0.1:3000',
  )
})

test('one repository belongs to only one product', (context) => {
  const registry = new Registry(temp(context))
  registry.add({ name: 'A', base: '' })
  registry.add({ name: 'B', base: '' })
  registry.connect('a', repository('Owner/Shared'))
  assert.throws(() => registry.connect('b', repository('owner/shared')), /pertence ao produto A/)
  registry.connect('a', repository('owner/shared', { role: 'product' }))
  assert.equal(registry.find('a')?.repositories.length, 1)
  assert.equal(registry.find('b')?.repositories.length, 0)
  registry.disconnect('a', 'owner/shared')
  registry.connect('b', repository('owner/shared'))
  assert.equal(registry.find('b')?.repositories.length, 1)
  assert.throws(() => registry.connect('missing', repository('o/x')), /não encontrado/)
  for (let index = 0; index < 11; index++) registry.connect('b', repository('o/r' + index))
  assert.throws(() => registry.connect('b', repository('o/extra')), /até 12/)
})

test('the registry is saved and read again', (context) => {
  const folder = temp(context)
  const first = new Registry(folder)
  first.add({ name: 'Loja', base: 'http://127.0.0.1:3000' })
  first.connect('loja', repository('owner/tests', { folder: join(folder, 'clone') }))
  assert.deepEqual(new Registry(folder).list(), first.list())
})

test('a corrupted file stops the start and is not overwritten', (context) => {
  const folder = temp(context)
  const path = join(folder, 'products.json')
  for (const body of [
    '{"half":',
    '{}',
    'null',
    '[null]',
    '[{"id":"../x","name":"X","base":"","repositories":[]}]',
    '[{"id":"x","name":"X","base":"http://example.invalid","repositories":[]}]',
    '[{"id":"x","name":"X","base":"","repositories":[{"name":"bad"}]}]',
  ]) {
    writeFileSync(path, body)
    assert.throws(() => new Registry(folder), Error, body)
    assert.equal(readFileSync(path, 'utf8'), body)
  }
})

test('a long name cut at a dash is still readable after a restart', (context) => {
  const folder = temp(context)
  new Registry(folder).add({ name: 'a'.repeat(39) + ' produto', base: '' })
  assert.doesNotThrow(() => new Registry(folder))
})

test('port 80 is still readable after a restart', (context) => {
  const folder = temp(context)
  new Registry(folder).add({ name: 'Loja', base: 'http://127.0.0.1:80' })
  assert.doesNotThrow(() => new Registry(folder))
})

test('a product never has the same repository name in two services', (context) => {
  const registry = new Registry(temp(context))
  registry.add({ name: 'A', base: '' })
  registry.connect('a', repository('owner/mirror'))
  assert.throws(
    () => registry.connect('a', repository('owner/mirror', { host: 'gitlab' })),
    /outro serviço/,
  )
  assert.equal(registry.find('a')?.repositories.length, 1)
})
