import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'

import {
  LEGACY_API,
  PORTUGUESE_API,
  projectLayout,
  V3_API,
} from '../../src/modules/automation/project/helper-path.js'
import { projectCommand } from '../../src/modules/automation/project/index.js'
import { projectOptions } from '../../src/modules/automation/project/options.js'
import { supportsEntity, supportsReadback } from '../../src/modules/automation/project/readback.js'
import { scaffold } from '../../src/modules/automation/project/scaffold.js'
import { toolkitCommand } from '../../src/modules/automation/toolkit/index.js'

function environment(context: TestContext) {
  const directory = mkdtempSync(join(tmpdir(), 'qa-layout-v3-'))
  context.after(() => rmSync(directory, { recursive: true, force: true }))
  const root = join(directory, 'qa')
  const workspace = join(directory, 'suites')
  mkdirSync(root)
  const run = (...args: string[]) => projectCommand(root, args)
  run('init', workspace)
  return { root, workspace, run }
}

const create = (workspace: string, name: string) => ['create', workspace, 'api', name, 'loja']

test('without --layout the created API suite keeps the current bytes', (context) => {
  const { run, workspace } = environment(context)
  const created = run(...create(workspace, 'atual'), '--with-data')
  assert.ok(!Object.hasOwn(created, 'layout'))
  for (const [path, bytes] of Object.entries(scaffold('api', 'atual', 'loja', true)))
    assert.equal(readFileSync(join(workspace, 'atual', path), 'utf8'), bytes, path)
  assert.equal(existsSync(join(workspace, 'atual', 'tools/infra')), false)
})

test('V3 moves only the capture files and keeps the managed core bytes', () => {
  const current = scaffold('api', 'pedidos', 'loja', true)
  const v3 = scaffold('api', 'pedidos', 'loja', { withData: true, layout: 'v3' })
  for (const name of ['model', 'writer', 'playwright', 'reporter']) {
    const file = 'comparison-' + name + '.ts'
    assert.equal(v3['tools/infra/' + file], current['src/suporte/' + file])
    assert.equal(v3['src/suporte/' + file], undefined)
  }
  assert.equal(v3['tools/infra/project-identity.ts'], current['src/suporte/project-identity.ts'])
  for (const path of Object.keys(current).filter((item) => item.startsWith('tools/core/')))
    assert.equal(v3[path], current[path], path)
  assert.equal(v3['tools/manifest.json'], current['tools/manifest.json'])
  assert.ok(Object.hasOwn(v3, 'src/compartilhado/.gitkeep'))
  assert.equal(v3['docs/regras.json'], undefined)
  assert.match(String(v3['playwright.config.ts']), /tools\/infra\/comparison-reporter\.ts/)
  assert.throws(
    () => scaffold('cypress', 'x', 'loja', { withData: false, layout: 'v3' }),
    /API projects only/,
  )
})

test('refuses unknown, repeated or non-API layout options before writing', (context) => {
  const { run, workspace } = environment(context)
  const base = create(workspace, 'recusada')
  assert.throws(() => run(...base, '--layout', 'v2'), /Expected --layout v3/)
  assert.throws(() => run(...base, '--layout'), /Expected --layout v3/)
  assert.throws(() => run(...base, '--layout=v3'), /two arguments/)
  assert.throws(() => run(...base, '--layout', 'v3', '--layout', 'v3'), /only once/)
  for (const profile of ['playwright', 'cypress'])
    assert.throws(
      () => run('create', workspace, profile, 'recusada', 'loja', '--layout', 'v3'),
      /API projects only/,
    )
  assert.equal(existsSync(join(workspace, 'recusada')), false)
})

test('accepts --with-data before the delivery only together with --layout', () => {
  const base = ['create', 'w', 'api', 'n', 'p', '--with-data', 'entrega.json', 'reviewed']
  assert.deepEqual(projectOptions([...base, '--layout', 'v3']), {
    args: ['create', 'w', 'api', 'n', 'p', 'entrega.json', 'reviewed'],
    withData: true,
    v3: true,
  })
  assert.deepEqual(projectOptions(base), { args: base, withData: false, v3: false })
})

function writer(project: string, folder: string) {
  const path = join(project, folder, 'comparison-writer.ts')
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, '')
}

test('identifies the layout on disk and fails closed when V3 is mixed', (context) => {
  const project = mkdtempSync(join(tmpdir(), 'qa-layout-disk-'))
  context.after(() => rmSync(project, { recursive: true, force: true }))
  assert.equal(projectLayout(project, 'api'), LEGACY_API)
  writer(project, 'tools/infra')
  assert.equal(projectLayout(project, 'api'), V3_API)
  writer(project, 'src/support')
  assert.throws(() => projectLayout(project, 'api'), /Keep only one capture folder/)
  rmSync(join(project, 'src'), { recursive: true })
  writer(project, 'src/suporte')
  assert.throws(() => projectLayout(project, 'api'), /Keep only one capture folder/)
  rmSync(join(project, 'tools'), { recursive: true })
  writer(project, 'src/support')
  assert.equal(projectLayout(project, 'api'), PORTUGUESE_API)
})

for (const [withData, target] of [
  [false, '1.2.0'],
  [true, '1.4.1'],
] as const)
  test(`toolkit preview preserves tools/infra, data tools: ${withData}`, (context) => {
    const { run, root, workspace } = environment(context)
    const flags = withData ? ['--with-data'] : []
    run(...create(workspace, 'pedidos'), ...flags, '--layout', 'v3')
    const project = join(workspace, 'pedidos')
    const preview = toolkitCommand(root, ['preview', '--project', project, '--version', target])
    assert.ok('preserved' in preview)
    assert.equal(preview.status, withData ? 'unchanged' : 'ready')
    assert.deepEqual(preview.extraCore, [])
    assert.ok(preview.preserved.includes('tools/infra/comparison-writer.ts'))
    assert.ok(preview.decisions.every(({ path }) => !path.startsWith('tools/infra/')))
    assert.equal(supportsReadback(project), true)
    assert.equal(supportsEntity(project), true)
  })
