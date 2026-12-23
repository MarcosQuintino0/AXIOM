import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { checkStandards } from '../../src/modules/automation/standards/check.js'
import type { Selection } from '../../src/modules/automation/standards/model.js'

const WORKING = [
  'analise-a-v1.md',
  'docs/revisoes/análise-b-v2.md',
  'docs/Revisão-C-V3.md',
  'docs/revisao-d-v1.md',
  'docs/parecer-a-v10.md',
  'docs/crítica-b-v1.md',
  'docs/critica-b-v2.md',
  'docs/plano-c-v1.md',
  'docs/relatório-d-v1.md',
  'docs/relatorio-d-v2.md',
  'docs/a/b/HANDOFF-a-v1.md',
  'docs/review-b-v1.md',
  'docs/analysis-c-v1.md',
]

const LEGITIMATE = [
  'README.md',
  'docs/REGRAS.md',
  'docs/regras.json',
  'docs/acceptance/analise-a-v1.json',
  'docs/revisoes/revisao-do-contrato.md',
  'docs/analise-de-credito.md',
  'docs/plano-b.md',
  'docs/analise-a.md',
  'docs/api-v1.md',
  'docs/contrato-v2.md',
  'docs/analise-e-v1.md',
  'docs/analise-ab-v1.md',
  'docs/analise-a-v.md',
  'docs/analise-a-v1.md.txt',
  'docs/minha-analise-a-v1.md',
  'docs/nota-a-v1.md',
  'src/analise-a-v1.md',
]

function setup(context: TestContext) {
  const project = mkdtempSync(join(tmpdir(), 'qa-residue-'))
  context.after(() => rmSync(project, { recursive: true, force: true }))
  const save = (name: string) => {
    const file = join(project, name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, 'synthetic private prose\n')
  }
  const check = (generated: boolean) => {
    const selection: Selection = { project, profile: 'api', specRoot: 'tests', generated }
    return checkStandards(selection).findings.filter(({ code }) =>
      ['agent-working-document', 'document-scan-incomplete'].includes(code),
    )
  }
  return { project, save, check }
}

test('flags unmistakable agent working documents at the root and under docs', (context) => {
  const { save, check } = setup(context)
  for (const file of [...WORKING, ...LEGITIMATE]) save(file)
  const found = check(false)
  assert.deepEqual(found.map(({ file }) => file).sort(), [...WORKING].sort())
  for (const note of found) {
    assert.equal(note.rule, 'QA-19')
    assert.equal(note.code, 'agent-working-document')
    assert.equal(note.severity, 'review')
    assert.match(note.message, /QA area outside the suite without copying/)
    assert.doesNotMatch(note.message, /synthetic private/)
  }
})

test('blocks residue only in generated suites that have the src/suporte layout', (context) => {
  const { project, save, check } = setup(context)
  save('docs/analise-a-v1.md')
  assert.equal(check(true)[0]?.severity, 'review')
  // A regular file named src/suporte is not the layout.
  save('src/suporte')
  assert.equal(check(true)[0]?.severity, 'review')
  rmSync(join(project, 'src/suporte'))
  mkdirSync(join(project, 'src/suporte'))
  assert.equal(check(true)[0]?.severity, 'blocker')
  assert.equal(check(false)[0]?.severity, 'review')
})

test('checks the eighth directory level and reports incomplete scans beyond it', (context) => {
  const { save, check } = setup(context)
  const last = 'docs/a/b/c/d/e/f/g'
  save(last + '/analise-a-v1.md')
  assert.deepEqual(
    check(true).map(({ code }) => code),
    ['agent-working-document'],
  )
  save(last + '/h/analise-a-v2.md')
  assert.deepEqual(
    check(true).map(({ code }) => code),
    ['document-scan-incomplete', 'agent-working-document'],
  )
})

test('marks the scan incomplete for links nested inside docs without following them', (context) => {
  const { project, save, check } = setup(context)
  save('elsewhere/analise-a-v1.md')
  save('docs/contrato.md')
  symlinkSync(join(project, 'elsewhere'), join(project, 'docs/revisoes'), 'junction')
  assert.deepEqual(
    check(true).map(({ code }) => code),
    ['document-scan-incomplete'],
  )
})

test('does not follow a linked documentation directory and reports the incomplete scan', (context) => {
  const { project, save, check } = setup(context)
  save('elsewhere/analise-a-v1.md')
  symlinkSync(join(project, 'elsewhere'), join(project, 'docs'), 'junction')
  assert.deepEqual(
    check(true).map(({ code, severity }) => [code, severity]),
    [['document-scan-incomplete', 'review']],
  )
})
