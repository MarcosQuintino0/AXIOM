import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'

import { runBenchmark } from '../../scripts/measurements/benchmark.js'
import { summarizeCampaign, validateBudget } from '../../scripts/measurements/campaign.js'
import { campaignHistory, saveCampaign } from '../../scripts/measurements/history.js'
import { measurements } from '../../scripts/observatory/dashboard.js'
import { present, record } from '../support/fixtures.js'

const author = {
  agent: 'author',
  model: 'synthetic-one',
  input: 1000,
  cached: 400,
  output: 50,
  pricing: { input: 2, cached: 1, output: 4 },
}
const reviewer = {
  agent: 'reviewer',
  model: 'synthetic-two',
  input: 200,
  cached: 100,
  output: 20,
  pricing: { input: 5, cached: 2, output: 10 },
}
const plan = {
  id: 'round-1',
  approved: true,
  currency: 'BRL',
  maxCost: 0.0034,
  maxTokens: 1270,
  agents: [author, reviewer],
}
const result = {
  startedAt: '2026-12-14T11:22:33Z',
  durationMs: 920,
  startupMs: 30,
  volume: 45,
  storageBytes: 1024,
  peakRssBytes: 2048,
  usage: [{ agent: 'author', input: 300, cached: 90, output: 10 }, reviewer, author],
  confirmedIssues: ['A', 'A', 'B'],
  quality: { passed: 42, total: 45, criticalRegressions: 1 },
}

test('the quality dashboard keeps the last five campaign totals and no agent or issue identifiers', (t) => {
  const root = fixture(t)
  const history = join(root, 'artifacts', 'measurements', 'campaigns')
  assert.deepEqual(measurements(root), [])
  for (let id = 1; id <= 6; id++)
    saveCampaign(history, { ...plan, id: 'trial-' + id }, { ...result, durationMs: id })
  saveCampaign(history, { ...plan, id: 'no-date' }, { usage: result.usage })
  const rows = measurements(root)
  assert.deepEqual(
    rows?.map((row) => row.durationMs),
    [2, 3, 4, 5, 6],
  )
  assert.deepEqual(rows?.[0], {
    durationMs: 2,
    tokens: 1270,
    distinct: 2,
    startedAt: new Date(result.startedAt).toISOString(),
  })
  writeFileSync(join(history, 'bad.json'), '{')
  assert.equal(measurements(root), undefined)
})

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-measurements-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

test('validation prices all planned agents without relying on cache savings', () => {
  const accepted = validateBudget(plan)
  assert.equal(accepted.estimatedTokens, 1270)
  assert.equal(accepted.estimatedCost, 0.0027)
  assert.equal(accepted.worstCaseCost, 0.0034)
  assert.throws(() => validateBudget({ ...plan, maxCost: 0.003399999999 }), /cost limit/)
  assert.throws(() => validateBudget({ ...plan, maxTokens: 1269 }), /token limit/)
  const inverted = { ...author, pricing: { input: 1, cached: 6, output: 2 } }
  assert.throws(() => validateBudget({ ...plan, agents: [inverted] }), /cost limit/)
  const tiny = {
    ...author,
    input: 1,
    cached: 0,
    output: 0,
    pricing: { input: 0.000001, cached: 0, output: 0 },
  }
  assert.equal(validateBudget({ ...plan, agents: [tiny], maxCost: 1e-12 }).worstCaseCost, 1e-12)
})

test('malformed approvals, duplicate agents, impossible cache and unsupported price precision are rejected', () => {
  for (const fields of [
    { approved: 'true' },
    { approved: false },
    { currency: 'usd' },
    { agents: [] },
    { agents: [author, author] },
    { maxCost: 1e-13 },
    { maxTokens: Infinity },
    { agents: [{ ...author, cached: 1001 }] },
    { agents: [{ ...author, pricing: { ...author.pricing, output: -1 } }] },
    { agents: [{ ...author, pricing: { ...author.pricing, output: 1e-7 } }] },
    { agents: [{ ...author, pricing: undefined }] },
  ])
    assert.throws(() => validateBudget({ ...plan, ...fields }))
})

