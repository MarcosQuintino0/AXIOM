import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import { openMission, type UsageSummary } from '../../scripts/knowledge-usage/mission.js'
import { aggregateUsage } from '../../scripts/knowledge-usage/report.js'
import { runSession, type SessionReply } from '../../scripts/knowledge-usage/session.js'
import { applyPreview, preview } from '../../src/context/knowledge/onboarding.js'

const owner = { organization: 'north', product: 'sales', version: '4.8' }
const grant = { ...owner, sources: ['manual', 'memo'], blind: false, asOf: '2026-12-14' }
const start = { action: 'start', eligible: true }
const finish = { action: 'finish' }

function workspace(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'qa-usage-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'inputs'))
  writeFileSync(
    join(root, 'inputs/manual.txt'),
    'Refund restores stock.\nRefund needs approval.\n@claim fee = 10\n' +
      'Invoice closes daily.\nExceto holidays.',
  )
  writeFileSync(join(root, 'inputs/memo.txt'), '@claim fee = 15')
  const shared = { component: 'app', revision: 'r1' }
  const sources = [
    { id: 'manual', kind: 'rule', path: 'inputs/manual.txt', ...shared },
    { id: 'memo', kind: 'document', path: 'inputs/memo.txt', ...shared },
  ]
  const save = (file: string, data: unknown) =>
    writeFileSync(join(root, file), JSON.stringify(data))
  save('catalog.json', { products: [{ ...owner, name: 'Sales', sources }] })
  save('scope.json', grant)
  save('blind.json', { ...grant, blind: true })
  const { token } = preview(root, grant, 'catalog.json')
  assert.ok(token)
  applyPreview(root, grant, 'catalog.json', token)
  const args = (text: string, ...flags: string[]) => [
    root,
    'scope.json',
    'catalog.json',
    'plan',
    text,
    ...flags,
  ]
  return { root, args }
}

async function* feed(...chunks: string[]) {
  yield* chunks
}

function encode(...rows: unknown[]) {
  return rows.map((row) => JSON.stringify(row) + '\n').join('')
}

async function replies(...chunks: string[]) {
  const received: SessionReply[] = []
  for await (const reply of runSession(feed(...chunks))) received.push(reply)
  return received
}

function summaryOf(received: SessionReply[]): UsageSummary {
  const last = received.at(-1)
  assert.ok(last?.type === 'summary')
  return last
}

/** One attached and one omitted continuation, one query without the flag and one without budget. */
function continuationMission({ args }: ReturnType<typeof workspace>) {
  const mission = openMission(true)
  const full = mission.query(args('Invoice', '--continuation'))
  assert.ok(full.ok)
  assert.equal(full.result.hits[0]?.continuation?.text, 'Exceto holidays.')
  const short = String(full.result.usedChars - 1)
  mission.query(args('Invoice', '--continuation', '--max-chars', short))
  mission.query(args('Invoice'))
  mission.query(args('Refund', '--max-chars', '1'))
  return mission.close('finished')
}

function run(script: string, args: string[], input = '') {
  return spawnSync(process.execPath, ['--import', 'tsx', script, ...args], {
    encoding: 'utf8',
    input,
  })
}

test('real queries report hits, omissions, conflicts and repetition without private content', async (t) => {
  const { root, args } = workspace(t)
  const queries = [args('Refund'), args('Refund'), args('Refund', '--limit', '1'), args('fee')]
  const received = await replies(
    encode(start, ...queries.map((query) => ({ action: 'context', args: query })), finish),
  )
  const results = received.flatMap((reply) =>
    reply.type === 'context' && reply.ok ? [reply.result] : [],
  )
  assert.equal(results.length, 4)
  assert.match(results[0]?.context ?? '', /Refund restores stock/)
  const summary = summaryOf(received)
  const { counts } = summary
  assert.equal(summary.collection, 'observed')
  assert.deepEqual([counts.calls, counts.succeeded, counts.repeated], [4, 4, 1])
  assert.equal(
    counts.hits,
    results.reduce((total, result) => total + result.hits.length, 0),
  )
  assert.equal(results[2]?.hits.length, 1)
  assert.equal(counts.omittedLimit, 1)
  assert.equal(counts.conflicts, 1)
  assert.equal(summary.automatic, 'not-observable')
  const stored = JSON.stringify(summary)
  for (const secret of [JSON.stringify(root).slice(1, -1), 'Refund', 'manual', 'sales', 'north'])
    assert.ok(!stored.includes(secret))
})

test('failures keep their stage and a blind mission is refused before the catalog', async (t) => {
  const { root, args } = workspace(t)
  const failures = [
    [root, 'blind.json', 'absent.json', 'plan', 'Refund'],
    [root, 'scope.json', 'absent.json', 'plan', 'Refund'],
    args('Refund', '--mode', 'other'),
    args('Refund', '--limit', '0'),
  ]
  const received = await replies(
    encode(start, ...failures.map((query) => ({ action: 'context', args: query })), finish),
  )
  const stages = received.flatMap((reply) =>
    reply.type === 'context' && !reply.ok ? [reply.stage] : [],
  )
  assert.deepEqual(stages, ['scope', 'collection', 'arguments', 'query'])
  const blind = received[1]
  assert.ok(blind?.type === 'context' && !blind.ok)
  assert.match(blind.message, /Blind/)
  const { collection, counts } = summaryOf(received)
  assert.equal(collection, 'failed')
  assert.deepEqual([counts.calls, counts.succeeded, counts.failedScope], [4, 0, 1])
})

