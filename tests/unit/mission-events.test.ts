import assert from 'node:assert/strict'
import test from 'node:test'

import {
  auditEvents,
  eventBinding,
  eventsSchema,
} from '../../scripts/observatory/missions/events.js'
import type { MissionRecord, StageRecord, Usage } from '../../scripts/observatory/missions/types.js'

function stage(name: StageRecord['stage'], usage: Usage): StageRecord {
  return {
    stage: name,
    objective: 'objetivo-sintetico',
    permission: 'leitura',
    action: 'acao-sintetica',
    proof: null,
    result: 'pass',
    durationMs: 100,
    usage,
    failures: [],
  }
}

const record: MissionRecord = {
  schema: 'qa-mission/1',
  date: '2026-12-19',
  protocol: 'protocolo-sintetico',
  sha: 'a'.repeat(40),
  package: 'pacote',
  client: 'cliente',
  model: 'modelo',
  effort: { requested: 'medio', observed: 'medio' },
  configuration: 'cfg',
  product: 'produto-sintetico',
  delivery: 'entrega',
  family: 'familia',
  mission: 'missao-1',
  arm: 'braco',
  pair: null,
  attempt: 1,
  agent: 'agente-1',
  role: 'operator',
  stages: [
    stage('planning', { input: 10, output: 5, cacheRead: 0, cacheWrite: 2 }),
    stage('execution', { input: 'not-measured', output: 7, cacheRead: 3, cacheWrite: 0 }),
    stage('report', { input: 1, output: 1, cacheRead: 1, cacheWrite: 1 }),
  ],
  verdict: 'correct',
  proven: true,
  humanMs: 0,
  interventions: 0,
  clientCost: { amount: 'not-measured', currency: null },
}

type Event = Record<string, unknown>

function event(seq: number, extra: Event = {}): Event {
  return {
    id: `ev-${seq}`,
    seq,
    turn: 1,
    call: null,
    parent: null,
    stage: 'planning',
    clock: 'observed',
    origin: 'query',
    at: `2026-12-19T10:00:0${seq}Z`,
    durationMs: 10,
    tool: null,
    source: 'model',
    revision: null,
    bytes: null,
    repeat: 0,
    reason: null,
    status: 'ok',
    exit: null,
    proof: null,
    availability: 'withheld',
    reset: false,
    usage: null,
    ...extra,
  }
}

function usage(input: number | null, output = 0, cacheRead = 0, cacheWrite = 0) {
  return { input, output, cacheRead, cacheWrite }
}

function batch(events: unknown[], extra: Event = {}): Event {
  return {
    schema: eventsSchema,
    mission: 'missao-1',
    attempt: 1,
    agent: 'agente-1',
    environment: 'lab-local',
    binding: eventBinding(record, 'lab-local'),
    usageMode: 'incremental',
    events,
    ...extra,
  }
}

function failure(raw: unknown) {
  const result = auditEvents(record, raw)
  assert.equal(result.status, 'blocked')
  assert.equal(result.qaFault, false)
  return result.status === 'blocked' ? result.failure : null
}

function ready(raw: unknown) {
  const result = auditEvents(record, raw)
  assert.equal(result.status, 'ready', JSON.stringify(result))
  if (result.status !== 'ready') throw new Error('not ready')
  return result
}

const incremental = [
  event(0, { usage: usage(10, 5, 0, 2) }),
  event(1, { source: 'tool', tool: 'leitor', call: 'c-1', exit: 0, bytes: 120 }),
  event(2, { turn: 2, stage: 'execution', usage: usage(null, 7, 3, 0) }),
  event(3, { turn: 3, stage: 'report', usage: usage(1, 1, 1, 1) }),
]

test('auditEvents keeps legacy records without events apart from failures', () => {
  assert.deepEqual(auditEvents(record, undefined), { status: 'absent', qaFault: false })
  assert.deepEqual(auditEvents(record, null), { status: 'absent', qaFault: false })
})