test('cost per confirmed issue uses distinct identifiers, last cumulative samples and wall time', () => {
  const report = summarizeCampaign(plan, result)
  assert.equal(report.budgetStatus, 'within')
  assert.equal(report.tokens, 1270)
  assert.equal(report.input, 1200)
  assert.equal(report.cached, 500)
  assert.equal(report.output, 70)
  assert.equal(report.cacheFraction, 500 / 1200)
  assert.equal(report.amount, 0.0027)
  assert.deepEqual(
    report.agents.map(({ agent, tokens, amount }) => [agent, tokens, amount]),
    [
      ['author', 1050, 0.0018],
      ['reviewer', 220, 0.0009],
    ],
  )
  assert.equal(report.distinct, 2)
  assert.equal(report.costPerIssue, 0.00135)
  assert.equal(report.tokensPerIssue, 635)
  assert.equal(report.durationPerIssueMs, 460)
  assert.equal(report.startedAt, '2026-12-14T11:22:33.000Z')
  assert.equal(report.startupMs, 30)
  assert.equal(report.volume, 45)
  assert.equal(report.storageBytes, 1024)
  assert.equal(report.peakRssBytes, 2048)
  assert.deepEqual(report.quality, result.quality)
})

test('unknown counters and empty confirmation sets never turn into a zero cost per issue', () => {
  const absent = summarizeCampaign(plan, {})
  assert.equal(absent.amount, null)
  assert.equal(absent.knownAmount, null)
  assert.equal(absent.tokens, null)
  assert.equal(absent.distinct, null)
  assert.equal(absent.budgetStatus, 'unknown')
  assert.equal(absent.quality, null)
  const partial = summarizeCampaign(plan, { usage: [author], confirmedIssues: ['A'] })
  assert.equal(partial.amount, null)
  assert.equal(partial.knownAmount, 0.0018)
  assert.equal(partial.costPerIssue, null)
  assert.deepEqual(partial.unmeasuredAgents, ['reviewer'])
  const noCache = summarizeCampaign(plan, { usage: [author, { ...reviewer, cached: null }] })
  assert.equal(noCache.tokens, 1270)
  assert.equal(noCache.cacheFraction, null)
  assert.equal(noCache.amount, null)
  assert.deepEqual(noCache.unpricedAgents, ['reviewer'])
  const empty = summarizeCampaign(plan, {
    usage: [author, reviewer].map((row) => ({ ...row, input: 0, output: 0, cached: 0 })),
    confirmedIssues: [],
  })
  assert.equal(empty.amount, 0)
  assert.equal(empty.distinct, 0)
  assert.equal(empty.costPerIssue, null)
  assert.equal(empty.cacheFraction, null)
})

test('invalid cumulative telemetry and broken campaign linkage fail before persistence', () => {
  for (const data of [
    { id: 'wrong' },
    { usage: [{ ...author, agent: 'ghost' }] },
    { usage: [author, { ...author, input: 900 }] },
    { usage: [author, { ...author, input: 1010, cached: 500 }] },
    { usage: [author, { ...author, cached: null }, { ...author, cached: 100 }] },
    { startedAt: '2026-02-30T00:00:00Z' },
    { durationMs: -1 },
    { storageBytes: 0.5 },
    { quality: { passed: 3, total: 2, criticalRegressions: 0 } },
  ])
    assert.throws(() => summarizeCampaign(plan, data))
})