test('zero queries stay distinct from ineligible, truncated and lost collections', async () => {
  const cases = [
    { input: encode(start, finish), outcome: 'finished', collection: 'no-query' },
    {
      input: encode({ ...start, eligible: false }, finish),
      outcome: 'finished',
      collection: 'not-eligible',
    },
    { input: encode(start, { action: 'abort' }), outcome: 'aborted', collection: 'unknown' },
    { input: encode(start), outcome: 'incomplete', collection: 'unknown' },
    { input: encode(start) + 'broken\n', outcome: 'incomplete', collection: 'failed' },
    { input: encode(start, start, finish), outcome: 'finished', collection: 'failed' },
    { input: encode(start) + 'x'.repeat(65537), outcome: 'failed', collection: 'unknown' },
  ]
  for (const { input, outcome, collection } of cases) {
    const summary = summaryOf(await replies(input))
    assert.deepEqual([summary.outcome, summary.collection], [outcome, collection])
    assert.equal(summary.counts.calls, 0)
  }
})

test('an invalid first command ends the session instead of hiding a lost query', async () => {
  const context = { action: 'context', args: [] }
  const openings = [encode(finish), encode(context), encode({ action: 'start' }), 'broken\n']
  for (const opening of openings)
    assert.deepEqual(await replies(opening + encode(start, finish)), [{ type: 'rejected' }])
})

test('an interrupted mission stays partial even after a successful query', async (t) => {
  const { args } = workspace(t)
  const opened = encode(start, { action: 'context', args: args('Refund') })
  const cases = [
    { input: opened, outcome: 'incomplete' },
    { input: opened + encode({ action: 'abort' }), outcome: 'aborted' },
    { input: opened + 'x'.repeat(65537), outcome: 'failed' },
  ]
  for (const { input, outcome } of cases) {
    const summary = summaryOf(await replies(input))
    assert.equal(summary.counts.succeeded, 1)
    assert.deepEqual([summary.outcome, summary.collection], [outcome, 'partial'])
    assert.equal((await aggregateUsage(feed(encode(summary)), 1)).collections.partial, 1)
    const altered = encode({ ...summary, collection: 'observed' })
    await assert.rejects(aggregateUsage(feed(altered), 1), /Inconsistent usage summary/)
  }
})

test('continuations and omissions are counted and survive aggregation', async (t) => {
  const summary = continuationMission(workspace(t))
  const { counts } = summary
  assert.deepEqual([counts.calls, counts.succeeded, counts.empty, counts.hits], [4, 4, 1, 3])
  assert.deepEqual([counts.continuations, counts.omittedContinuations], [1, 1])
  assert.deepEqual([counts.omittedBudget, counts.omittedLimit], [2, 0])
  assert.equal(summary.collection, 'observed')
  assert.deepEqual((await aggregateUsage(feed(encode(summary)), 1)).counts, counts)
})

test('the report refuses counters that no mission can produce', async (t) => {
  const summary = continuationMission(workspace(t))
  const withoutHits = { hits: 0, continuations: 0, omittedContinuations: 0 }
  const allFailed = { succeeded: 0, failedQuery: 4, empty: 0 }
  const impossible = [
    allFailed,
    { ...allFailed, ...withoutHits, omittedBudget: 0, gaps: 1 },
    { empty: 4 },
    { empty: 5 },
    { ...withoutHits, empty: 4, omittedLimit: 1 },
    withoutHits,
    { hits: 301 },
    { continuations: 4 },
    { continuations: 3 },
    { omittedContinuations: 3 },
    { alerts: 9 },
    { repeated: 4 },
    { durationMs: summary.maxDurationMs * 4 + 10 },
  ]
  for (const change of impossible) {
    const row = encode({ ...summary, counts: { ...summary.counts, ...change } })
    await assert.rejects(
      aggregateUsage(feed(row), 1),
      /Invalid usage summary/,
      JSON.stringify(change),
    )
  }
})

test('commands may span chunks and are bounded', async () => {
  const text = encode(start, finish)
  assert.equal(summaryOf(await replies(text.slice(0, 9), text.slice(9))).outcome, 'finished')
  const flood = await replies(encode(start) + 'broken\n'.repeat(1000))
  assert.equal(summaryOf(flood).outcome, 'failed')
  assert.equal(summaryOf(flood).counts.rejected, 999)
})

test('durations come from the supplied clock and include failed queries', () => {
  const ticks = [0, 10, 100, 130]
  const mission = openMission(true, () => ticks.shift() ?? 0)
  mission.query([])
  mission.query([])
  const { counts, maxDurationMs } = mission.close('finished')
  assert.deepEqual([counts.durationMs, maxDurationMs, counts.repeated], [40, 30, 1])
})

