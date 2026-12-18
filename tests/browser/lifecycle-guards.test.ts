import assert from 'node:assert/strict'
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'

import { digest, read, save } from '../../src/core/store.js'
import type { RunContext } from '../../src/core/types.js'
import { lifecycle } from '../../src/modules/lifecycle.js'
import { suite } from '../../src/modules/suite.js'
import { field, record, stringValue } from '../support/fixtures.js'
import { fixedProject } from '../support/lifecycle-recheck.js'

const central = {
  action: 'assert',
  actual: { target: '#status' },
  operator: 'equals',
  expected: 'Salvo',
}
const guarded = [
  { action: 'click', target: '#prepare' },
  { action: 'wait', target: '#ready[data-loaded]' },
  { action: 'assert', actual: { target: '#ready' }, operator: 'equals', expected: 'Pronto' },
  { action: 'reload' },
  central,
]
/** Same preparation and central assertion, with the sealed `#ready` guard replaced by a wait. */
const unguarded = [
  { action: 'click', target: '#prepare' },
  { action: 'wait', target: '#ready[data-loaded]' },
  { action: 'reload' },
  central,
]
const details = {
  title: 'Mostra o estado salvo ao reabrir',
  reviewer: 'Revisora sintética',
  rationale: 'A comparação mede o estado do mesmo registro depois de preparar a massa',
  fixture: 'Criar um registro sintético por execução',
  synthetic: true,
}

function bugFile(ctx: RunContext): string {
  return join(ctx.dir, 'bugs', 'F1', 'bug.json')
}

function historyOf(bug: Record<string, unknown>): Record<string, unknown>[] {
  assert.ok(Array.isArray(bug.history), 'Expected a bug history')
  const items: unknown[] = bug.history
  return items.map((item) => record(item))
}

/** Drop the automation attempts from the bug history so a new automation can be proposed. */
function forgetAutomation(ctx: RunContext): void {
  const bug = record(read(bugFile(ctx)))
  save(bugFile(ctx), {
    ...bug,
    history: historyOf(bug).filter((entry) => entry.action !== 'automate'),
  })
}

/** Reseal the validated automation as one accepted before guards were enforced. */
function legacyAutomation(ctx: RunContext, steps: unknown[]): string {
  const bug = record(read(bugFile(ctx)))
  const entry = historyOf(bug).findLast(
    (item) => item.action === 'automate' && item.status === 'validated',
  )
  assert.ok(entry, 'Expected a validated automation')
  const receiptFile = join(dirname(bugFile(ctx)), stringValue(entry.receipt))
  const receipt = record(read(receiptFile))
  const stepsFile = join(dirname(receiptFile), 'steps.json')
  const testFile = join(ctx.root, stringValue(receipt.test))
  const current = readFileSync(testFile, 'utf8')
  const source = current.replace(
    JSON.stringify(read(stepsFile), null, 2),
    JSON.stringify(steps, null, 2),
  )
  assert.notEqual(source, current, 'Expected the generated test to embed its steps')
  writeFileSync(testFile, source)
  save(stepsFile, steps)
  save(receiptFile, {
    ...receipt,
    stepsHash: digest(readFileSync(stepsFile)),
    testHash: digest(source),
  })
  entry.receiptHash = digest(readFileSync(receiptFile))
  save(bugFile(ctx), bug)
  return testFile
}

test('rejects an automation that drops a sealed guard although both versions agree on the central assertion', async (t) => {
  const { ctx } = await fixedProject(t)
  forgetAutomation(ctx)
  const output = 'qa-regressions/f1-guarded.test.mjs'

  const dropped = await lifecycle(ctx, 'automate', 'F1', { ...details, output, steps: unguarded })
  assert.equal(field(dropped, 'status'), 'validation-failed', JSON.stringify(dropped))
  assert.deepEqual(field(dropped, 'missingGuards'), [1])
  assert.equal(field(field(field(dropped, 'validation'), 'baseline'), 'failedStep'), 4)
  assert.equal(field(field(field(dropped, 'validation'), 'fixed'), 'status'), 'passed')
  assert.equal(existsSync(join(ctx.root, output)), false)

  const kept = await lifecycle(ctx, 'automate', 'F1', { ...details, output, steps: guarded })
  assert.equal(field(kept, 'status'), 'validated', JSON.stringify(kept))
  assert.deepEqual(field(kept, 'guards'), [{ original: 1, regression: 5 }])
  assert.equal(field(kept, 'testHash'), digest(readFileSync(join(ctx.root, output))))
})

test('neither returns nor restores a validated automation that dropped the sealed guards', async (t) => {
  const { ctx } = await fixedProject(t)
  const file = legacyAutomation(ctx, unguarded)
  assert.deepEqual((await suite(ctx)).selection, [])
  await assert.rejects(suite(ctx, { findings: ['F1'] }), /regressão indisponível/)
  const legacy = readFileSync(file)
  const input = { ...details, steps: guarded }

  await assert.rejects(lifecycle(ctx, 'automate', 'F1', input), /omits behavioral guard/)
  assert.deepEqual(readFileSync(file), legacy)

  unlinkSync(file)
  const restored = await lifecycle(ctx, 'automate', 'F1', { ...details, steps: unguarded })
  assert.equal(field(restored, 'status'), 'validation-failed', JSON.stringify(restored))
  assert.deepEqual(field(restored, 'missingGuards'), [1])
  assert.equal(existsSync(file), false)

  const replaced = await lifecycle(ctx, 'automate', 'F1', input)
  assert.equal(field(replaced, 'status'), 'validated', JSON.stringify(replaced))
  assert.deepEqual(
    (await suite(ctx)).selection.map((item) => item.id),
    ['F1'],
  )
  assert.equal(field(replaced, 'testHash'), digest(readFileSync(file)))
  unlinkSync(file)
  const again = await lifecycle(ctx, 'automate', 'F1', input)
  assert.equal(field(again, 'finished'), field(replaced, 'finished'))
  assert.equal(field(replaced, 'testHash'), digest(readFileSync(file)))
})