test('auditEvents derives incremental turn deltas and compares measured stages', () => {
  const result = ready(batch(incremental))
  assert.equal(result.events, 4)
  assert.deepEqual(result.turns, [
    { turn: 1, usage: { input: 10, output: 5, cacheRead: 0, cacheWrite: 2 } },
    { turn: 2, usage: { input: 'not-measured', output: 7, cacheRead: 3, cacheWrite: 0 } },
    { turn: 3, usage: { input: 1, output: 1, cacheRead: 1, cacheWrite: 1 } },
  ])
  assert.deepEqual(result.total, {
    input: 'not-measured',
    output: 13,
    cacheRead: 4,
    cacheWrite: 3,
  })
  assert.deepEqual(
    result.stages.map((item) => [item.stage, item.events, item.durationMs, item.comparison]),
    [
      ['planning', 2, 20, 'match'],
      ['execution', 1, 10, 'partial'],
      ['report', 1, 10, 'match'],
    ],
  )
})

test('auditEvents treats unmeasured values as gaps, never zero', () => {
  const result = ready(batch([event(0, { durationMs: null, stage: 'observation' })]))
  assert.deepEqual(result.total, {
    input: 'not-measured',
    output: 'not-measured',
    cacheRead: 'not-measured',
    cacheWrite: 'not-measured',
  })
  assert.deepEqual(result.turns, [{ turn: 1, usage: result.total }])
  const planning = result.stages.find((item) => item.stage === 'planning')
  const observation = result.stages.find((item) => item.stage === 'observation')
  assert.deepEqual(
    [planning?.usage, planning?.durationMs, planning?.comparison],
    ['not-measured', 'not-measured', 'not-compared'],
  )
  assert.deepEqual([observation?.stage, observation?.durationMs], ['observation', 'not-measured'])
})

test('auditEvents reports a mismatch against the recorded stage', () => {
  const result = ready(batch([event(0, { usage: usage(11, 5, 0, 2) })]))
  assert.equal(result.stages[0]?.comparison, 'mismatch')
})

test('auditEvents converts cumulative counters and honours an explicit reset', () => {
  const result = ready(
    batch(
      [
        event(0, { usage: usage(10, 5) }),
        event(1, { turn: 2, usage: usage(25, 9) }),
        event(2, { turn: 3, reset: true, usage: usage(4, 1) }),
        event(3, { turn: 4, usage: usage(null, 3) }),
        event(4, { turn: 5, usage: usage(6, 4) }),
      ],
      { usageMode: 'cumulative' },
    ),
  )
  assert.deepEqual(
    result.turns.map(({ usage }) => [usage.input, usage.output]),
    [
      [10, 5],
      [15, 4],
      [4, 1],
      ['not-measured', 2],
      ['not-measured', 1],
    ],
  )
  assert.equal(result.usageMode, 'cumulative')
})

test('auditEvents blocks a cumulative decrease without reset and misplaced resets', () => {
  const cumulative = { usageMode: 'cumulative' }
  assert.deepEqual(
    failure(batch([event(0, { usage: usage(9) }), event(1, { usage: usage(3) })], cumulative)),
    { code: 'counter-regression', id: 'ev-1', field: 'input' },
  )
  assert.equal(failure(batch([event(0, { reset: true })]))?.code, 'unexpected-reset')
  const child = event(1, { parent: 'ev-0', reset: true })
  assert.equal(failure(batch([event(0), child], cumulative))?.code, 'unexpected-reset')
})

test('auditEvents never sums child usage into the parent turn', () => {
  const result = ready(
    batch([
      event(0, { usage: usage(10, 5, 0, 2) }),
      event(1, { parent: 'ev-0', source: 'client', usage: usage(500, 500) }),
    ]),
  )
  assert.equal(result.childUsage, 1)
  assert.deepEqual(result.total, { input: 10, output: 5, cacheRead: 0, cacheWrite: 2 })
  assert.equal(result.stages[0]?.events, 1)
})

