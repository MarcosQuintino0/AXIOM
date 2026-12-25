import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'

import {
  compareParity,
  decodeParity,
  readParity,
} from '../../scripts/knowledge-benchmark/parity.js'
import { authorizedView } from '../../src/context/knowledge/view.js'
import { taskContext } from '../../src/modules/knowledge/task.js'

const makeHit = (id: string, body = 'private-body') => ({ id, role: 'private-role', body })
const hits = [makeHit('private-one'), makeHit('private-two')]
const scope = {
  organization: 'private-organization',
  product: 'private-product',
  version: '1',
  revision: 1,
  asOf: '2026-01-01',
}

function makeResult(task: string, list = hits) {
  const context = list.length ? JSON.stringify({ ...scope, hits: list }) : ''
  return {
    ...scope,
    task,
    hits: list,
    context,
    usedChars: context.length,
    maxChars: 6000,
    citations: list.map(({ id, role }) => ({ id, role })),
    nextAction: 'private-action',
    alerts: ['private-alert'],
  }
}

const result = makeResult('plan')
const investigate = {
  task: 'investigate',
  text: 'private-query',
  result: makeResult('investigate'),
}
const plan = { task: 'plan', text: 'private-query', result }
const packet = { route: 'prepared', status: 'consulted', calls: [investigate, plan] }
const silent = { route: 'prepared', status: 'unavailable', calls: [] }
const same = { native: packet, lab: packet }
const noDrift = { route: 0, status: 0, query: 0, payload: 0 }

function assertDrift(native: object, lab: object, expected: object, bothConsulted = 2) {
  assert.deepEqual(compareParity({ pairs: [same, { native, lab }] }), {
    protocol: 'knowledge-parity/1',
    pairs: 2,
    bothConsulted,
    equal: 1,
    drift: { ...noDrift, ...expected },
  })
}

/** Refuse the packet on either side of the pair. */
function assertRefused(bad: unknown) {
  for (const pair of [
    { native: bad, lab: packet },
    { native: packet, lab: bad },
  ])
    assert.throws(() => compareParity({ pairs: [pair] }), /Invalid parity pair/)
}

test('equal packets ignore the order of object keys', () => {
  const reversed = Object.fromEntries(Object.entries(investigate.result).reverse())
  const calls = [{ ...investigate, result: reversed }, plan]
  const lab = { calls, status: 'consulted', route: 'prepared' }
  const { equal, drift } = compareParity({ pairs: [{ native: packet, lab }] })
  assert.equal(equal, 1)
  assert.deepEqual(drift, noDrift)
})

test('route and status drift are counted separately', () => {
  assertDrift(packet, { ...packet, route: 'resume' }, { route: 1 })
  assertDrift(silent, { ...silent, status: 'not-requested' }, { status: 1 }, 1)
  assertDrift(packet, silent, { status: 1, query: 1, payload: 1 }, 1)
})

test('query drift covers the text, the task and the call order', () => {
  assertDrift(packet, { ...packet, calls: [{ ...investigate, text: 'other' }, plan] }, { query: 1 })
  // The result names its task, so a task change is also payload drift
  assertDrift(packet, { ...packet, calls: [plan, plan] }, { query: 1, payload: 1 })
  assertDrift(packet, { ...packet, calls: [plan, investigate] }, { query: 1, payload: 1 })
})

test('payload drift covers known fields, alerts and array order', () => {
  const { alerts, ...withoutAlerts } = result
  for (const changed of [
    withoutAlerts,
    { ...result, alerts: [...alerts, 'other'] },
    { ...result, nextAction: 'other' },
    makeResult('plan', []),
    makeResult('plan', [...hits].reverse()),
    makeResult('plan', [makeHit('private-one', 'private-b0dy'), makeHit('private-two')]),
    { ...result, citations: hits.map(({ id }) => ({ id, role: 'other' })) },
  ])
    assertDrift(
      packet,
      { ...packet, calls: [investigate, { ...plan, result: changed }] },
      { payload: 1 },
    )
})

