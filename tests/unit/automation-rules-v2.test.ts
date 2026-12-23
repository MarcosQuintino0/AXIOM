import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'

import type { runCatalog } from '../../src/modules/automation/rules/catalog-run.js'
import { rulesCommand } from '../../src/modules/automation/rules/index.js'

type Report = Awaited<ReturnType<typeof runCatalog>>

const SPEC = 'tests/precos/arredondar.spec.ts'
const ARGS = ['--project', '.', '--profile', 'playwright', '--manifest', 'docs/regras.json']

function rule(code: string, name: string, extra: object = {}) {
  return {
    code,
    domain: 'regrasDePreco',
    name,
    description: 'Behaviour of ' + code,
    source: { title: 'Contract', revision: '3' },
    cases: [{ id: 'P-04-MEIO', spec: SPEC }],
    ...extra,
  }
}

function manifest(rules: object[], extra: object = {}) {
  return {
    schema: 2,
    title: 'Regras de preços',
    document: 'docs/REGRAS.md',
    coverage: 'docs/COBERTURA.md',
    references: 'src/compartilhado/regras.ts',
    domains: [{ key: 'regrasDePreco', title: 'Preço' }],
    rules,
    ...extra,
  }
}

function setup(context: TestContext) {
  const base = mkdtempSync(join(tmpdir(), 'qa-rules-v2-'))
  context.after(() => rmSync(base, { recursive: true, force: true }))
  const save = (name: string, text: string) => {
    mkdirSync(dirname(join(base, name)), { recursive: true })
    writeFileSync(join(base, name), text)
  }
  save(SPEC, "import { test } from '@playwright/test'\ntest('Rounds [P-04-MEIO]', () => {})")
  const run = async (input: object, operation = 'render') => {
    save('docs/regras.json', JSON.stringify(input))
    return (await rulesCommand(base, [operation, ...ARGS])) as Report
  }
  return { base, save, run }
}

const contentOf = (report: Report, kind: string) =>
  report.outputs.find((output) => output.kind === kind)?.content ?? ''

const codes = (report: Report) => report.findings.map((item) => item.severity + ':' + item.code)

