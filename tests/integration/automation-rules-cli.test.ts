import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'

test('the packaged CLI creates a Portuguese API suite and renders its rule catalog', (context) => {
  const base = mkdtempSync(join(tmpdir(), 'qa-rules-cli-'))
  context.after(() => rmSync(base, { recursive: true, force: true }))
  const root = join(base, 'entrada')
  const workspace = join(base, 'suites')
  mkdirSync(root)
  const cli = resolve('src/cli.mjs')
  const qa = (...args: string[]) =>
    JSON.parse(
      execFileSync(process.execPath, [cli, 'automation', ...args], { cwd: root, encoding: 'utf8' }),
    )
  qa('project', 'init', workspace)
  qa('project', 'create', workspace, 'api', 'reservas-api', 'reservas', '--with-data')
  const suite = join(workspace, 'reservas-api')
  assert.deepEqual(readdirSync(join(suite, 'src')).sort(), ['clientes', 'suporte'])
  for (const file of ['conferencia.ts', 'efeitos.ts', 'exposicao.ts', 'teste.ts'])
    assert.ok(readdirSync(join(suite, 'src/suporte')).includes(file), file)
  writeFileSync(
    join(suite, 'tests/cancelar.spec.ts'),
    "import { test } from '../src/suporte/teste.ts'\ntest('Cancelar libera a vaga [RES-01-VAGA]', () => {})\n",
  )
  mkdirSync(join(suite, 'docs'), { recursive: true })
  const source = { title: 'Contrato', revision: '3' }
  const cases = [{ id: 'RES-01-VAGA', spec: 'tests/cancelar.spec.ts' }]
  const rules = [{ code: 'RES-01', description: 'Cancelar libera a vaga', source, cases }]
  const manifest = { schema: 1, title: 'Regras', document: 'docs/REGRAS.md', rules }
  writeFileSync(join(suite, 'docs/regras.json'), JSON.stringify(manifest))
  const options = ['--project', suite, '--manifest', 'docs/regras.json']
  const catalog = qa('rules', 'render', ...options)
  assert.equal(catalog.status, 'complete', JSON.stringify(catalog.findings))
  writeFileSync(join(suite, 'docs/REGRAS.md'), catalog.markdown)
  assert.equal(qa('rules', 'check', ...options).documentStatus, 'current')
})
