import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { automationCommand } from '../../src/modules/automation/index.js'

/** The documented examples are the fixtures, so the documentation cannot drift. */
function workspace(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-risk-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const document = readFileSync('docs/automacao-risco.md', 'utf8').replaceAll('\r\n', '\n')
  const [operations, model] = [...document.matchAll(/```json\n([\s\S]*?)```/gu)].map(
    (match) => match[1] ?? '',
  )
  writeFileSync(join(root, 'operacoes.json'), operations ?? '')
  writeFileSync(join(root, 'modelo.json'), model ?? '')
  return root
}

test('runs the documented plan and reuses the saved output', async (t) => {
  const root = workspace(t)
  const args = ['risk', 'plan', 'operacoes.json']
  const saved = await automationCommand(root, args)
  writeFileSync(join(root, 'anterior.json'), JSON.stringify(saved))
  const next = (await automationCommand(root, [...args, '--previous', 'anterior.json'])) as {
    operations: { id: string; reuse: string }[]
  }
  assert.deepEqual(
    next.operations.map((item) => [item.id, item.reuse]),
    [
      ['consultar-preco', 'unchanged'],
      ['criar-pedido', 'review-again'],
    ],
  )
})

test('runs the documented pairwise model', async (t) => {
  const result = (await automationCommand(workspace(t), ['risk', 'pairwise', 'modelo.json'])) as {
    complete: boolean
    pairs: { infeasible: number }
  }
  assert.equal(result.complete, true)
  assert.equal(result.pairs.infeasible, 1)
})

test('rejects wrong usage and repeated JSON fields', async (t) => {
  const root = workspace(t)
  await assert.rejects(automationCommand(root, ['risk', 'plan']), /Expected automation risk/u)
  await assert.rejects(
    automationCommand(root, ['risk', 'pairwise', 'modelo.json', '--previous', 'x']),
    /Expected automation risk/u,
  )
  writeFileSync(join(root, 'twice.json'), '{"schema":1,"schema":1}')
  await assert.rejects(automationCommand(root, ['risk', 'plan', 'twice.json']), /Repeated/u)
})
