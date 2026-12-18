import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  linkSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { read, save } from '../../src/core/persistence/json.js'
import { withRun } from '../../src/core/session/transaction.js'
import { digest } from '../../src/core/shared/hash.js'
import type { RunState } from '../../src/core/types.js'
import { coverageMap } from '../../src/modules/coverage.js'
import { readEvidenceTrace } from '../../src/modules/evidence-trace/index.js'
import { close, experiment } from '../../src/modules/investigation.js'
import { plan } from '../../src/modules/planning.js'
import { review } from '../../src/modules/review.js'
import { present, record } from '../support/fixtures.js'

const mission = {
  mode: 'ticket',
  authorized: true,
  environment: 'lab',
  url: 'http://127.0.0.1:3211',
  prompt: 'Check the total',
  ticket: { acceptanceCriteria: ['Total is 18'] },
}
const expectation = {
  hypothesis: 'Cart applies the discount',
  expected: 'Total 18',
  alternative: 'Promotion expired',
  source: 'Ticket item 1',
}
const input = {
  ...expectation,
  risks: ['R1'],
  steps: [
    { action: 'api', url: '/cart', saveAs: 'cart' },
    {
      action: 'assert',
      actual: { ref: 'cart', path: ['body', 'total'] },
      operator: 'equals',
      expected: 18,
    },
  ],
}
const observe = async () => ({
  status: 'failed',
  observations: [{ action: 'api', step: 1, value: { body: 'private fixture response' } }],
  error: { action: 'assert', step: 2, operator: 'equals', expected: 18, actual: 20 },
})
const conclusion = {
  summary: 'Discount missing',
  limitations: ['Synthetic data only'],
  discarded: [],
  findings: [
    {
      ...expectation,
      run: 'E1',
      replay: 'E2',
      title: 'No discount',
      steps: 'Open a cart with two items',
      impact: 'Overcharge',
      observed: 'Total 20',
    },
  ],
}
const decision = {
  finding: 'F1',
  reviewer: 'independent',
  verdict: 'confirmed',
  reproduction: 'Fresh cart, same total',
  reason: 'Rule valid today',
}
function session(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'evidence replay '))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))
  const dir = join(root, '.qa')
  const state = join(dir, 'state.json')
  save(join(root, 'mission.json'), mission)
  return { root, dir, state }
}
async function closed(t: TestContext) {
  const files = session(t)
  const { root } = files
  await withRun(root, 'plan', (ctx) => plan(ctx, {}))
  await withRun(root, 'coverage', (ctx) =>
    coverageMap(ctx, {
      decisions: [
        { subject: 'R1', action: 'prioritize', reason: 'Price affects every cart', considered: [] },
      ],
    }),
  )
  await withRun(root, 'run', (ctx) => experiment(ctx, input, observe))
  await withRun(root, 'run', (ctx) => experiment(ctx, { replay: 'E1' }, observe))
  await withRun(root, 'close', (ctx) => close(ctx, conclusion))
  await withRun(root, 'review', (ctx) => review(ctx, decision))
  return files
}

function snapshot(root: string) {
  return readdirSync(root, { withFileTypes: true, recursive: true }).map((entry) => [
    entry.name,
    entry.isFile() ? digest(readFileSync(join(entry.parentPath, entry.name))) : 'folder',
  ])
}
function cli(...args: string[]) {
  return spawnSync(process.execPath, ['--import', 'tsx', 'scripts/evidence-trace.ts', ...args], {
    encoding: 'utf8',
  })
}