test('guarded routes and undelivered states never permit data', () => {
  for (const route of ['independent-review', 'clarify', 'blocked']) {
    assertRefused({ ...packet, route })
    assertRefused({ ...packet, route, calls: [] })
    const denied = { route, status: 'blocked', calls: [] }
    assert.equal(compareParity({ pairs: [{ native: denied, lab: denied }] }).equal, 1)
  }
  for (const status of ['unavailable', 'not-configured', 'not-requested', 'blocked'])
    assertRefused({ ...packet, status })
  assertRefused({ ...packet, calls: [] })
})

test('malformed packets and calls are refused', () => {
  for (const bad of [
    null,
    [],
    { ...packet, extra: 1 },
    { route: 'prepared', status: 'unavailable' },
    { ...packet, route: 'other' },
    { ...packet, status: 'other' },
    { ...silent, calls: null },
    { ...packet, calls: [null] },
    { ...packet, calls: [{ ...plan, extra: 1 }] },
    { ...packet, calls: [{ ...plan, task: 'other' }] },
    { ...packet, calls: [{ ...plan, text: 1 }] },
    { ...packet, calls: [{ ...plan, text: '' }] },
    { ...packet, calls: [{ ...plan, text: 'x'.repeat(2001) }] },
  ])
    assertRefused(bad)
})

test('text and hits are accepted up to their limits', () => {
  const five = Array.from({ length: 5 }, (_, index) => makeHit(`private-${index}`))
  const call = { task: 'plan', text: 'x'.repeat(2000), result: makeResult('plan', five) }
  const full = { ...packet, calls: [call] }
  assert.equal(compareParity({ pairs: [{ native: full, lab: full }] }).equal, 1)
  const six = makeResult('plan', [...five, makeHit('private-5')])
  assertRefused({ ...packet, calls: [{ ...plan, result: six }] })
})

test('a body change of the same length in only one place is refused', () => {
  const context = result.context.replace('private-body', 'private-b0dy')
  assert.notEqual(context, result.context)
  assert.equal(context.length, result.usedChars)
  const changedHits = [makeHit('private-one', 'private-b0dy'), makeHit('private-two')]
  for (const patch of [{ context }, { hits: changedHits }])
    assertRefused({ ...packet, calls: [{ ...plan, result: { ...result, ...patch } }] })
})

test('malformed results are refused', () => {
  for (const patch of [
    { hits: {} },
    { context: null },
    makeResult('plan', [makeHit('private-one', 'x'.repeat(6001))]),
    { usedChars: result.usedChars - 1 },
    { maxChars: 5999 },
    { task: 'investigate' },
    { task: undefined },
    { citations: 'none' },
    { citations: [] },
    { citations: [...result.citations].reverse() },
    { citations: hits },
    { nextAction: undefined },
    { hits: [], citations: [] },
    { context: '', usedChars: 0 },
    { context: 'x'.repeat(result.usedChars) },
    { context: JSON.stringify({ hits, ...scope }) },
  ])
    assertRefused({ ...packet, calls: [{ ...plan, result: { ...result, ...patch } }] })
})

test('an empty search must still identify its scope', () => {
  const empty = makeResult('plan', [])
  for (const patch of [
    { organization: '' },
    { product: undefined },
    { version: 1 },
    { asOf: '   ' },
    { revision: 1.5 },
  ])
    assertRefused({ ...packet, calls: [{ ...plan, result: { ...empty, ...patch } }] })
})

test('the input needs exact keys and 1 to 256 dense pairs', () => {
  assert.equal(compareParity({ pairs: Array.from({ length: 256 }, () => same) }).equal, 256)
  for (const input of [
    null,
    [],
    {},
    { pairs: {} },
    { pairs: [same], extra: 1 },
    { pairs: [] },
    { pairs: Array.from({ length: 257 }, () => same) },
    { pairs: new Array<unknown>(1) },
    { pairs: [{ ...same, extra: 1 }] },
    { pairs: [{ native: packet }] },
  ])
    assert.throws(() => compareParity(input), /Invalid/)
})

test('decoding refuses oversized input and invalid UTF-8', () => {
  assert.throws(() => decodeParity(new Uint8Array(16_000_001)), /too large/)
  assert.throws(() => decodeParity(Uint8Array.of(0x22, 0xff, 0x22)), TypeError)
})

