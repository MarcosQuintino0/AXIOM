import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'

import type { runCatalog } from '../../src/modules/automation/rules/catalog-run.js'
import { rulesCommand } from '../../src/modules/automation/rules/index.js'

type Report = Awaited<ReturnType<typeof runCatalog>>

test('the documented schema 2 example renders the documented page lines', async (context) => {
  const base = mkdtempSync(join(tmpdir(), 'qa-rules-v2-doc-'))
  context.after(() => rmSync(base, { recursive: true, force: true }))
  const save = (name: string, text: string) => {
    mkdirSync(dirname(join(base, name)), { recursive: true })
    writeFileSync(join(base, name), text)
  }
  const guide = readFileSync(resolve('docs/automacao-regras.md'), 'utf8').replaceAll('\r\n', '\n')
  const section = guide.slice(guide.indexOf('`schema: 2`\n'))
  const blocks = (language: string) =>
    [...section.matchAll(new RegExp('```' + language + '\\n([\\s\\S]*?)```', 'g'))].map(
      (match) => match[1] ?? '',
    )
  save('docs/regras.json', blocks('json')[0] ?? '')
  save('docs/contrato.md', '# Total\n')
  save(
    'tests/precos/arredondar.spec.ts',
    "import { test } from '@playwright/test'\ntest('Sobe [P-04-MEIO]', () => {})",
  )
  const args = ['render', '--project', '.', '--profile', 'playwright']
  const report = (await rulesCommand(base, [...args, '--manifest', 'docs/regras.json'])) as Report
  assert.equal(report.status, 'complete', JSON.stringify(report.findings))
  blocks('markdown').forEach((excerpt, index) => {
    const lines = (report.outputs[index]?.content ?? '').split('\n')
    for (const line of excerpt.split('\n').filter(Boolean)) assert.ok(lines.includes(line), line)
  })
  assert.equal(blocks('markdown').length, 2)
})
