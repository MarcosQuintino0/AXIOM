import assert from 'node:assert/strict'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'

import MarkdownIt from 'markdown-it'

import { rulesCommand } from '../../src/modules/automation/rules/index.js'
import type { runRules } from '../../src/modules/automation/rules/run.js'

type Report = Awaited<ReturnType<typeof runRules>>

const SPEC = 'tests/orders/cancel.spec.ts'
const PLAYWRIGHT = "import { test } from '@playwright/test'\n"
const ARGS = ['render', '--project', '.', '--profile', 'playwright', '--manifest']

function rule(code: string, cases: string[] = [], extra: object = {}) {
  return {
    code,
    description: 'Behaviour of ' + code,
    source: { title: 'Contract', revision: '3' },
    cases: cases.map((id) => ({ id, spec: SPEC })),
    ...extra,
  }
}

function catalog(rules: object[], extra: object = {}) {
  return { schema: 1, title: 'Regras', document: 'docs/REGRAS.md', rules, ...extra }
}

function tree(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) return [path + '/', ...tree(path)]
    return [path + ':' + readFileSync(path, 'base64')]
  })
}

function setup(context: TestContext) {
  const base = mkdtempSync(join(tmpdir(), 'qa-rules-'))
  context.after(() => rmSync(base, { recursive: true, force: true }))
  const save = (name: string, text: string | Uint8Array) => {
    const file = join(base, name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text)
  }
  save(SPEC, PLAYWRIGHT + "test('Releases stock [ORD-1-STOCK]', () => {})")
  const run = async (manifest: object, operation = 'render', ...extra: string[]) => {
    save('docs/rules.json', JSON.stringify(manifest))
    const args = [operation, ...ARGS.slice(1), 'docs/rules.json', ...extra]
    return (await rulesCommand(base, args)) as Report
  }
  return { base, save, run }
}

function codes(report: Report, severity?: string) {
  return report.findings
    .filter((item) => !severity || item.severity === severity)
    .map((item) => item.code)
}

function parsed(markdown: string) {
  const tokens = new MarkdownIt({ html: true, linkify: true }).parse(markdown, {})
  return tokens.flatMap((token) => [token, ...(token.children ?? [])])
}

function links(markdown: string) {
  return parsed(markdown)
    .filter((token) => token.type === 'link_open')
    .map((token) => String(token.attrGet('href')))
}

