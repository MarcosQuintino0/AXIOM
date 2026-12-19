import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { missionFolder, runMissions } from '../../scripts/observatory/missions/cli.js'
import { eventBinding, eventsSchema } from '../../scripts/observatory/missions/events.js'
import { readStore, type Store } from '../../scripts/observatory/missions/ledger.js'
import { reconcileSeries } from '../../scripts/observatory/missions/reconcile.js'
import type { MissionRecord, StageRecord, Usage } from '../../scripts/observatory/missions/types.js'

type Result = ReturnType<typeof reconcileSeries>
type Event = Record<string, unknown>

const lab = 'lab-local'

function counts(input: Usage['input'], output = 0, cacheRead = 0, cacheWrite = 0): Usage {
  return { input, output, cacheRead, cacheWrite }
}

function raw(input: number | null, output: number | null = 0, cacheRead = 0, cacheWrite = 0) {
  return { input, output, cacheRead, cacheWrite }
}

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

function record(agent: string, arm: string, extra: Partial<MissionRecord> = {}): MissionRecord {
  return {
    schema: 'qa-mission/1',
    date: '2026-12-19',
    protocol: 'protocolo-sintetico',
    sha: 'b'.repeat(40),
    package: 'pacote',
    client: 'cliente',
    model: 'modelo',
    effort: { requested: 'medio', observed: 'medio' },
    configuration: 'cfg',
    product: 'produto-sintetico',
    delivery: 'entrega',
    family: 'familia',
    mission: 'missao-1',
    arm,
    pair: null,
    attempt: 1,
    agent,
    role: 'operator',
    stages: [stage('planning', counts(10, 5, 0, 2)), stage('execution', counts(4, 3, 1, 0))],
    verdict: 'correct',
    proven: true,
    humanMs: 0,
    interventions: 0,
    clientCost: { amount: 'not-measured', currency: null },
    ...extra,
  }
}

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

const child = { parent: 'ev-0', source: 'tool', tool: 'leitor', call: 'c-1', exit: 0 }
const events = [
  event(0, { usage: raw(10, 5, 0, 2) }),
  event(1, { ...child, usage: raw(99, 99, 99, 99) }),
  event(2, { turn: 2, stage: 'execution', usage: raw(4, 3, 1, 0) }),
]

function envelope(entry: MissionRecord, list: unknown[] = events, extra: Event = {}): Event {
  return {
    schema: eventsSchema,
    mission: entry.mission,
    attempt: entry.attempt,
    agent: entry.agent,
    environment: lab,
    binding: eventBinding(entry, lab),
    usageMode: 'incremental',
    events: list,
    ...extra,
  }
}

function expectation(entry: MissionRecord, extra: Event = {}): Event {
  return { agent: entry.agent, binding: eventBinding(entry, lab), events: 3, turns: 2, ...extra }
}

function manifest(entries: MissionRecord[], extra: Event = {}): Event {
  return {
    environment: lab,
    expected: entries.map((entry) => expectation(entry)),
    envelopes: entries.map((entry) => envelope(entry)),
    ...extra,
  }
}

function store(records: MissionRecord[]): Store {
  return { records, legacy: [], incompatible: [] }
}

const base = record('op-b1', 'B')
const rival = record('op-r1', 'R')

function economicLine(agent: string, arm: string) {
  return {
    agent,
    signal: 'economic',
    cause: null,
    functional: { mission: 'missao-1', attempt: 1, arm, verdict: 'correct', proven: true },
    events: 3,
    turns: 2,
    duplicates: 0,
    childUsage: 1,
    tokens: { input: 14, output: 8, cacheRead: 1, cacheWrite: 2, total: 25 },
  }
}

const economicSeries = {
  economic: true,
  environment: lab,
  agents: [economicLine('op-b1', 'B'), economicLine('op-r1', 'R')],
  causes: [],
  tokens: { input: 28, output: 16, cacheRead: 2, cacheWrite: 4, total: 50 },
}

/** Assert a withheld signal and return the cause with the given code. */
function blocked(result: Result, code: string, agent: string | null) {
  assert.equal(result.economic, false, JSON.stringify(result))
  assert.equal(result.tokens, null)
  const found = result.causes.find((item) => item.code === code && item.agent === agent)
  assert.ok(found, `${code} for ${String(agent)} in ${JSON.stringify(result.causes)}`)
  return found
}

function line(result: Result, agent: string) {
  const found = result.agents.find((item) => item.agent === agent)
  assert.ok(found, agent)
  return found
}

