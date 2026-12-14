import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { main } from '../../src/cli.js'
import { digest, save, withRun } from '../../src/core/store.js'
import type { IntelligenceResultMap } from '../../src/modules/intelligence.js'
import { experiment } from '../../src/modules/investigation.js'
import { present } from '../support/fixtures.js'

function workspace(t: TestContext, extra: Record<string, unknown> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'qa-preservation-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  save(join(root, 'mission.json'), {
    mode: 'explore',
    environment: 'lab',
    authorized: true,
    url: 'http://127.0.0.1:3211',
    prompt: 'Check invoice fees',
    ...extra,
  })
  return root
}

const plan = {
  hypothesis: 'One fee applies per invoice',
  expected: '1',
  alternative: 'Two separate invoices',
  source: 'Invoice guide',
  steps: [
    { action: 'text', target: '#fees', saveAs: 'fees' },
    { action: 'assert', actual: { ref: 'fees' }, operator: 'equals', expected: '1' },
  ],
}

function recordFailure(root: string) {
  return withRun(root, 'run', (ctx) =>
    experiment(ctx, plan, async () => ({
      status: 'failed',
      observations: [{ step: 1, action: 'text', saveAs: 'fees', value: '2' }],
      error: { step: 2, action: 'assert', operator: 'equals', actual: '2', expected: '1' },
    })),
  )
}

test('truncated command JSON cannot reserve a run or replace prior evidence', async (t) => {
  const root = workspace(t)
  await recordFailure(root)
  const before = await main(root, ['status'])
  const file = join(root, 'input.json')
  writeFileSync(file, '{"steps":[')
  await assert.rejects(main(root, ['run', file]), SyntaxError)
  const after = await main(root, ['status'])
  assert.deepEqual(after.runs, before.runs)
  assert.deepEqual(after.hypotheses, before.hypotheses)
  assert.equal(existsSync(join(root, '.qa', 'E2')), false)
  assert.deepEqual(
    after.events.slice(before.events.length).map(({ command, status }) => [command, status]),
    [
      ['run', 'error'],
      ['status', 'ok'],
    ],
  )
  assert.deepEqual(await main(root, ['evidence', 'E1', 'plan']), plan)
  assert.equal((await recordFailure(root)).id, 'E2')
})

test('truncated session JSON stays intact until an operator restores the saved copy', async (t) => {
  const root = workspace(t)
  await recordFailure(root)
  const before = await main(root, ['status'])
  const file = join(root, '.qa', 'state.json')
  const original = readFileSync(file)
  const truncated = original.subarray(0, Math.floor(original.length / 2))
  writeFileSync(file, truncated)
  await assert.rejects(main(root, ['status']), SyntaxError)
  assert.deepEqual(readFileSync(file), truncated)
  assert.equal(existsSync(join(root, '.qa', 'lock')), false)
  const attempts = readFileSync(join(root, '.qa', 'attempts.jsonl'), 'utf8')
  const last: unknown = JSON.parse(present(attempts.trimEnd().split('\n').at(-1)))
  assert.partialDeepStrictEqual(last, { command: 'status', status: 'error' })

  writeFileSync(file, original)
  const restored = await main(root, ['status'])
  assert.equal(restored.id, before.id)
  assert.deepEqual(restored.runs, before.runs)
  assert.deepEqual(restored.events.slice(0, -1), before.events)
  assert.deepEqual(await main(root, ['evidence', 'E1', 'plan']), plan)
  assert.ok(readFileSync(join(root, '.qa', 'attempts.jsonl'), 'utf8').startsWith(attempts))
})

function reportInput(root: string) {
  const input = join(root, 'report.json')
  save(input, {
    summary: 'Fee mismatch',
    findings: [
      {
        run: 'E1',
        title: 'Duplicate fee',
        source: plan.source,
        expected: plan.expected,
        alternative: plan.alternative,
        observed: '2',
        impact: 'Incorrect total',
        steps: 'View invoice fees',
      },
    ],
    limitations: [],
    discarded: [],
  })
  return input
}

