import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { usage } from '../../src/cli/usage.js'
import type { ToolUse } from '../../src/core/session/transaction.js'
import { withRun } from '../../src/core/session/transaction.js'
import type { CommandEvent } from '../../src/core/types.js'
import { runFixture } from '../support/fixtures.js'

function mcp(tool: ToolUse['tool'], reused = true): ToolUse {
  return { channel: 'mcp', tool, reused }
}

function summarize(events: CommandEvent[]) {
  return usage(runFixture({ state: { events } }))
}

test('usage separates exact terms, relevance and unknown historical routes', () => {
  const report = summarize([
    { command: 'context', status: 'ok', elapsedMs: 0, usage: mcp('lookup', false) },
    { command: 'context', status: 'ok', elapsedMs: 6, usage: mcp('context') },
    { command: 'context', status: 'ok', elapsedMs: 3 },
    { command: 'read', status: 'error', elapsedMs: 6, usage: mcp('read') },
    { command: 'read', status: 'ok' },
    { command: 'tool-usage', status: 'ok', elapsedMs: 22 },
  ])
  assert.equal(report.invalidEvents, 0)
  assert.deepEqual(report.totals, {
    calls: 5,
    errors: 1,
    timedCalls: 4,
    elapsedMs: 15,
    mcpCalls: 3,
    reusedCalls: 2,
  })
  assert.deepEqual(
    report.tools.map(({ id, name, mcpCalls, reusedCalls }) => [id, name, mcpCalls, reusedCalls]),
    [
      ['read', 'Ler documento', 1, 1],
      ['context', 'Pesquisar por assunto', 1, 1],
      ['context-unknown', 'Consultar fontes (modo desconhecido)', 0, 0],
      ['lookup', 'Buscar termos', 1, 0],
    ],
  )
  assert.deepEqual(report.tools[0], {
    id: 'read',
    name: 'Ler documento',
    calls: 2,
    errors: 1,
    timedCalls: 1,
    elapsedMs: 6,
    mcpCalls: 1,
    reusedCalls: 1,
  })
})

test('usage exposes only known names and no private fields, even on malformed event data', () => {
  const context = runFixture({})
  const invalid = [
    null,
    [],
    { command: 7 },
    { command: 'read', status: 'pending' },
    ...[-1, 1.2, Infinity, 'secret', null].map((elapsedMs) => ({
      command: 'orient',
      status: 'ok',
      elapsedMs,
    })),
    ...[
      null,
      [],
      mcp('context'),
      { ...mcp('read'), tool: 'secret' },
      { ...mcp('read'), channel: 'secret' },
      { ...mcp('read'), reused: 1 },
      { ...mcp('read'), path: 'secret' },
    ].map((usage) => ({ command: 'read', status: 'ok', usage })),
    { command: 'secret', status: 'ok', usage: { ...mcp('read'), tool: 'secret' } },
  ]
  const hidden = ['secret', 'constructor', '__proto__', 'toString', 'lookup', 'context-unknown']
  Object.assign(context.state, {
    events: [...invalid, ...hidden.map((command) => ({ command, status: 'ok', at: 'secret' }))],
  })
  const report = usage(context)
  assert.equal(report.invalidEvents, invalid.length)
  assert.deepEqual(
    report.tools.map((row) => row.id),
    ['other'],
  )
  assert.equal(report.totals.calls, hidden.length)
  assert.equal(report.totals.timedCalls, 0)
  assert.equal(report.totals.mcpCalls, 0)
  assert.doesNotMatch(JSON.stringify(report), /secret|constructor|__proto__/)
})

test('usage rejects overflowing totals and keeps equal-duration rows stable', () => {
  const report = summarize([
    { command: 'close', status: 'ok', elapsedMs: Number.MAX_SAFE_INTEGER },
    { command: 'run', status: 'ok', elapsedMs: 1 },
    { command: 'status', status: 'ok' },
    { command: 'digest', status: 'ok' },
    { command: 'replay', status: 'ok' },
  ])
  assert.equal(report.invalidEvents, 1)
  assert.equal(report.totals.elapsedMs, Number.MAX_SAFE_INTEGER)
  assert.deepEqual(
    report.tools.map((row) => row.id),
    ['close', 'digest', 'replay', 'status'],
  )
  assert.deepEqual(summarize([]).tools, [])
})

test('transaction records an immutable tool snapshot for success and failure without arguments', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'qa-usage-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  writeFileSync(join(root, 'mission.json'), JSON.stringify(runFixture({}).mission))
  const first = mcp('orient', false)
  const verify = () => undefined
  await withRun(
    root,
    'orient',
    () => {
      first.tool = 'run'
      return 'secret'
    },
    { usage: first, verify },
  )
  await assert.rejects(
    withRun(
      root,
      'context',
      () => {
        throw Error('secret')
      },
      { usage: mcp('lookup'), verify },
    ),
    /secret/,
  )
  await withRun(root, 'close', () => undefined)
  const logs = readFileSync(join(root, '.qa', 'attempts.jsonl'), 'utf8')
  const entries: unknown[] = logs
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as unknown)
  assert.doesNotMatch(logs, /secret/)
  await withRun(root, 'usage', (context) => {
    assert.deepEqual(context.state.events, entries)
    assert.deepEqual(
      context.state.events.map((event) => event.usage),
      [mcp('orient', false), mcp('lookup'), undefined],
    )
    const { totals } = usage(context)
    assert.equal(totals.calls, 3)
    assert.equal(totals.mcpCalls, 2)
    assert.equal(totals.reusedCalls, 1)
    assert.equal(totals.errors, 1)
  })
  const invalid = { ...mcp('read'), file: 'secret' }
  await assert.rejects(
    withRun(root, 'read', () => assert.fail(), { usage: invalid, verify }),
    /Invalid tool metadata/,
  )
  await assert.rejects(
    withRun(root, 'read', () => assert.fail(), { usage: mcp('run'), verify }),
    /Invalid tool metadata/,
  )
  assert.equal(
    readFileSync(join(root, '.qa', 'attempts.jsonl'), 'utf8')
      .trim()
      .split('\n').length,
    4,
  )
})