test('auditEvents drops identical redeliveries and orders by sequence', () => {
  const result = ready(batch([...incremental].reverse().concat(incremental.slice(1, 2))))
  assert.equal(result.duplicates, 1)
  assert.equal(result.events, 4)
  assert.equal(result.turns[0]?.turn, 1)
})

test('auditEvents blocks conflicting duplicates, sequence holes and reordering', () => {
  const cases: [Event[], string, string | null][] = [
    [[event(0), event(0, { bytes: 1 })], 'conflicting-duplicate', null],
    [[event(0), event(0, { id: 'ev-x' })], 'duplicate-seq', 'seq'],
    [[event(0), event(2)], 'sequence-gap', 'seq'],
    [[event(1)], 'sequence-gap', 'seq'],
    [[event(0), event(1, { turn: 2 }), event(2)], 'out-of-order', 'turn'],
    [[event(0, { at: '2026-12-19T11:00:00Z' }), event(1)], 'out-of-order', 'at'],
    [[event(0, { parent: 'ev-9' })], 'orphan-parent', 'parent'],
    [[event(0, { parent: 'ev-1' }), event(1)], 'orphan-parent', 'parent'],
    [[event(0, { repeat: 1 })], 'missing-reason', 'reason'],
    [[event(0, { proof: 'prova-1' })], 'proof-unavailable', 'proof'],
    [[event(0, { availability: 'available' })], 'proof-unavailable', 'proof'],
  ]
  for (const [events, code, field] of cases) {
    const found = failure(batch(events))
    assert.deepEqual([found?.code, found?.field], [code, field], code)
  }
})

test('auditEvents accepts repetition with reason and available proof', () => {
  const repeated = { repeat: 2, reason: 'timeout-transporte' }
  const result = ready(batch([event(0, { ...repeated, proof: 'p-1', availability: 'available' })]))
  assert.equal(result.events, 1)
})

test('auditEvents validates the envelope and identity with a closed schema', () => {
  assert.equal(failure('texto')?.code, 'invalid-format')
  assert.equal(failure([])?.code, 'invalid-format')
  assert.deepEqual(failure(batch([], { schema: 'qa-mission-events/0' })), {
    code: 'unknown-version',
    id: null,
    field: 'schema',
  })
  assert.deepEqual(failure(batch(incremental, { prompt: 'x' })), {
    code: 'unexpected-field',
    id: null,
    field: 'prompt',
  })
  const missing = batch(incremental)
  delete missing['environment']
  assert.equal(failure(missing)?.code, 'missing-field')
  assert.equal(failure(batch(incremental, { usageMode: 'mixed' }))?.field, 'usageMode')
  assert.equal(failure(batch(incremental, { events: {} }))?.field, 'events')
  assert.equal(failure(batch([]))?.code, 'empty-events')
  for (const [key, value] of [
    ['mission', 'missao-2'],
    ['attempt', 2],
    ['agent', 'agente-2'],
  ] as const)
    assert.deepEqual(failure(batch(incremental, { [key]: value })), {
      code: 'identity-mismatch',
      id: null,
      field: key,
    })
})