/** The functional outcome stays visible when the economic signal is withheld. */
function keepsFunctional(result: Result, agent: string) {
  const found = line(result, agent)
  assert.equal(found.signal, 'blocked')
  assert.equal(found.functional?.mission, 'missao-1')
  assert.equal(found.functional?.verdict, 'correct')
  assert.equal(found.functional?.proven, true)
}

test('reconcile gives per-agent root tokens and never adds child usage', () => {
  assert.deepEqual(reconcileSeries(store([base, rival]), manifest([base, rival])), economicSeries)
})

test('reconcile ignores judges outside the manifest and tolerates identical redeliveries', () => {
  const judge = record('judge-1', 'B', {
    role: 'judge',
    stages: [stage('judge-material', counts(1, 1, 1, 1))],
  })
  const withJudge = reconcileSeries(store([base, judge, rival]), manifest([base, rival]))
  assert.deepEqual(withJudge, economicSeries)
  const redelivered = [...events, events[2]]
  const input = manifest([base], { envelopes: [envelope(base, redelivered)] })
  const result = reconcileSeries(store([base]), input)
  assert.equal(result.economic, true)
  assert.equal(line(result, 'op-b1').duplicates, 1)
})

test('reconcile refuses malformed input before reading the ledger', () => {
  const good = manifest([base])
  const goodExpected = expectation(base)
  const malformed: unknown[] = [
    null,
    [],
    'texto',
    { ...good, extra: true },
    { environment: lab, expected: [goodExpected] },
    { ...good, environment: ' ' },
    { ...good, environment: 7 },
    { ...good, expected: {} },
    { ...good, envelopes: {} },
    { ...good, expected: [{ ...goodExpected, extra: 1 }] },
    { ...good, expected: [{ ...goodExpected, agent: '' }] },
    { ...good, expected: [{ ...goodExpected, binding: 'ABC' }] },
    { ...good, expected: [{ ...goodExpected, events: 0 }] },
    { ...good, expected: [{ ...goodExpected, turns: 1.5 }] },
    { ...good, expected: [{ ...goodExpected, turns: '2' }] },
    { ...good, expected: ['op-b1'] },
  ]
  for (const input of malformed) {
    assert.deepEqual(reconcileSeries(store([base]), input), {
      economic: false,
      environment: null,
      agents: [],
      causes: [{ code: 'invalid-input', agent: null, field: null, detail: null }],
      tokens: null,
    })
  }
})

test('reconcile refuses an empty series and repeated agents or bindings', () => {
  assert.equal(blocked(reconcileSeries(store([]), manifest([])), 'empty-series', null).field, null)
  const twice = manifest([base], { expected: [expectation(base), expectation(base)] })
  const result = reconcileSeries(store([base]), twice)
  blocked(result, 'duplicate-agent', 'op-b1')
  blocked(result, 'duplicate-binding', 'op-b1')
  assert.deepEqual(result.agents, [])
  const sameAgent = manifest([base, rival], {
    expected: [expectation(base), expectation(rival, { agent: 'op-b1' })],
  })
  const agentOnly = reconcileSeries(store([base, rival]), sameAgent)
  blocked(agentOnly, 'duplicate-agent', 'op-b1')
  assert.ok(!agentOnly.causes.some((item) => item.code === 'duplicate-binding'))
})

test('reconcile binds the manifest to the ledger record, environment, agent and role', () => {
  const otherLab = manifest([base], {
    expected: [expectation(base, { binding: eventBinding(base, 'lab-other') })],
  })
  const missing = reconcileSeries(store([base]), otherLab)
  assert.equal(blocked(missing, 'missing-record', 'op-b1').field, 'binding')
  assert.equal(line(missing, 'op-b1').functional, null)
  const renamed = manifest([base], { expected: [expectation(base, { agent: 'op-x' })] })
  const mismatch = blocked(reconcileSeries(store([base]), renamed), 'agent-mismatch', 'op-x')
  assert.equal(mismatch.detail, 'op-b1')
  const judge = record('judge-1', 'B', {
    role: 'judge',
    stages: [stage('judge-material', counts(1, 1, 1, 1))],
  })
  const judged = reconcileSeries(store([judge]), manifest([judge]))
  assert.equal(blocked(judged, 'not-operator', 'judge-1').detail, 'judge')
  const changed = record('op-b1', 'B', { date: '2026-12-18' })
  blocked(reconcileSeries(store([changed]), manifest([base])), 'missing-record', 'op-b1')
})