test('the stream refuses decoded strings instead of counting characters as bytes', async () => {
  await assert.rejects(readParity(['é']), /raw parity bytes/)
})

test('reading stops at the first chunk over the limit', async () => {
  let pulled = 0
  function* endless() {
    const chunk = new Uint8Array(65_536)
    for (;;) {
      pulled += 1
      yield chunk
    }
  }
  await assert.rejects(readParity(endless()), /too large/)
  assert.equal(pulled, Math.ceil(16_000_001 / 65_536))
})

function run(input: string, ...options: string[]) {
  return spawnSync(
    process.execPath,
    [
      // Hides only the SQLite experimental notice. Errors still reach stderr
      '--disable-warning=ExperimentalWarning',
      '--import',
      'tsx',
      'scripts/knowledge-benchmark/index.ts',
      ...options,
    ],
    { encoding: 'utf8', input },
  )
}

test('the command prints only the protocol and anonymous counts, even with drift', () => {
  const input = JSON.stringify({ pairs: [same, { native: packet, lab: silent }] })
  const { status, stdout, stderr } = run(input, '--parity')
  assert.equal(status, 0, stderr)
  assert.equal(stderr, '')
  assert.deepEqual(JSON.parse(stdout), {
    protocol: 'knowledge-parity/1',
    pairs: 2,
    bothConsulted: 1,
    equal: 1,
    drift: { route: 0, status: 1, query: 1, payload: 1 },
  })
})

test('the command accepts input at the byte limit and refuses one byte more', () => {
  const input = JSON.stringify({ pairs: [same] }).padEnd(16_000_000)
  const accepted = run(input, '--parity')
  assert.equal(accepted.status, 0, accepted.stderr)
  assert.equal(accepted.stderr, '')
  const refused = run(`${input} `, '--parity')
  assert.equal(refused.status, 1)
  assert.equal(refused.stdout, '')
  assert.doesNotMatch(refused.stderr, /private/)
})

test('the command rejects every other option next to --parity', () => {
  const input = JSON.stringify({ pairs: [same] })
  for (const options of [
    ['--study'],
    ['--study', '--external'],
    ['--continuation'],
    ['--external'],
    ['--diagnose'],
    ['--stages'],
    ['--unknown'],
    ['positional'],
  ]) {
    const { status, stdout } = run(input, '--parity', ...options)
    assert.equal(status, 1, options.join(' '))
    assert.equal(stdout, '')
  }
})

test('the command never echoes malformed input', () => {
  const unknownField = JSON.stringify({ pairs: [same], 'private-canary': 1 })
  for (const input of ['', 'private-canary', unknownField]) {
    const { status, stdout, stderr } = run(input, '--parity')
    assert.equal(status, 1)
    assert.equal(stdout, '')
    assert.doesNotMatch(stderr, /private/)
  }
})

test('a native investigation agrees with its wire copy and rejects a different envelope', () => {
  const { asOf, version, revision } = scope
  const item = {
    id: 'entry',
    source: 'rules',
    origin: 'rules.md',
    kind: 'rule',
    version,
    text: 'Troca aceita em 7 dias.',
    line: 1,
  } as const
  const view = authorizedView(
    { ...scope, sources: ['rules'], blind: false },
    { asOf, version, revision, items: [item], removed: [], unavailable: [] },
    new Set(),
  )
  const text = 'Troca'
  const native = taskContext(view, 'investigate', { text })
  assert.equal(native.hits.length, 1)
  const delivered = {
    route: 'prepared',
    status: 'consulted',
    calls: [{ task: 'investigate', text, result: native }],
  }
  const wire: unknown = JSON.parse(JSON.stringify(delivered))
  assert.equal(compareParity({ pairs: [{ native: wire, lab: structuredClone(wire) }] }).equal, 1)
  const copy = {
    ...delivered,
    calls: delivered.calls.map((call) => ({ ...call, result: { ...call.result, version: '2' } })),
  }
  assertRefused(JSON.parse(JSON.stringify(copy)))
  const blank = { ...delivered, calls: delivered.calls.map((call) => ({ ...call, text: '   ' })) }
  assertRefused(JSON.parse(JSON.stringify(blank)))
})
