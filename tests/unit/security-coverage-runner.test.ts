import assert from 'node:assert/strict'
import { join } from 'node:path'
import test from 'node:test'

import { findSpec, runTools } from '../../src/modules/security/runner.js'
import { ScopeError } from '../../src/modules/security/scope.js'
import { baseMission, makeTree } from '../support/security-fixtures.js'

function loadedFor(root: string, overrides: Parameters<typeof baseMission>[0] = {}) {
  return {
    mission: baseMission(overrides),
    file: join(root, 'm.json'),
    sources: [],
    dir: join(root, 'ev'),
    cwd: root,
  }
}

test('findSpec accepts a spec file path, skips heavy folders and gives up when none exists', () => {
  const root = makeTree({
    'node_modules/x/openapi.json': '{}',
    'docs/swagger-v2.yml': 'x',
    'src/a.js': 'x',
  })
  assert.equal(
    findSpec([join(root, 'docs', 'swagger-v2.yml')], root)?.endsWith('swagger-v2.yml'),
    true,
  )
  assert.equal(findSpec([join(root, 'node_modules')], root) !== undefined, true)
  assert.equal(findSpec([root], root)?.replaceAll('\\', '/').endsWith('docs/swagger-v2.yml'), true)
  assert.equal(findSpec([join(root, 'src')], root), undefined)
  const deep = makeTree({ 'a/b/c/d/e/f/g/h/openapi.json': '{}' })
  assert.equal(findSpec([deep], deep), undefined)
})

test('runTools rejects an empty, unknown or too intense explicit tool list', async () => {
  const root = makeTree({ 'a.js': 'x' })
  const loaded = loadedFor(root, { intensidade: 'passivo' })
  await assert.rejects(runTools(loaded, { tools: [] }), ScopeError)
  await assert.rejects(runTools(loaded, { tools: ['nope'] }), /ferramenta desconhecida: nope/)
  await assert.rejects(runTools(loaded, { tools: ['semgrep'] }), /exige intensidade seguro/)
})

test('runTools skips static tools when the mission declares no sources', async () => {
  const root = makeTree({ 'a.js': 'x' })
  const runs = await runTools(loadedFor(root), { tools: ['gitleaks', 'trivy', 'gitleaks'] })
  assert.deepEqual(
    runs.map((run) => [run.ferramenta, run.status, run.nota]),
    [
      ['gitleaks', 'pulada', 'a missão não declara fontes'],
      ['trivy', 'pulada', 'a missão não declara fontes'],
    ],
  )
})