test('renders rules, coverage and references with anchors derived from the code', async (context) => {
  const { run } = setup(context)
  const first = rule('P-04', 'arredondamento', {
    alias: 'PRECO_ARREDONDAMENTO',
    expected: [{ key: 'total de 10,005', value: '10.01' }],
  })
  const report = await run(manifest([first, rule('P.04', 'outro'), rule('P 04', 'maisUm')]))
  assert.equal(report.status, 'complete', JSON.stringify(report.findings))
  assert.deepEqual(
    report.outputs.map((output) => [output.kind, output.path]),
    [
      ['rules', 'docs/REGRAS.md'],
      ['coverage', 'docs/COBERTURA.md'],
      ['references', 'src/compartilhado/regras.ts'],
    ],
  )
  const page = contentOf(report, 'rules')
  const anchors = [...page.matchAll(/<a id="([^"]+)">/g)].map((match) => match[1])
  assert.equal(anchors[0], 'regra-p-04')
  assert.equal(new Set(anchors).size, 3)
  assert.equal(page.split('Behaviour of P-04').length, 2)
  assert.match(page, /### `P-04` Arredondamento/)
  assert.match(contentOf(report, 'coverage'), /\(REGRAS\.md#regra-p-04\)/)
  const source = contentOf(report, 'references')
  assert.match(source, /arredondamento: \{\n {4}codigo: 'P-04',\n {4}apelido: 'PRECO_ARRE/)
  assert.match(source, /PRECO_ARREDONDAMENTO: regrasDePreco\.arredondamento,/)
  const reordered = await run(manifest([rule('P 04', 'maisUm'), first]))
  assert.match(contentOf(reordered, 'rules'), /<a id="regra-p-04"><\/a>/)
})

test('a second declaration of the same case makes the mapping ambiguous', async (context) => {
  const { run, save } = setup(context)
  save(
    'tests/other.spec.ts',
    "import { test } from '@playwright/test'\ntest('Same [P-04-MEIO]', () => {})",
  )
  const report = await run(manifest([rule('P-04', 'arredondar')]))
  assert.ok(report.findings.some((item) => item.code === 'ambiguous-case'))
})

test('keeps long case lists on the coverage page and renders an optional title', async (context) => {
  const { run } = setup(context)
  const cases = Array.from({ length: 6 }, (_, i) => ({ id: 'P-04-' + i, spec: SPEC }))
  const item = rule('P-04', 'arredondar', { title: 'Preço após desconto', cases })
  const report = await run(manifest([item]))
  const page = contentOf(report, 'rules')
  assert.match(page, /Preço após desconto/)
  assert.match(page, /6 casos vinculados\]\(COBERTURA\.md#regra-p-04\)/)
  assert.doesNotMatch(page, /P-04-5/)
  const coverage = contentOf(report, 'coverage')
  assert.match(coverage, /<a id="regra-p-04"><\/a>/)
  for (const { id } of cases) assert.ok(coverage.includes(id))
})

test('keeps the type of an expected value and flags divergences and open questions', async (context) => {
  const { run } = setup(context)
  const expected = (value: unknown) => ({ expected: [{ key: 'total', value }] })
  const report = await run(
    manifest([
      rule('A', 'primeira', expected(10)),
      rule('B', 'segunda', { ...expected('10'), pending: 'Which rounding applies?' }),
      rule('C', 'terceira', {
        expected: [
          { key: 'taxa', value: null },
          { key: 'taxa', value: false },
        ],
      }),
    ]),
  )
  assert.deepEqual(codes(report), [
    'review:divergent-expectation',
    'blocker:divergent-expectation',
    'review:pending-rule',
  ])
  assert.match(contentOf(report, 'rules'), /total: "10"/)
  assert.match(contentOf(report, 'coverage'), /## Pendências\n\n- \[`B`\]/)
})

test('rejects unsafe identifiers, repeated names and misplaced files', async (context) => {
  const { run } = setup(context)
  const one = rule('A', 'primeira', { alias: 'UM' })
  const invalid: [object, RegExp][] = [
    [manifest([rule('A', '__proto__')]), /name must be a camelCase/],
    [manifest([rule('A', 'constructor')]), /name must be a camelCase/],
    [manifest([rule('A', 'default')]), /name must be a camelCase/],
    [manifest([rule('A', 'x', { alias: 'lower' })]), /UPPER_SNAKE/],
    [manifest([rule('A', 'x', { domain: 'outro' })]), /not declared/],
    [manifest([one, rule('a', 'segunda')]), /code is repeated/],
    [manifest([one, rule('B', 'Primeira'.toLowerCase())]), /name is repeated/],
    [manifest([one, rule('B', 'segunda', { alias: 'UM' })]), /alias is repeated/],
    [manifest([one], { coverage: 'docs/regras.MD' }), /coverage must be a \.md|different files/],
    [manifest([one], { coverage: 'docs/regras.md' }), /different files/],
    [manifest([one], { references: 'tests/x.ts' }), /references must be/],
    [manifest([rule('A', 'x', { expected: [{ key: 'k', value: [] }] })]), /value must be/],
    [manifest([rule('A', 'x', { description: 'a\u2028b' })]), /single line/],
  ]
  for (const [input, message] of invalid) await assert.rejects(run(input), message)
})

test('refuses generated files that collide with sources or specs', async (context) => {
  const { save, run } = setup(context)
  save('src/compartilhado/regras.ts', '')
  const source = { title: 'Contract', revision: '3', path: 'src/compartilhado/Regras.ts' }
  const report = await run(manifest([rule('A', 'primeira', { source })]))
  assert.ok(codes(report).includes('blocker:document-conflict'))
})

test('compares every saved output and ignores CRLF and BOM', async (context) => {
  const { save, run } = setup(context)
  const input = manifest([rule('P-04', 'arredondamento')])
  const missing = await run(input, 'check')
  assert.deepEqual(
    missing.outputs.map((output) => output.status),
    ['missing', 'missing', 'missing'],
  )
  for (const output of missing.outputs)
    save(output.path, '\uFEFF' + output.content.replaceAll('\n', '\r\n'))
  assert.equal((await run(input, 'check')).status, 'complete')
  save('docs/COBERTURA.md', 'changed\n')
  const outdated = await run(input, 'check')
  assert.deepEqual(
    outdated.outputs.map((output) => output.status),
    ['current', 'outdated', 'current'],
  )
  assert.deepEqual(
    outdated.findings.map((item) => [item.code, item.file]),
    [['document-outdated', 'docs/COBERTURA.md']],
  )
})