test('auditEvents rejects raw content and malformed events with the event id', () => {
  assert.deepEqual(failure(batch([event(0, { content: 'texto bruto' })])), {
    code: 'unexpected-field',
    id: 'ev-0',
    field: 'content',
  })
  assert.deepEqual(failure(batch([event(0, { tool: 'ler arquivo com espaços' })])), {
    code: 'invalid-field',
    id: 'ev-0',
    field: 'tool',
  })
  const cases: [Event, string][] = [
    [{ id: '' }, 'id'],
    [{ seq: -1 }, 'seq'],
    [{ turn: 0 }, 'turn'],
    [{ clock: 'recent' }, 'clock'],
    [{ origin: 'raw' }, 'origin'],
    [{ at: '2026-02-30T00:00:00Z' }, 'at'],
    [{ stage: 'deploy' }, 'stage'],
    [{ at: '2026-12-19 10:00' }, 'at'],
    [{ at: '2026-13-40T10:00:00Z' }, 'at'],
    [{ exit: 1.5 }, 'exit'],
    [{ reset: 'sim' }, 'reset'],
    [{ usage: { input: 1, output: 1, cacheRead: 1 } }, 'usage'],
    [{ usage: { ...usage(1), total: 2 } }, 'usage'],
    [{ usage: usage(-1) }, 'usage'],
    [{ usage: [] }, 'usage'],
  ]
  for (const [extra, field] of cases) assert.equal(failure(batch([event(0, extra)]))?.field, field)
  assert.equal(failure(batch([event(0, { id: 7 })]))?.id, null)
  assert.equal(failure(batch(['ev-0']))?.code, 'invalid-format')
  const absent = event(0)
  delete absent['proof']
  assert.deepEqual(failure(batch([absent])), { code: 'missing-field', id: 'ev-0', field: 'proof' })
})

test('auditEvents isolates arms, detects transport failures and never prices a missing turn at zero', () => {
  assert.equal(auditEvents({ ...record, arm: 'another' }, batch(incremental)).status, 'blocked')
  assert.equal(
    ready(batch([event(0, { status: 'timeout', origin: 'result', clock: 'imported' })])).events,
    1,
  )
  assert.equal(failure(batch([event(0, { availability: 'lost' })]))?.id, 'ev-0')
  assert.equal(
    ready(batch([event(0), event(1, { turn: 2, usage: usage(10) })])).total.input,
    'not-measured',
  )
  assert.equal(
    ready(
      batch([event(0, { usage: usage(Number.MAX_SAFE_INTEGER) }), event(1, { usage: usage(1) })]),
    ).total.input,
    'not-measured',
  )
})

test('an unknown cumulative root leaves the next difference unknown', () => {
  const result = ready(
    batch(
      [
        event(0, { usage: usage(10) }),
        event(1, { turn: 2 }),
        event(2, { turn: 3, usage: usage(25) }),
        event(3, { turn: 4, usage: usage(30) }),
      ],
      { usageMode: 'cumulative' },
    ),
  )
  assert.equal(result.turns[2]?.usage.input, 'not-measured')
  assert.equal(result.turns[3]?.usage.input, 5)
})

test('a second counter producer cannot double the cost of a model call', () => {
  for (const usageMode of ['incremental', 'cumulative']) {
    const charge = event(0, { usage: usage(10) })
    const external = event(1, { source: 'client', usage: usage(10) })
    assert.equal(failure(batch([charge, external], { usageMode }))?.field, 'usage')
    assert.equal(
      failure(batch([charge, event(1, { source: 'tool', reset: true })], { usageMode }))?.field,
      'reset',
    )
  }
  assert.equal(failure(batch([event(0), event(1, { clock: 'imported' })]))?.field, 'clock')
})

test('turn numbers are contiguous and each turn declares its model counter or gap', () => {
  assert.equal(failure(batch([event(0, { turn: 5 })]))?.field, 'turn')
  assert.equal(failure(batch([event(0), event(1, { turn: 3 })]))?.code, 'sequence-gap')
  assert.equal(
    failure(batch([event(0), event(1, { turn: 2, source: 'tool' })]))?.code,
    'missing-root',
  )
  assert.equal(
    failure(batch([event(0), event(1, { turn: 2, parent: 'ev-0' })]))?.code,
    'orphan-parent',
  )
  const original = ready(batch([event(0)]))
  original.total.input = 0
  assert.equal(original.turns[0]?.usage.input, 'not-measured')
  assert.equal(ready(batch([event(0)])).total.input, 'not-measured')
})