test('reconcile blocks mixed series, operator omissions and repeated ledger agents', () => {
  const foreign = record('op-r1', 'R', { client: 'outro-cliente' })
  const mixed = reconcileSeries(store([base, foreign]), manifest([base, foreign]))
  assert.equal(blocked(mixed, 'mixed-series', null).field, 'series')
  const extra = record('op-b2', 'B', { mission: 'missao-2' })
  const omitted = reconcileSeries(store([base, extra, rival]), manifest([base, rival]))
  assert.equal(blocked(omitted, 'unexpected-operator', 'op-b2').detail, 'missao-2')
  assert.equal(line(omitted, 'op-b1').signal, 'economic')
  const again = record('op-b1', 'B', { attempt: 2 })
  const repeated = reconcileSeries(store([base, again]), manifest([base]))
  blocked(repeated, 'duplicate-agent', 'op-b1')
  keepsFunctional(repeated, 'op-b1')
  const otherSeries = record('op-z1', 'Z', { client: 'outro-cliente' })
  assert.equal(reconcileSeries(store([base, otherSeries]), manifest([base])).economic, true)
})

test('reconcile blocks unreadable, unexpected, repeated and missing envelopes', () => {
  const unreadable = manifest([base], { envelopes: [envelope(base), 'texto'] })
  assert.equal(
    blocked(reconcileSeries(store([base]), unreadable), 'invalid-envelope', null).detail,
    '1',
  )
  const noBinding = manifest([base], { envelopes: [{ ...envelope(base), binding: 3 }] })
  const unbound = reconcileSeries(store([base]), noBinding)
  blocked(unbound, 'invalid-envelope', null)
  blocked(unbound, 'missing-envelope', 'op-b1')
  const stray = manifest([base], { envelopes: [envelope(base), envelope(rival)] })
  const unexpected = reconcileSeries(store([base, rival]), stray)
  blocked(unexpected, 'unexpected-envelope', null)
  const duplicated = manifest([base], { envelopes: [envelope(base), envelope(base)] })
  const twice = reconcileSeries(store([base]), duplicated)
  blocked(twice, 'duplicate-envelope', 'op-b1')
  keepsFunctional(twice, 'op-b1')
  const absent = reconcileSeries(store([base, rival]), {
    ...manifest([base, rival]),
    envelopes: [envelope(base)],
  })
  blocked(absent, 'missing-envelope', 'op-r1')
  keepsFunctional(absent, 'op-r1')
  assert.equal(line(absent, 'op-b1').signal, 'economic')
})

test('reconcile blocks an envelope from another environment or with invalid events', () => {
  const moved = manifest([base], { envelopes: [envelope(base, events, { environment: 'lab-x' })] })
  blocked(reconcileSeries(store([base]), moved), 'environment-mismatch', 'op-b1')
  const impostor = manifest([base], { envelopes: [envelope(base, events, { agent: 'op-x' })] })
  const identity = blocked(reconcileSeries(store([base]), impostor), 'events-blocked', 'op-b1')
  assert.deepEqual([identity.detail, identity.field], ['identity-mismatch', 'agent'])
  const gap = [events[0], events[2]]
  const hole = manifest([base], { envelopes: [envelope(base, gap)] })
  const sequence = reconcileSeries(store([base]), hole)
  assert.equal(blocked(sequence, 'events-blocked', 'op-b1').detail, 'sequence-gap')
  keepsFunctional(sequence, 'op-b1')
  assert.equal(line(sequence, 'op-b1').tokens, null)
})

test('reconcile binds the expected event and turn counts, including a truncated tail', () => {
  const short = manifest([base], { envelopes: [envelope(base, events.slice(0, 2))] })
  const lostTurn = blocked(reconcileSeries(store([base]), short), 'event-count-mismatch', 'op-b1')
  assert.equal(lostTurn.detail, '3:2')
  const tail = event(3, { ...child, parent: 'ev-2', turn: 2, stage: 'execution', call: 'c-2' })
  const longer = manifest([base], { expected: [expectation(base, { events: 4 })] })
  const lostTail = blocked(reconcileSeries(store([base]), longer), 'event-count-mismatch', 'op-b1')
  assert.equal(lostTail.detail, '4:3')
  const full = { ...longer, envelopes: [envelope(base, [...events, tail])] }
  assert.equal(reconcileSeries(store([base]), full).economic, true)
  const moreTurns = manifest([base], { expected: [expectation(base, { turns: 3 })] })
  const turns = blocked(reconcileSeries(store([base]), moreTurns), 'turn-count-mismatch', 'op-b1')
  assert.equal(turns.detail, '3:2')
  const fewer = manifest([base], { expected: [expectation(base, { events: 2 })] })
  blocked(reconcileSeries(store([base]), fewer), 'event-count-mismatch', 'op-b1')
})

