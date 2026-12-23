import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'

import { format } from 'prettier'

import type { runCatalog } from '../../src/modules/automation/rules/catalog-run.js'
import { rulesCommand } from '../../src/modules/automation/rules/index.js'

type Report = Awaited<ReturnType<typeof runCatalog>>

const ATTACK = 'a\' "b" `c` */ ${process.exit(1)} </script> \\'

test('generated references compile strictly, stay literal and are already formatted', async (context) => {
  const base = mkdtempSync(join(tmpdir(), 'qa-rules-v2-ts-'))
  context.after(() => rmSync(base, { recursive: true, force: true }))
  const save = (name: string, text: string) => {
    mkdirSync(dirname(join(base, name)), { recursive: true })
    writeFileSync(join(base, name), text)
  }
  const source = { title: 'Contract', revision: '3' }
  const rules = Array.from({ length: 12 }, (_, index) => ({
    code: 'PRECO-' + index,
    domain: 'regrasDePreco',
    name: 'regra' + index,
    alias: 'PRECO_REGRA_' + index,
    description: index ? ATTACK.repeat(index) : "it's",
    source,
    cases: [],
  }))
  const manifest = {
    schema: 2,
    title: 'Regras',
    document: 'docs/REGRAS.md',
    coverage: 'docs/COBERTURA.md',
    references: 'src/regras.ts',
    domains: [
      { key: 'regrasDePreco', title: 'Preço' },
      { key: 'vazio', title: 'Vazio' },
    ],
    rules,
  }
  save('docs/regras.json', JSON.stringify(manifest))
  save('tests/empty.spec.ts', "import { test } from '@playwright/test'\n")
  const args = ['render', '--project', '.', '--profile', 'playwright']
  const report = (await rulesCommand(base, [...args, '--manifest', 'docs/regras.json'])) as Report
  const generated = report.outputs[2]?.content ?? ''
  const style = { parser: 'typescript', semi: false, singleQuote: true, printWidth: 100 }
  assert.equal(await format(generated, style), generated)
  save('out/regras.ts', generated)
  save(
    'out/check.ts',
    "import { REGRAS, regrasDePreco } from './regras.js'\n" +
      "const code: 'PRECO-0' = regrasDePreco.regra0.codigo\n" +
      'console.log(JSON.stringify([code, REGRAS.PRECO_REGRA_1.descricao]))\n',
  )
  save('out/package.json', '{"type":"module"}')
  const tsc = resolve('node_modules/typescript/bin/tsc')
  const flags = ['--strict', '--target', 'es2022', '--module', 'nodenext', '--types', 'node']
  const types = ['--typeRoots', resolve('node_modules/@types')]
  const files = [join(base, 'out/regras.ts'), join(base, 'out/check.ts')]
  execFileSync(process.execPath, [tsc, ...flags, ...types, ...files], { cwd: base })
  const output = execFileSync(process.execPath, [join(base, 'out/check.js')], { encoding: 'utf8' })
  assert.deepEqual(JSON.parse(output), ['PRECO-0', ATTACK])
})