test('the report uses an independent denominator and refuses altered summaries', async () => {
  const done = summaryOf(await replies(encode(start, finish)))
  const partial = summaryOf(await replies(encode(start)))
  const report = await aggregateUsage(feed(encode(done, partial)), 5)
  assert.deepEqual(report.missions, {
    expected: 5,
    received: 2,
    missing: 3,
    eligible: 2,
    ineligible: 0,
  })
  assert.equal(report.outcomes.incomplete, 1)
  assert.equal(report.collections['no-query'], 1)
  assert.ok(!JSON.stringify(report).includes(done.mission))
  assert.equal((await aggregateUsage(feed(), 3)).missions.missing, 3)
  await assert.rejects(aggregateUsage(feed(encode(done, done)), 5), /Duplicate/)
  await assert.rejects(aggregateUsage(feed(encode(done, partial)), 1), /More summaries/)
  await assert.rejects(aggregateUsage(feed(), 0), /between 1/)
  const altered = [
    { ...done, prompt: 'private' },
    { ...done, collection: 'observed' },
    { ...done, counts: { ...done.counts, calls: 1 } },
    { ...done, counts: { ...done.counts, hits: -1 } },
    { ...done, mission: 'customer-name' },
  ]
  for (const row of altered)
    await assert.rejects(aggregateUsage(feed(encode(row)), 5), /usage summary/)
})

test('the CLI matches the knowledge command, writes no files and feeds the report', (t) => {
  const { root, args } = workspace(t)
  const query = args('Refund', '--mode', 'lexical', '--max-chars', '3000')
  const before = readdirSync(root, { recursive: true }).sort()
  const monitor = 'scripts/knowledge-usage/index.ts'
  const observed = run(
    monitor,
    ['session'],
    encode(start, { action: 'context', args: query }, finish),
  )
  assert.equal(observed.status, 0, observed.stderr)
  assert.deepEqual(readdirSync(root, { recursive: true }).sort(), before)
  const [, context = '', summary = ''] = observed.stdout.trim().split('\n')
  const direct = run('scripts/knowledge.ts', ['context', ...query])
  assert.equal(direct.status, 0, direct.stderr)
  assert.deepEqual(JSON.parse(context), {
    type: 'context',
    ok: true,
    result: JSON.parse(direct.stdout),
  })
  const report = run(monitor, ['report', '--expected', '2'], summary)
  assert.equal(report.status, 0, report.stderr)
  assert.match(report.stdout, /"missing":1/)
  assert.equal(run(monitor, ['session'], encode(start)).status, 1)
  assert.equal(run(monitor, ['report']).status, 1)
})

test('an external script can receive only the summary, with no context on output or disk', (t) => {
  const { root, args } = workspace(t)
  const before = readdirSync(root, { recursive: true }).sort()
  const monitor = 'scripts/knowledge-usage/index.ts'
  const only = ['session', '--summary-only']
  const query = { action: 'context', args: args('Refund') }
  const failure = { action: 'context', args: args('Refund', '--mode', 'other') }

  const observed = run(monitor, only, encode(start, query, failure, finish))
  assert.equal(observed.status, 0, observed.stderr)
  // Some supported Node versions report the built-in SQLite experimental warning.
  assert.doesNotMatch(observed.stderr, /Refund|context|north|sales|Unexpected search mode/)
  assert.equal(
    observed.stderr.replace(
      /\(node:\d+\) ExperimentalWarning: SQLite[^\n]*\n\(Use [^\n]+\)\r?\n/gu,
      '',
    ),
    '',
  )
  assert.match(observed.stdout, /^\{"type":"summary",[^\n]*"collection":"partial"[^\n]*\n$/)
  assert.doesNotMatch(observed.stdout, /Refund|context/)
  assert.deepEqual(readdirSync(root, { recursive: true }).sort(), before)
  const report = run(monitor, ['report', '--expected', '1'], observed.stdout)
  assert.equal(report.status, 0, report.stderr)

  const interrupted = run(monitor, only, encode(start, query))
  assert.equal(interrupted.status, 1)
  assert.match(interrupted.stdout, /"outcome":"incomplete".*"collection":"partial"/)
  const refused = run(monitor, only, encode(query, start, finish))
  assert.deepEqual([refused.status, refused.stdout], [1, ''])
  assert.equal(run(monitor, ['session', '--other']).status, 1)
})

test('a successful call outside the eligible cohort cannot inflate adoption', async (t) => {
  const { args } = workspace(t)
  const outside = openMission(false)
  assert.ok(outside.query(args('Refund')).ok)
  const inside = openMission(true)
  const report = await aggregateUsage(
    feed(encode(outside.close('finished'), inside.close('finished'))),
    3,
  )
  assert.equal(report.missions.eligible, 1)
  assert.equal(report.missions.missing, 1)
  assert.equal(report.collections.observed, 1)
  assert.equal(report.eligibleCollections.observed, 0)
  assert.equal(report.eligibleCollections['no-query'], 1)
})
