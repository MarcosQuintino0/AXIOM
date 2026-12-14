import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { main } from '../../src/cli.js'
import { save, withRun } from '../../src/core/store.js'
import { close, experiment, policy } from '../../src/modules/investigation.js'
import { html } from '../../src/modules/report.js'
import { stringValue } from '../support/fixtures.js'
const m = {
  authorized: true,
  environment: 'lab',
  url: 'http://127.0.0.1:3211',
  mode: 'explore',
  prompt: '<script>',
  budget: { maxRuns: 2 },
}
const plan = {
  expected: 'A',
  hypothesis: 'B',
  alternative: 'D',
  source: 'E',
  steps: [{ action: 'snapshot' }],
}
const f = {
  ...plan,
  title: 'F',
  steps: '1. click',
  observed: 'G',
  impact: 'H',
  run: 'E1',
  replay: 'E2',
}
const report = { summary: 'test', limitations: [], discarded: [], findings: [f] }
function folder(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  save(join(root, 'mission.json'), m)
  return root
}
test('reads only within the mission scope, returns line numbers and removes secrets', async (t) => {
  const root = folder(t)
  save(join(root, 'mission.json'), { ...m, documents: ['guide.md', '../outside'] })
  writeFileSync(join(root, 'guide.md'), 'skip\ntoken=abcde\n' + 'x\n'.repeat(300))
  const data = await main(root, ['read', 'guide.md', '2'])
  assert.equal(data.split('\n').length, 120)
  assert.match(data, /^2 token=\[REDACTED\]/)
  for (const file of ['mission.json', '../outside', '.qa/state.json'])
    await assert.rejects(main(root, ['read', file]), /fora da missão/)
})
test('a replay must reproduce the same step and values even when both runs fail', async (t) => {
  for (const changed of [
    { step: 3 },
    { actual: 'outro' },
    { operator: 'contains' },
    { expected: 'mudou' },
  ]) {
    const root = folder(t)
    const assertion = {
      action: 'assert',
      actual: { target: 'output' },
      operator: 'equals',
      expected: 'A',
    }
    const run = (input: Record<string, unknown>, overrides: Record<string, unknown> = {}) =>
      withRun(root, 'run', (ctx) =>
        experiment(ctx, input, async () => ({
          status: 'failed',
          observations: [{ step: 1, action: 'snapshot', value: { aria: 'G' } }],
          error: {
            step: 2,
            action: 'assert',
            actual: 'G',
            operator: 'equals',
            expected: 'A',
            ...overrides,
          },
        })),
      )
    await run({ ...plan, steps: [...plan.steps, assertion, assertion] })
    await run({ replay: 'E1' }, changed)
    await assert.rejects(
      withRun(root, 'close', (ctx) => close(ctx, report)),
      /outro passo ou com outro valor/,
    )
    const reportWithCaveat = await withRun(root, 'close', (ctx) =>
      close(ctx, {
        ...report,
        findings: [{ ...f, replay: undefined }],
        limitations: ['Repetição divergente'],
      }),
    )
    assert.equal(reportWithCaveat.findings[0]?.state, 'divergência observada')
    assert.match(
      stringValue(reportWithCaveat.limitations.at(-1)),
      /E2 não confirmou a mesma falha de E1/,
    )
  }
})
test('rejects production and external targets', () => {
  for (const override of [
    { authorized: false },
    { url: 'https://example.com' },
    { environment: 'prd' },
    { url: 'file:///x' },
    { mode: null },
  ]) {
    assert.throws(() => policy({ ...m, ...override } as Parameters<typeof policy>[0]))
  }
})
test('resumes, reproduces, enforces the budget and closes without injecting HTML into the title', async (t) => {
  const root = folder(t)
  const run = (input: Record<string, unknown>) =>
    withRun(root, 'run', (ctx) =>
      experiment(ctx, input, async () => ({
        status: 'failed',
        observations: [{ step: 1, action: 'snapshot', value: { aria: 'G' } }],
        error: { step: 2, action: 'assert', operator: 'equals', actual: 'G', expected: 'A' },
      })),
    )
  await run({
    ...plan,
    steps: [
      ...plan.steps,
      { action: 'assert', actual: { target: 'output' }, operator: 'equals', expected: 'A' },
    ],
  })
  await run({ replay: 'E1' })
  await assert.rejects(run(plan), /orçamento/)
  const r = await withRun(root, 'close', (ctx) => close(ctx, report))
  assert.equal(r.findings.length, 1)
  assert.ok(!html(r).includes('<script>'))
  await assert.rejects(
    withRun(root, 'close', (ctx) => close(ctx, report)),
    /encerrada/,
  )
})
test('rejects fabricated records, execution errors and later alterations', async (t) => {
  const root = folder(t),
    end = () =>
      withRun(root, 'close', (ctx) =>
        close(ctx, { ...report, findings: [{ ...f, replay: undefined }] }),
      )
  await assert.rejects(end(), /execução/)
  await withRun(root, 'run', (ctx) => experiment(ctx, plan, async () => ({ status: 'passed' })))
  writeFileSync(join(root, '.qa/E1/result.json'), '{}')
  await assert.rejects(end(), /alterada/)
  save(join(root, 'mission.json'), { ...m, prompt: 'outra' })
  await assert.rejects(end(), /mudou/)
})
test('an execution error cannot support a finding', async (t) => {
  const root = folder(t)
  await withRun(root, 'run', (ctx) =>
    experiment(ctx, plan, async () => {
      throw Error('Timeout')
    }),
  )
  await assert.rejects(
    withRun(root, 'close', (ctx) => close(ctx, report)),
    /execução/,
  )
})

test('closure requests one run ID per finding and explains where to cite controls', async (t) => {
  const root = folder(t)
  for (const run of ['E1, E2', ['E1', 'E2']]) {
    await assert.rejects(
      withRun(root, 'close', (ctx) => close(ctx, { ...report, findings: [{ ...f, run }] })),
      /findings\[0\]\.run exige um único ID.*observed/,
    )
  }
})