test('maps located cases and lists every code of mixed conventions in the received order', async (context) => {
  const { save, run } = setup(context)
  save('docs/contract.md', '# Cancel\n')
  const source = { title: 'Contract', revision: '3', path: 'docs/contract.md#cancel' }
  const names = ['ORD-1', 'rn.02', 'Regra 3', 'BILLING/4']
  const report = await run(
    catalog([
      rule('ORD-1', ['ORD-1-STOCK'], { area: 'Cancel', source }),
      rule('rn.02', [], { area: 'Billing', gap: 'No closed order in the lab' }),
      rule('Regra 3'),
      rule('BILLING/4', [], { area: 'Cancel' }),
    ]),
  )
  assert.equal(report.status, 'attention')
  assert.deepEqual(report.summary, { rules: 4, mapped: 1, pending: 0, uncovered: 3, cases: 1 })
  assert.deepEqual(report.uncovered, names.slice(1))
  const rows = report.markdown.split('\n').filter((line) => line.startsWith('| ['))
  assert.deepEqual(
    rows.map((line) => line.slice(3, line.indexOf(']'))),
    names,
  )
  for (const index of names.keys()) {
    const anchor = 'regra-' + (index + 1)
    assert.ok(report.markdown.includes('<a id="' + anchor + '"></a>'))
    assert.ok(links(report.markdown).includes('#' + anchor))
  }
  assert.ok(links(report.markdown).includes('../tests/orders/cancel.spec.ts'))
  assert.ok(links(report.markdown).includes('contract.md#cancel'))
  assert.match(report.markdown, /Sem caso ligado\. Motivo: No closed order in the lab/)
  assert.match(report.markdown, /não é prova nem aceite/)
  assert.doesNotMatch(report.markdown, /coberto|aprovado|provado/i)
  const headings = report.markdown.split('\n').filter((line) => /^###+ /.test(line))
  assert.deepEqual(headings, [
    '### Cancel',
    '#### ORD-1',
    '#### BILLING/4',
    '### Billing',
    '#### rn.02',
    '### Sem área',
    '#### Regra 3',
  ])
})

test('is complete only without findings and renders the same bytes without absolute paths', async (context) => {
  const { base, run } = setup(context)
  const manifest = catalog([rule('ORD-1', ['ORD-1-STOCK'])])
  const first = await run(manifest)
  const second = await run(manifest)
  assert.equal(first.status, 'complete')
  assert.deepEqual(first.findings, [])
  assert.equal(first.markdown, second.markdown)
  assert.equal(first.markdownHash, second.markdownHash)
  assert.ok(!first.markdown.includes(base))
  assert.ok(!('documentStatus' in first))
})

test('does not link cases that are absent, differently spelled, commented, quoted or elsewhere', async (context) => {
  const { save, run } = setup(context)
  save(
    'tests/orders/other.spec.ts',
    PLAYWRIGHT +
      "// test('Commented [C-COMMENT]', () => {})\n" +
      'const text = "test(\'Quoted [C-STRING]\', () => {})"\n' +
      "test('Moved [C-MOVED]', () => {})",
  )
  const cited = ['ord-1-stock', 'C-MOVED', 'C-COMMENT', 'C-STRING']
  const report = await run(catalog([rule('ORD-1', cited)]))
  assert.equal(report.status, 'invalid')
  assert.deepEqual(codes(report, 'blocker'), [
    'case-not-found',
    'case-in-other-spec',
    'case-not-found',
    'case-not-found',
  ])
  assert.match(report.findings[1]?.message ?? '', /tests\/orders\/other\.spec\.ts/)
  assert.equal(report.summary.pending, 1)
  assert.deepEqual(links(report.markdown), ['#regra-1'])
})

test('flags repeated codes and cases, uncited and excluded cases and a stale gap reason', async (context) => {
  const { save, run } = setup(context)
  save(
    SPEC,
    PLAYWRIGHT +
      "test('Keeps stock [A]', () => {})\n" +
      "test.skip('Refunds [B]', () => {})\n" +
      "test.fixme('Notifies [C]', () => {})\n" +
      "test('Audits [D]', () => {})",
  )
  const report = await run(
    catalog([rule('r-1', ['A', 'A']), rule('R-1', ['B', 'C'], { gap: 'Old reason' })]),
  )
  assert.deepEqual(codes(report, 'blocker'), ['duplicate-code', 'duplicate-case'])
  assert.deepEqual(codes(report, 'review'), [
    'excluded-case',
    'excluded-case',
    'stale-gap',
    'uncited-case',
  ])
  assert.deepEqual(report.summary, { rules: 2, mapped: 1, pending: 1, uncovered: 0, cases: 4 })
  assert.match(report.markdown, /excluído da execução com skip ou fixme/)
})

test('leaves missing, misplaced and unrecognized specs and sources pending without links', async (context) => {
  const { save, run } = setup(context)
  save('tests/orders/helper.ts', '')
  save('e2e/outside.spec.ts', PLAYWRIGHT)
  const specs = ['tests/none.spec.ts', 'e2e/outside.spec.ts', 'tests/orders/helper.ts']
  const source = (path: string) => ({ title: 'Contract', revision: '3', path })
  const report = await run(
    catalog([
      rule('X', [], {
        cases: specs.map((spec) => ({ id: 'ORD-1-STOCK', spec })),
        source: source('docs/none.md'),
      }),
      rule('Y', ['ORD-1-STOCK'], { source: source('docs/REGRAS.md') }),
    ]),
  )
  assert.deepEqual(codes(report, 'blocker'), [
    'missing-source',
    'missing-spec',
    'spec-outside-root',
    'unrecognized-spec',
    'document-conflict',
    'missing-source',
  ])
  assert.deepEqual(links(report.markdown), [
    '#regra-1',
    '#regra-2',
    '../tests/orders/cancel.spec.ts',
    '../tests/orders/cancel.spec.ts',
  ])
})

test('reports cases excluded by an enclosing suite, inside the case or for the whole file', async (context) => {
  const { save, run } = setup(context)
  save(
    SPEC,
    PLAYWRIGHT +
      "test.describe.skip('Paused', () => { test('Refunds [A]', () => {}) })\n" +
      "test('Notifies [B]', () => { test.skip() })\n" +
      "test('Audits [C]', () => {})",
  )
  save('tests/orders/paused.spec.ts', PLAYWRIGHT + "test.fixme()\ntest('Ships [D]', () => {})")
  const paused = [{ id: 'D', spec: 'tests/orders/paused.spec.ts' }]
  const report = await run(
    catalog([rule('R-1', ['A', 'B', 'C']), rule('R-2', [], { cases: paused })]),
  )
  assert.deepEqual(codes(report), ['excluded-case', 'excluded-case', 'excluded-case'])
  const excluded = report.findings.map((item) => item.message).join('\n')
  assert.doesNotMatch(excluded, /\bC\b/)
})

test('keeps Cypress cases without an implementation pending in the catalog', async (context) => {
  const { base, save } = setup(context)
  const spec = 'cypress/e2e/estoque.cy.ts'
  save(spec, "it('Deve devolver o saldo [EST-02]')")
  save(
    'docs/rules.json',
    JSON.stringify(catalog([rule('E-04', [], { cases: [{ id: 'EST-02', spec }] })])),
  )
  const args = ['render', '--project', '.', '--profile', 'cypress', '--manifest', 'docs/rules.json']
  const report = (await rulesCommand(base, args)) as Report
  assert.deepEqual(codes(report), ['excluded-case'])
  assert.match(report.markdown, /caso Cypress pendente ou desativado/)
  assert.equal(report.summary.pending, 1)
  assert.equal(report.summary.mapped, 0)
})

test('reports syntax errors even when the broken spec has no references', async (context) => {
  const { save, run } = setup(context)
  save('tests/orders/broken.spec.ts', PLAYWRIGHT + "test('Should cancel [ORD-2]', () => {")
  const report = await run(catalog([rule('E-04', ['ORD-1-STOCK'])]))
  assert.deepEqual(codes(report, 'blocker'), ['invalid-spec-syntax'])
  assert.notEqual(report.status, 'complete')
})

test('explains the privacy filter without reflecting private spec paths', async (context) => {
  const { run } = setup(context)
  const cases = [{ id: 'A', spec: 'tests/token-expirado.spec.ts' }]
  await assert.rejects(run(catalog([rule('X', [], { cases })])), (error: Error) => {
    assert.match(error.message, /without private names/)
    assert.doesNotMatch(error.message, /token-expirado/)
    return true
  })
})

test('rejects unsafe paths, unknown fields, wrong types and repeated JSON keys', async (context) => {
  const { save, run, base } = setup(context)
  const unsafe = [
    '../out.ts',
    '/opt/x.ts',
    '\\\\host\\share\\x.ts',
    'C:/x.ts',
    'https://x.test/a.ts',
    'file:a.ts',
    'tests/a\u0001.ts',
  ]
  for (const path of unsafe) {
    const cases = [{ id: 'A', spec: path }]
    await assert.rejects(run(catalog([rule('X', [], { cases })])), /spec must be/)
    const source = { title: 'T', revision: '1', path }
    await assert.rejects(run(catalog([rule('X', [], { source })])), /path must be/)
  }
  for (const document of ['REGRAS.md', 'docs/rules.json', 'docs/../REGRAS.md'])
    await assert.rejects(run(catalog([rule('X')], { document })), /manifest\.document/)
  await assert.rejects(run(catalog([rule('X')], { schema: 2 })), /schema must be 1/)
  await assert.rejects(run(catalog([rule('X')], { note: 'x' })), /unknown field: note/)
  await assert.rejects(run(catalog([rule('X', [], { cases: 'A' })])), /cases must be a list/)
  await assert.rejects(run(catalog([rule('X', [], { description: 'a\nb' })])), /single line/)
  await assert.rejects(run(catalog([])), /at least one rule/)
  save('docs/twice.json', '{"schema":1,"schema":1}')
  await assert.rejects(rulesCommand(base, [...ARGS, 'docs/twice.json']), /Repeated/)
  await assert.rejects(rulesCommand(base, [...ARGS, '../rules.json']), /relative source path/)
  await assert.rejects(rulesCommand(base, [...ARGS, 'x.json', '--out', 'y']), /Expected rules/)
})

test('refuses linked directories for specs, sources, documents and manifests', async (context) => {
  const { base, save, run } = setup(context)
  save('docs/keep.md', '')
  save('elsewhere/x.spec.ts', PLAYWRIGHT + "test('Out [OUT]', () => {})")
  save('elsewhere/rules.json', JSON.stringify(catalog([rule('X')])))
  // Junctions do not require elevation on Windows.
  symlinkSync(join(base, 'elsewhere'), join(base, 'tests', 'linked'), 'junction')
  symlinkSync(join(base, 'elsewhere'), join(base, 'docs', 'linked'), 'junction')
  const manifest = catalog(
    [
      rule('X', [], {
        cases: [{ id: 'OUT', spec: 'tests/linked/x.spec.ts' }],
        source: { title: 'T', revision: '1', path: 'docs/linked/x.spec.ts' },
      }),
    ],
    { document: 'docs/linked/REGRAS.md' },
  )
  const report = await run(manifest, 'check')
  assert.equal(report.status, 'invalid')
  assert.equal(report.documentStatus, 'outdated')
  for (const code of ['linked-entry', 'linked-path', 'document-unreadable'])
    assert.ok(codes(report, 'blocker').includes(code), code)
  assert.equal(codes(report).filter((code) => code === 'linked-path').length, 3)
  assert.deepEqual(links(report.markdown), ['#regra-1'])
  await assert.rejects(rulesCommand(base, [...ARGS, 'docs/linked/rules.json']), /symbolic-link/)
})

test('keeps manifest text inert: no injected links, HTML, rows or emphasis', async (context) => {
  const { run } = setup(context)
  const attack =
    '](http://evil.test) [x](y) <img src=z> | a | `b` **c** _d_ https://evil.test www.evil.test a@evil.test <http://e.test> \\'
  const report = await run(
    catalog(
      [
        rule(attack.slice(0, 80), ['ORD-1-STOCK'], {
          area: attack.slice(0, 120),
          description: attack,
          source: { title: attack, revision: attack.slice(0, 80) },
        }),
        rule('# x', [], { gap: attack }),
      ],
      { title: attack },
    ),
  )
  const found = links(report.markdown)
  assert.deepEqual(
    found.filter((href) => !href.startsWith('#regra-') && !href.startsWith('../tests/')),
    [],
  )
  const tokens = parsed(report.markdown)
  const html = tokens
    .filter((token) => token.type.startsWith('html'))
    .map((token) => token.content.trim())
  assert.ok(html.every((tag) => /^(?:<!--[^<]*-->|<a id="regra-\d+">|<\/a>)+$/.test(tag)))
  assert.equal(tokens.filter((token) => token.type === 'tr_open').length, 3)
  assert.equal(tokens.filter((token) => token.type === 'td_open').length, 8)
  assert.ok(!tokens.some((token) => ['em_open', 'strong_open', 'code_inline'].includes(token.type)))
})

test('encodes link paths relative to a nested document', async (context) => {
  const { save, run } = setup(context)
  const spec = 'tests/orders/(a) b#[1].spec.ts'
  save(spec, PLAYWRIGHT + "test('Encodes [E-1]', () => {})")
  const cases = [{ id: 'E-1', spec }]
  const report = await run(catalog([rule('E', [], { cases })], { document: 'docs/a/b/R.md' }))
  assert.ok(report.markdown.includes('](../../../tests/orders/%28a%29%20b%23%5B1%5D.spec.ts)'))
})

test('compares the saved document ignoring CRLF and BOM and never writes to the project', async (context) => {
  const { base, save, run } = setup(context)
  const manifest = catalog([rule('ORD-1', ['ORD-1-STOCK'])])
  const missing = await run(manifest, 'check')
  assert.equal(missing.documentStatus, 'missing')
  assert.deepEqual(codes(missing, 'blocker'), ['document-missing'])
  save('docs/REGRAS.md', '\uFEFF' + missing.markdown.replaceAll('\n', '\r\n'))
  const before = tree(base)
  const current = await run(manifest, 'check')
  await run(manifest)
  assert.deepEqual(tree(base), before)
  assert.equal(current.documentStatus, 'current')
  assert.equal(current.status, 'complete')
  save('docs/REGRAS.md', 'PRIVATE-DIVERGENCE\n')
  const outdated = await run(manifest, 'check')
  assert.equal(outdated.documentStatus, 'outdated')
  assert.deepEqual(codes(outdated), ['document-outdated'])
  assert.ok(!JSON.stringify(outdated).includes('PRIVATE-DIVERGENCE'))
  save('docs/REGRAS.md', new Uint8Array([0xff, 0xfe, 0x00]))
  const unreadable = await run(manifest, 'check')
  assert.deepEqual(codes(unreadable), ['document-unreadable'])
})

test('honours the selected spec root and keeps inventory problems visible', async (context) => {
  const { run } = setup(context)
  const manifest = catalog([rule('ORD-1', ['ORD-1-STOCK'])])
  const report = await run(manifest, 'render', '--spec-root', 'absent')
  assert.equal(report.status, 'invalid')
  assert.deepEqual(codes(report), ['missing-spec-root', 'spec-outside-root'])
})