test('CLI replay reads the actual sealed plan, finding and current verdict without modifying the session', async (t) => {
  const { root } = await closed(t)
  const before = snapshot(root)
  const trace = readEvidenceTrace(root)
  assert.deepEqual(trace.gaps, [])
  assert.equal(trace.firstGap, null)
  assert.equal(
    trace.decisions.find((event) => event.stage === 'decision')?.facts.reason,
    'Price affects every cart',
  )
  const times = trace.timeline.map((event) => event.at)
  assert.deepEqual(times, times.toSorted())
  assert.ok(trace.timeline.some((item) => item.ref === '.qa/E1/plan.json'))
  const proof = present(trace.evidence[0])
  assert.deepEqual(proof.version, { status: 'unknown' })
  assert.equal(proof.environment, 'lab')
  assert.equal(proof.origin, 'Ticket item 1')
  assert.equal(proof.alternative, 'Promotion expired')
  assert.equal(proof.impact, 'Overcharge')
  assert.equal(proof.observed, 'Total 20')
  assert.equal(proof.expected, 'Total 18')
  assert.deepEqual(
    proof.records.map((entry) => entry.run),
    ['E1', 'E2'],
  )
  assert.deepEqual(proof.limitations, conclusion.limitations)
  assert.deepEqual(trace.decisions.find((event) => event.stage === 'criterion')?.facts.checks, [
    'E1#2 failed',
    'E2#2 failed',
  ])
  assert.equal(
    trace.decisions.find((event) => event.stage === 'review')?.facts.verdict,
    'confirmed',
  )
  const result = cli('check', root, 'F1')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(JSON.parse(result.stdout), trace)
  assert.doesNotMatch(result.stdout, /private fixture response/)
  assert.deepEqual(snapshot(root), before)
})

test('earliest missing result precedes later broken references and cannot support a claim', async (t) => {
  const { root, dir } = await closed(t)
  rmSync(join(dir, 'E1', 'result.json'))
  writeFileSync(join(dir, 'E2', 'plan.json'), '{}')
  const trace = readEvidenceTrace(root)
  assert.deepEqual(trace.firstGap, {
    stage: 'observation',
    ref: '.qa/E1/result.json',
    code: 'missing-artifact',
  })
  assert.ok(
    trace.gaps.some(
      (entry) => entry.ref === '.qa/E2/plan.json' && entry.code === 'invalid-artifact',
    ),
  )
  assert.deepEqual(trace.evidence[0]?.records, [])
  assert.equal(cli('check', root).status, 1)
  assert.equal(cli('replay', root).status, 0)
})

test('an altered report, stale review and missing finding stay distinct', async (t) => {
  const { root, dir } = await closed(t)
  assert.equal(readEvidenceTrace(root, 'F2').firstGap?.code, 'unknown-finding')
  const file = join(dir, 'reviews.json')
  const current = read(file)
  assert.ok(Array.isArray(current))
  save(file, [...current, { ...decision, at: '2026-04-01', reportHash: 'another report' }])
  const stale = readEvidenceTrace(root)
  assert.equal(stale.firstGap?.code, 'missing-current-review')
  assert.doesNotMatch(JSON.stringify(stale), /Fresh cart/)
  writeFileSync(file, '[')
  assert.equal(readEvidenceTrace(root).firstGap?.code, 'invalid-reviews')
  writeFileSync(join(dir, 'report.json'), '{"summary":"unverified text"}')
  const damaged = readEvidenceTrace(root)
  assert.equal(damaged.firstGap?.code, 'invalid-report')
  assert.deepEqual(damaged.evidence, [])
  assert.doesNotMatch(JSON.stringify(damaged), /unverified text/)
})

test('no state initialization, invalid paths, active locks or unauthorized sessions', async (t) => {
  const { root, dir, state } = session(t)
  assert.throws(() => readEvidenceTrace(root))
  assert.equal(existsSync(dir), false)
  await withRun(root, 'plan', (ctx) => plan(ctx, {}))
  const open = readEvidenceTrace(root)
  assert.deepEqual(
    open.gaps.map((entry) => entry.code),
    ['missing-experiment', 'untested-criterion', 'missing-conclusion'],
  )
  assert.throws(() => readEvidenceTrace(root, '../F1'))
  const lock = join(dir, 'lock')
  writeFileSync(lock, '{}')
  assert.throws(() => readEvidenceTrace(root), /busy/)
  rmSync(lock)
  save(state, { ...record(read(state)), runs: [{ id: '../E1', steps: 1, status: 'passed' }] })
  assert.throws(() => readEvidenceTrace(root), /experiment ID/)
  save(join(root, 'mission.json'), { ...mission, prompt: 'Other task' })
  assert.throws(() => readEvidenceTrace(root), /does not match/)
  save(join(root, 'mission.json'), { ...mission, authorized: false })
  assert.throws(() => readEvidenceTrace(root))
  assert.equal(cli('replay', root).status, 2)
})