test('history revalidates stored records, isolates currencies, preserves overruns and omits free text', (t) => {
  const directory = fixture(t)
  const overspend = saveCampaign(
    directory,
    { ...plan, id: 'round-2' },
    { usage: [{ ...author, output: 900 }], prompt: 'omit this text' },
  )
  assert.equal(overspend.budgetStatus, 'exceeded')
  saveCampaign(directory, plan, result)
  saveCampaign(directory, { ...plan, id: 'round-3', currency: 'USD' }, result)
  assert.throws(() => saveCampaign(directory, plan, result), /EEXIST/)
  const history = campaignHistory(directory)
  assert.deepEqual(
    history.campaigns.map((row) => row.id),
    ['round-1', 'round-3', 'round-2'],
  )
  assert.equal(history.byAgent.length, 4)
  const authorTotal = present(
    history.byAgent.find((row) => row.agent === 'author' && row.currency === 'BRL'),
  )
  assert.equal(authorTotal.tokens, 2950)
  assert.equal(authorTotal.campaigns, 2)
  assert.equal(
    history.byAgent.find((row) => row.agent === 'reviewer' && row.currency === 'BRL')?.amount,
    null,
  )
  const files = readdirSync(directory)
  for (const name of files)
    assert.doesNotMatch(readFileSync(join(directory, name), 'utf8'), /omit this text/)
  writeFileSync(join(directory, present(files[0])), '{}')
  assert.throws(() => campaignHistory(directory), /approval/)
})

test('the CLI validates without starting work, then records and reloads one campaign', (t) => {
  const cwd = fixture(t)
  const script = fileURLToPath(new URL('../../scripts/measure.ts', import.meta.url))
  const run = (...args: string[]) =>
    spawnSync(process.execPath, ['--import', import.meta.resolve('tsx'), script, ...args], {
      cwd,
      encoding: 'utf8',
    })
  writeFileSync(join(cwd, 'plan.json'), JSON.stringify(plan))
  writeFileSync(join(cwd, 'result.json'), JSON.stringify(result))
  const preflight = run('validate', 'plan.json')
  assert.equal(preflight.status, 0, preflight.stderr)
  assert.equal(record(JSON.parse(preflight.stdout)).estimatedTokens, 1270)
  assert.deepEqual(readdirSync(cwd).sort(), ['plan.json', 'result.json'])
  const saved = run('record', 'plan.json', 'result.json')
  assert.equal(saved.status, 0, saved.stderr)
  const history = run('history')
  assert.equal(history.status, 0, history.stderr)
  assert.deepEqual(record(JSON.parse(history.stdout)).campaigns, [JSON.parse(saved.stdout)])
})

test('the local scale benchmark retains each sample and checks the signal order for every input', (t) => {
  const directory = fixture(t)
  const report = runBenchmark(directory)
  assert.equal(report.valid, true)
  assert.deepEqual(
    report.batches.map((row) => row.volume),
    [100, 1000, 10000],
  )
  for (const row of report.batches) {
    assert.equal(row.samples.length, 3)
    assert.equal(row.quality.passed, 3 * row.volume)
    assert.ok(row.median.peakRssBytes > 0)
    assert.ok(row.median.storageBytes > 0)
    for (const sample of row.samples) {
      assert.ok(sample.durationMs >= sample.startupMs)
      assert.ok(sample.processingMs >= 0)
      assert.equal(sample.passed, row.volume)
    }
  }
  assert.deepEqual(record(JSON.parse(readFileSync(report.path, 'utf8'))).batches, report.batches)
})

test('known output charges can exceed the limit even if cache counters are unavailable', () => {
  const limits = {
    ...plan,
    maxTokens: 100,
    maxCost: 0.000002,
    agents: [
      { ...reviewer, input: 1, output: 0, cached: 0, pricing: { input: 1, cached: 0, output: 10 } },
    ],
  }
  const result = summarizeCampaign(limits, { usage: [{ agent: 'reviewer', input: 1, output: 5 }] })
  assert.equal(result.amount, null)
  assert.equal(result.minimumAmount, 0.00005)
  assert.equal(result.budgetStatus, 'exceeded')
})