test('reconcile blocks stage mismatches, partial or missing comparisons and absent counters', () => {
  const stages = (planning: Usage, execution: Usage, extra: StageRecord[] = []) => [
    stage('planning', planning),
    stage('execution', execution),
    ...extra,
  ]
  const cases: [MissionRecord, unknown[], string, string][] = [
    [
      record('op-b1', 'B', { stages: stages(counts(10, 5, 0, 2), counts(5, 3, 1, 0)) }),
      events,
      'stage-mismatch',
      'execution',
    ],
    [
      record('op-b1', 'B', { stages: stages(counts('not-measured', 5, 0, 2), counts(4, 3, 1)) }),
      events,
      'stage-partial',
      'planning',
    ],
    [
      record('op-b1', 'B', {
        stages: stages(counts(10, 5, 0, 2), counts(4, 3, 1, 0), [stage('report', counts(1))]),
      }),
      events,
      'stage-not-compared',
      'report',
    ],
    [
      base,
      [events[0], events[1], event(2, { turn: 2, stage: 'execution', usage: raw(null, 3, 1) })],
      'missing-counter',
      'input',
    ],
    [
      base,
      [event(0), events[1], event(2, { turn: 2, stage: 'execution' })],
      'missing-cost',
      'usage',
    ],
  ]
  for (const [entry, list, code, field] of cases) {
    const input = manifest([entry], { envelopes: [envelope(entry, list)] })
    const result = reconcileSeries(store([entry]), input)
    assert.equal(blocked(result, code, 'op-b1').field, field)
    keepsFunctional(result, 'op-b1')
  }
})

function ledger(root: string): Map<string, string> {
  const folder = missionFolder(root)
  return new Map<string, string>(
    readdirSync(folder)
      .sort()
      .map((name) => [name, readFileSync(join(folder, name), 'utf8')]),
  )
}

test('an unknown ledger schema blocks economics but preserves the known verdict', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'missions-schema-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  writeFileSync(join(root, 'records.json'), JSON.stringify([base]))
  runMissions(root, ['import', 'records.json'])
  const folder = missionFolder(root)
  const input = manifest([base])
  writeFileSync(join(root, 'manifest.json'), JSON.stringify(input))
  const original = reconcileSeries(readStore(folder), input)
  assert.equal(original.economic, true)
  writeFileSync(join(folder, 'unknown.json'), JSON.stringify({ schema: 'qa-mission/99' }))
  const result = reconcileSeries(readStore(folder), input)
  assert.equal(result.economic, false)
  assert.equal(result.tokens, null)
  assert.deepEqual(
    result.causes.map((item) => item.code),
    ['incompatible-ledger'],
  )
  assert.deepEqual(result.agents[0]?.functional, original.agents[0]?.functional)
  assert.deepEqual(runMissions(root, ['reconcile', 'manifest.json']), result)
})

test('the measure command reconciles B and R without touching the ledger', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'missions-reconcile-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  writeFileSync(join(root, 'B.json'), JSON.stringify([base]))
  writeFileSync(join(root, 'R.json'), JSON.stringify([rival]))
  writeFileSync(join(root, 'manifest.json'), JSON.stringify(manifest([base, rival])))
  for (const file of ['B.json', 'R.json']) {
    assert.deepEqual(runMissions(root, ['import', file]), { added: 1, duplicates: 0 })
    assert.deepEqual(runMissions(root, ['import', file]), { added: 0, duplicates: 1 })
  }
  const before = ledger(root)
  assert.deepEqual(runMissions(root, ['reconcile', 'manifest.json']), economicSeries)
  assert.deepEqual(ledger(root), before)

  const folder = missionFolder(root)
  const removed = [...before].filter(([, content]) => content.includes('"arm":"R"'))
  assert.equal(removed.length, 1)
  for (const [name] of removed) rmSync(join(folder, name))
  const without = reconcileSeries(store([base]), manifest([base, rival]))
  blocked(without, 'missing-record', 'op-r1')
  assert.equal(line(without, 'op-b1').signal, 'economic')
  assert.equal(line(without, 'op-r1').functional, null)
  assert.deepEqual(runMissions(root, ['reconcile', 'manifest.json']), without)
  assert.ok(runMissions(root, ['report']))
  assert.ok(runMissions(root, ['dashboard']))

  assert.deepEqual(runMissions(root, ['import', 'R.json']), { added: 1, duplicates: 0 })
  assert.deepEqual(ledger(root), before)
  assert.deepEqual(runMissions(root, ['reconcile', 'manifest.json']), economicSeries)
  assert.deepEqual(ledger(root), before)
  assert.throws(() => runMissions(root, ['reconcile']), /reconcile <file\.json>/)
  assert.throws(() => runMissions(root, ['reconcile', 'a', 'b']), /report \[arm\]/)
  assert.throws(() => runMissions(root, ['reconcile', 'absent.json']), /Cannot read JSON/)
})