test('a linked artifact or altered result does not receive credit', async (t) => {
  const { root, dir } = await closed(t)
  linkSync(join(dir, 'E1', 'plan.json'), join(root, 'second-link'))
  assert.equal(readEvidenceTrace(root).firstGap?.code, 'invalid-artifact')
  rmSync(join(root, 'second-link'))
  save(join(dir, 'E1', 'result.json'), { status: 'passed' })
  const trace = readEvidenceTrace(root)
  assert.deepEqual(trace.firstGap, {
    stage: 'observation',
    ref: '.qa/E1/result.json',
    code: 'invalid-artifact',
  })
  assert.ok(trace.gaps.some((entry) => entry.code === 'replay-mismatch'))
})

test('a real disagreement with a prior attempt is visible and never reconstructed as a matching replay', async (t) => {
  const { root } = session(t)
  await withRun(root, 'plan', (ctx) => plan(ctx, {}))
  await withRun(root, 'run', (ctx) => experiment(ctx, input, observe))
  await withRun(root, 'run', (ctx) =>
    experiment(ctx, { replay: 'E1' }, async () => {
      const result = await observe()
      return { ...result, error: { ...result.error, actual: 21 } }
    }),
  )
  assert.equal(readEvidenceTrace(root).firstGap?.code, 'replay-mismatch')
})

test('the sealed report cannot silently lose a field or switch experiment references', async (t) => {
  const { root, dir, state } = await closed(t)
  const report = join(dir, 'report.json')
  const prior = read<RunState>(state)
  const value = record(read(report))
  assert.ok(Array.isArray(value.findings))
  delete record(value.findings[0]).alternative
  save(report, value)
  const changed = { ...prior, reportHash: digest(readFileSync(report)) }
  save(state, changed)
  assert.equal(readEvidenceTrace(root).firstGap?.code, 'missing-alternative')
  save(state, { ...changed, runs: prior.runs.slice(0, 1) })
  assert.equal(readEvidenceTrace(root).firstGap?.code, 'invalid-report')
})

test('an inconclusive or refuted verdict remains the reviewer decision even with complete evidence', async (t) => {
  const { root, dir } = await closed(t)
  await withRun(root, 'review', (ctx) =>
    review(ctx, { ...decision, verdict: 'refuted', reason: 'Discount already expired' }),
  )
  const trace = readEvidenceTrace(root)
  assert.deepEqual(trace.gaps, [])
  assert.deepEqual(
    trace.decisions.filter((item) => item.stage === 'review').map((item) => item.facts.verdict),
    ['confirmed', 'refuted'],
  )
  rmSync(join(dir, 'reviews.json'))
  assert.equal(readEvidenceTrace(root).firstGap?.code, 'missing-current-review')
})

test('a sealed report without findings can still demonstrate acceptance checks and a matching replay', async (t) => {
  const { root } = session(t)
  await withRun(root, 'plan', (ctx) => plan(ctx, {}))
  const pass = async () => ({ status: 'passed', observations: [{ step: 2, action: 'assert' }] })
  await withRun(root, 'run', (ctx) => experiment(ctx, input, pass))
  await withRun(root, 'run', (ctx) => experiment(ctx, { replay: 'E1' }, pass))
  await withRun(root, 'close', (ctx) =>
    close(ctx, { summary: 'Accepted', limitations: [], discarded: [], findings: [] }),
  )
  const trace = readEvidenceTrace(root)
  assert.deepEqual(trace.gaps, [])
  assert.deepEqual(trace.evidence, [])
  assert.deepEqual(trace.decisions.find((item) => item.stage === 'criterion')?.facts.checks, [
    'E1#2 passed',
    'E2#2 passed',
  ])
})