test('a missing sealed result blocks publication until its exact bytes return', async (t) => {
  const root = workspace(t)
  const dir = join(root, '.qa')
  const input = reportInput(root)
  await recordFailure(root)
  const before = await main(root, ['status'])
  const result = join(dir, 'E1', 'result.json')
  const original = readFileSync(result)
  unlinkSync(result)
  await assert.rejects(main(root, ['evidence', 'E1']), { code: 'ENOENT' })
  await assert.rejects(main(root, ['close', input]), { code: 'ENOENT' })
  assert.equal(existsSync(result), false)
  writeFileSync(result, Buffer.concat([original, Buffer.from(' ')]))
  await assert.rejects(main(root, ['close', input]), /Evidência alterada/)
  const incomplete = await main(root, ['status'])
  assert.deepEqual(incomplete.runs, before.runs)
  assert.equal(incomplete.closed, undefined)
  assert.equal(incomplete.reportHash, undefined)
  for (const name of ['report.json', 'report.html', 'F1.html']) {
    assert.equal(existsSync(join(dir, name)), false)
  }
  writeFileSync(result, original)
  const report = await main(root, ['close', input])
  assert.equal(report.findings, 1)
  assert.equal(report.executions, 1)
  assert.equal(
    (await main(root, ['status'])).reportHash,
    digest(readFileSync(join(dir, 'report.json'))),
  )
})

test('an abrupt process exit leaves a recoverable lock and a single non-replayable reservation', async (t) => {
  const root = workspace(t)
  const dir = join(root, '.qa')
  const store = new URL('../../dist/core/store.js', import.meta.url)
  const investigation = new URL('../../dist/modules/investigation.js', import.meta.url)
  const child = `
    import { withRun } from ${JSON.stringify(store.href)}
    import { experiment } from ${JSON.stringify(investigation.href)}
    await withRun(process.cwd(), 'run', (ctx) =>
      experiment(ctx, ${JSON.stringify(plan)}, async () => process.exit(77)),
    )
  `
  const stop = spawnSync(process.execPath, ['--input-type=module', '-e', child], {
    cwd: root,
    timeout: 10000,
    windowsHide: true,
    encoding: 'utf8',
  })
  assert.equal(stop.status, 77, stop.error?.message ?? stop.stderr)
  assert.ok(existsSync(join(dir, 'lock')))
  const state = await main(root, ['status'])
  assert.equal(existsSync(join(dir, 'lock')), false)
  assert.equal(state.runs.length, 1)
  const reservation = present(state.runs[0])
  assert.equal(reservation.id, 'E1')
  assert.equal(reservation.status, 'interrupted')
  assert.equal(reservation.resultHash, undefined)
  await assert.rejects(main(root, ['replay', 'E1']), /incompleto/)
  assert.equal((await recordFailure(root)).id, 'E2')
  assert.deepEqual((await main(root, ['status'])).runs[0], reservation)
  assert.deepEqual(await main(root, ['evidence', 'E1', 'plan']), plan)
  assert.equal(existsSync(join(dir, 'E1', 'result.json')), false)
})

test('restoring an incomplete document reopens the conflict with both original sources', async (t) => {
  const common = { subject: 'Fees', scope: 'Invoice', line: 2 }
  const first = '# Guide\nOne fee per invoice\n'
  const second = '# Contract\nTwo fees per invoice\n'
  const root = workspace(t, {
    documents: ['guide.md', 'contract.md'],
    rules: [
      { ...common, source: 'guide.md', statement: 'One fee per invoice', value: 'one' },
      { ...common, source: 'contract.md', statement: 'Two fees per invoice', value: 'two' },
    ],
  })
  const graph = () => main<IntelligenceResultMap['graph']>(root, ['graph'])
  writeFileSync(join(root, 'guide.md'), first)
  const contract = join(root, 'contract.md')
  writeFileSync(contract, second)
  const original = await graph()
  const conflict = present(original.contradictions[0])
  assert.equal(conflict.status, 'open')
  assert.deepEqual(
    conflict.alternatives.map(({ value, provenance }) => [
      value,
      provenance.source,
      provenance.line,
      provenance.sourceHash,
    ]),
    [
      ['one', 'guide.md', 2, digest(first)],
      ['two', 'contract.md', 2, digest(second)],
    ],
  )

  writeFileSync(contract, '# Contract\n')
  const partial = await graph()
  assert.notEqual(partial.revision, original.revision)
  assert.ok(partial.gaps.some(({ code }) => code === 'rule-invalid'))
  assert.deepEqual(partial.contradictions, [])
  assert.deepEqual(
    partial.nodes.filter(({ kind }) => kind === 'rule').map(({ value }) => value),
    ['one'],
  )
  writeFileSync(contract, second)
  const restored = await graph()
  assert.equal(restored.revision, original.revision)
  assert.deepEqual(restored.contradictions, [conflict])
  assert.ok(!restored.gaps.some(({ code }) => code === 'rule-invalid'))
})