test('technical attempts, incomplete network, absent observations and absent failures do not earn criterion credit', async (t) => {
  const { root } = session(t)
  await withRun(root, 'plan', (ctx) => plan(ctx, {}))
  const attempts = [
    { status: 'error', message: 'Synthetic runner unavailable' },
    { status: 'passed', unsettledNetwork: [{ message: 'Pending request' }] },
    { status: 'passed' },
    { status: 'failed', observations: [{ step: 1, action: 'api' }] },
  ]
  for (const result of attempts)
    await withRun(root, 'run', (ctx) => experiment(ctx, input, async () => result))
  const trace = readEvidenceTrace(root)
  assert.deepEqual(
    trace.gaps.map((item) => item.code),
    [
      'technical-outcome',
      'incomplete-network',
      'missing-observation',
      'missing-failure',
      'untested-criterion',
      'missing-conclusion',
    ],
  )
  assert.deepEqual(trace.decisions.find((item) => item.stage === 'criterion')?.facts.checks, [])
})

test('a changed decision cannot be presented as the one supporting a sealed report', async (t) => {
  const { root, state } = await closed(t)
  const prior = read<RunState>(state)
  present(prior.coverage?.decisions[0]).reason = 'Another statement'
  save(state, prior)
  const trace = readEvidenceTrace(root)
  assert.equal(trace.firstGap?.code, 'invalid-report')
  assert.deepEqual(trace.evidence, [])
})

test('browser lifecycle errors preserve sealed technical evidence only at the matching stage', async (t) => {
  const { root } = session(t)
  await withRun(root, 'plan', (ctx) => plan(ctx, {}))
  for (const error of [
    { action: 'setup', step: 0 },
    { action: 'open', step: 0 },
    { action: 'final-snapshot', step: 3 },
    { action: 'open', step: 3 },
  ]) {
    await withRun(root, 'run', (ctx) =>
      experiment(ctx, input, async () => ({ status: 'error', error })),
    )
  }
  const trace = readEvidenceTrace(root)
  const outcomes = trace.decisions.filter((row) => row.stage === 'observation')
  assert.deepEqual(
    outcomes.map((row) => row.issues),
    [['technical-outcome'], ['technical-outcome'], ['technical-outcome'], ['invalid-artifact']],
  )
  assert.deepEqual(
    outcomes.map((row) => row.facts.failureStep),
    [0, 0, 3, undefined],
  )
  for (const row of outcomes.slice(0, 3)) {
    assert.equal(row.facts.status, 'error')
    assert.match(String(row.facts.hash), /^[a-f0-9]{64}$/)
    assert.deepEqual(row.facts.checks, [])
  }
})

test('a divergence exposes only the verifiable latest decision at its original position', async (t) => {
  const { root, dir } = await closed(t)
  await withRun(root, 'review', (ctx) =>
    review(ctx, {
      ...decision,
      verdict: 'refuted',
      reason: 'Control confirms the expected result',
    }),
  )
  const file = join(dir, 'reviews.json')
  const history = read(file)
  assert.ok(Array.isArray(history))
  record(history[0]).reason = 'Unverified earlier text'
  save(file, history)
  const trace = readEvidenceTrace(root)
  assert.doesNotMatch(JSON.stringify(trace), /Unverified earlier text/)
  const steps = trace.decisions.filter((item) => item.stage === 'review')
  assert.deepEqual(
    steps.map((item) => item.facts.verdict),
    ['refuted'],
  )
  assert.equal(steps[0]?.ref, '.qa/reviews.json#/1')
})
