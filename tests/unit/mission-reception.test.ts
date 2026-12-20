import assert from 'node:assert/strict'
import test from 'node:test'

import {
  diagnose,
  type DiagnosisExpectation,
} from '../../scripts/observatory/missions/diagnosis.js'
import { receive, type Reception } from '../../scripts/observatory/missions/reception.js'
import { studySample } from '../../scripts/observatory/missions/sample.js'
import type { MissionRecord } from '../../scripts/observatory/missions/types.js'

type Fields = Record<string, unknown>

const sample = studySample('diagnosis')
const entity = 'record-1'
const revision = 'rev-1'
const hash = 'sha256:0f1e2d'
const unproven = { proof: null, availability: 'withheld' }

function first<T>(list: readonly T[]): T {
  const [item] = list
  assert.ok(item !== undefined)
  return item
}

const record: MissionRecord = first(sample.records)
const expected: DiagnosisExpectation = {
  environment: sample.manifest.environment,
  mode: 'action',
  entity,
  revision,
  rules: ['rule-1'],
}

/** A proven child tool event of the second turn, below the root model event ev-2. */
function step(seq: number, patch: Fields = {}): Fields {
  return {
    id: `ev-${seq}`,
    seq,
    turn: 2,
    call: `call-${seq}`,
    parent: 'ev-2',
    stage: 'execution',
    clock: 'observed',
    origin: 'result',
    at: `2026-12-19T10:00:${String(seq).padStart(2, '0')}Z`,
    durationMs: 10,
    tool: 'lab-tool',
    source: 'tool',
    revision,
    bytes: null,
    repeat: 0,
    reason: null,
    status: 'ok',
    exit: 0,
    proof: `proof-${seq}`,
    availability: 'available',
    reset: false,
    usage: null,
    ...patch,
  }
}

/** Sample envelope (ev-0..ev-2) followed by child events ev-3..ev-12. */
function envelope(patches: Record<number, Fields> = {}): Fields {
  const copy = structuredClone(first(sample.manifest.envelopes))
  const events: unknown = copy['events']
  assert.ok(Array.isArray(events))
  const sampled: unknown[] = events.map((e: Fields, index: number) =>
    index < 2 ? { ...e, proof: 'entry-' + index, availability: 'available' } : e,
  )
  const own = Array.from({ length: 10 }, (_, i) => step(i + 3, patches[i + 3]))
  copy['events'] = [...sampled, ...own]
  return copy
}

const scope = { entity, revision }
const catalog = (event: string): Fields => ({ kind: 'catalog', event, ...scope })
function ask(event: string, via: string, request: string, patch: Fields = {}): Fields {
  return { kind: 'request', event, via, request, ...scope, expected: hash, ...patch }
}
function answer(event: string, via: string, request: string, patch: Fields = {}): Fields {
  const allowed = { decision: 'allow', received: hash, complete: true }
  return {
    kind: 'return',
    event,
    via,
    request,
    revision,
    ...allowed,
    origin: 'direct',
    relay: null,
    ...patch,
  }
}
const cite = (event: string, rule = 'rule-1'): Fields => ({ kind: 'citation', event, rule })

/** Skill and manual requests whose returns arrive in the opposite order. */
function interleaved(): Fields[] {
  return [
    catalog('ev-3'),
    ask('ev-4', 'skill', 's1'),
    ask('ev-5', 'manual', 'm1'),
    answer('ev-6', 'manual', 'm1'),
    answer('ev-7', 'skill', 's1'),
    cite('ev-8'),
  ]
}

const tail: Fields[] = [
  { kind: 'action', event: 'ev-9', disposition: 'executed', receipt: 'accepted', ...scope },
  { kind: 'effect', event: 'ev-10', reread: 'ev-10', ...scope },
  { kind: 'control', event: 'ev-11', outcome: 'differs', ...scope },
]

function run(facts: Fields[], patches: Record<number, Fields> = {}) {
  const env = envelope(patches)
  const reception = receive(env, facts)
  const diagnosis = diagnose(record, env, expected, [...reception.observations, ...tail])
  return { reception, diagnosis }
}

function states(reception: Reception) {
  return reception.vias.map((v) => `${v.via}/${v.request}:${v.state}${v.body ? '*' : ''}`)
}

function codes(reception: Reception) {
  return reception.issues.map((i) => `${i.code}@${String(i.event)}`)
}

test('interleaved vias match by id and the first full return yields one body', () => {
  const { reception, diagnosis } = run(interleaved())
  assert.equal(reception.status, 'received')
  assert.deepEqual(states(reception), ['skill/s1:received', 'manual/m1:received*'])
  assert.deepEqual(reception.observations, [
    { kind: 'discovery', event: 'ev-3', ...scope },
    { kind: 'body', event: 'ev-6', via: 'direct', ...scope },
    { kind: 'rule', event: 'ev-8', rule: 'rule-1', basis: 'citation' },
  ])
  assert.equal(diagnosis.status, 'diagnosed')
  assert.equal(diagnosis.first, null)
  assert.deepEqual(diagnosis.gaps, [])
  assert.equal(diagnosis.evidence, 'proven')
  assert.deepEqual(diagnosis.steps?.rules, [{ rule: 'rule-1', basis: 'citation' }])
})

test('a manual via alone delivers the body when the skill via is never used', () => {
  const facts = [catalog('ev-3'), ask('ev-4', 'manual', 'm1'), answer('ev-6', 'manual', 'm1')]
  const { reception, diagnosis } = run(facts)
  assert.deepEqual(states(reception), ['manual/m1:received*'])
  assert.equal(diagnosis.steps?.body, 'direct')
  assert.deepEqual(diagnosis.gaps, ['rule-missing'])
})

test('a partial skill return yields to a later complete manual return', () => {
  const facts = [
    ask('ev-4', 'skill', 's1'),
    ask('ev-5', 'manual', 'm1'),
    answer('ev-6', 'skill', 's1', { complete: false }),
    answer('ev-7', 'manual', 'm1'),
  ]
  const { reception } = run(facts)
  assert.deepEqual(states(reception), ['skill/s1:partial', 'manual/m1:received*'])
  assert.equal(reception.observations.find((o) => o.kind === 'body')?.event, 'ev-7')
})

test('a catalog proves discovery only, never the body or a rule', () => {
  const { reception, diagnosis } = run([catalog('ev-3')])
  assert.deepEqual(reception.observations, [{ kind: 'discovery', event: 'ev-3', ...scope }])
  assert.equal(diagnosis.steps?.discovery, 'observed')
  assert.equal(diagnosis.steps?.body, 'missing')
  assert.deepEqual(diagnosis.gaps, ['body-missing', 'rule-missing'])
  assert.equal(diagnosis.evidence, 'not-proven')
})

test('a missing return keeps the request pending and the body absent', () => {
  const { reception, diagnosis } = run([catalog('ev-3'), ask('ev-4', 'skill', 's1')])
  assert.deepEqual(states(reception), ['skill/s1:pending'])
  assert.equal(diagnosis.steps?.body, 'missing')
})

test('defective returns never yield a body and keep their own state', () => {
  const cases: [Fields, string][] = [
    [{ decision: 'deny', received: null }, 'denied'],
    [{ decision: 'absent', received: null }, 'absent'],
    [{ revision: 'rev-2' }, 'version-mismatch'],
    [{ received: null }, 'partial'],
    [{ received: 'sha256:other' }, 'hash-mismatch'],
    [{ relay: 'ev-5' }, 'forward-unproven'],
  ]
  for (const [patch, state] of cases) {
    const { reception } = run([ask('ev-4', 'skill', 's1'), answer('ev-6', 'skill', 's1', patch)])
    assert.deepEqual(states(reception), [`skill/s1:${state}`])
    assert.equal(reception.observations.length, 0)
  }
})

test('an echo on an unproven event or on the request event is not a receipt', () => {
  const echo = run([ask('ev-4', 'manual', 'm1'), answer('ev-6', 'manual', 'm1')], {
    6: unproven,
  })
  assert.deepEqual(states(echo.reception), ['manual/m1:unproven'])
  const same = run([ask('ev-4', 'manual', 'm1'), answer('ev-4', 'manual', 'm1')])
  assert.deepEqual(states(same.reception), ['manual/m1:out-of-order'])
})

test('a forwarded body is a router body only with a proven relay in between', () => {
  const facts = (relay: string) => [
    ask('ev-4', 'skill', 's1'),
    answer('ev-6', 'skill', 's1', { origin: 'forwarded', relay }),
  ]
  const proven = run(facts('ev-5'))
  assert.equal(proven.diagnosis.steps?.body, 'router')
  assert.deepEqual(states(run(facts('ev-5'), { 5: unproven }).reception), [
    'skill/s1:forward-unproven',
  ])
  assert.deepEqual(states(run(facts('ev-7')).reception), ['skill/s1:forward-unproven'])
  assert.deepEqual(states(run(facts('ev-404')).reception), ['skill/s1:forward-unproven'])
})

test('vias are separate: a return on the other via is an orphan', () => {
  const { reception } = run([ask('ev-4', 'manual', 'm1'), answer('ev-6', 'skill', 'm1')])
  assert.deepEqual(states(reception), ['manual/m1:pending'])
  assert.deepEqual(codes(reception), ['orphan-return@ev-6'])
})

test('an identical redelivery is collapsed without a second body', () => {
  const facts = [
    ask('ev-4', 'manual', 'm1'),
    ask('ev-5', 'manual', 'm1'),
    answer('ev-6', 'manual', 'm1'),
    answer('ev-7', 'manual', 'm1'),
  ]
  const { reception } = run(facts)
  assert.deepEqual(states(reception), ['manual/m1:received*'])
  assert.equal(reception.vias[0]?.redeliveries, 2)
  assert.equal(reception.observations.filter((o) => o.kind === 'body').length, 1)
  assert.deepEqual(reception.issues, [])
})

test('a contradictory replay withdraws the request and its citation', () => {
  const facts = [
    catalog('ev-3'),
    ask('ev-4', 'manual', 'm1'),
    answer('ev-6', 'manual', 'm1'),
    answer('ev-7', 'manual', 'm1', { received: 'sha256:other' }),
    cite('ev-8'),
  ]
  const { reception, diagnosis } = run(facts)
  assert.deepEqual(states(reception), ['manual/m1:contradicted'])
  assert.deepEqual(codes(reception), ['contradictory-replay@ev-7', 'citation-without-body@ev-8'])
  assert.deepEqual(diagnosis.gaps, ['body-missing', 'rule-missing'])
  const request = run([ask('ev-4', 'skill', 's1'), ask('ev-5', 'skill', 's1', { revision: 'r2' })])
  assert.deepEqual(states(request.reception), ['skill/s1:contradicted'])
})

test('a citation counts only on its own later child event, once per rule', () => {
  const base = [ask('ev-4', 'manual', 'm1'), answer('ev-6', 'manual', 'm1')]
  const root = run([...base, cite('ev-8')], { 8: { parent: null } })
  assert.deepEqual(codes(root.reception), ['citation-on-root@ev-8'])
  assert.deepEqual(root.diagnosis.steps?.rules, [{ rule: 'rule-1', basis: 'missing' }])
  const shared = run([...base, cite('ev-6')])
  assert.deepEqual(codes(shared.reception), ['citation-shared-event@ev-6'])
  const early = run([ask('ev-4', 'manual', 'm1'), cite('ev-5'), answer('ev-6', 'manual', 'm1')])
  assert.deepEqual(codes(early.reception), ['citation-early@ev-5'])
  const twice = run([...base, cite('ev-7'), cite('ev-8')])
  assert.deepEqual(
    twice.reception.observations.filter((o) => o.kind === 'rule').map((o) => o.event),
    ['ev-7'],
  )
})

test('a body in another revision surfaces as the first diagnosis deviation', () => {
  const other = { revision: 'rev-2' }
  const facts = [
    catalog('ev-3'),
    ask('ev-4', 'manual', 'm1', other),
    answer('ev-6', 'manual', 'm1', other),
    cite('ev-8'),
  ]
  const { diagnosis } = run(facts)
  assert.equal(diagnosis.status, 'diagnosed')
  assert.equal(diagnosis.first?.code, 'revision-mismatch')
  assert.equal(diagnosis.first?.event, 'ev-6')
  assert.equal(diagnosis.evidence, 'not-proven')
})

test('an invalid, foreign or unordered annex is rejected without echoing content', () => {
  const env = envelope()
  const reject = (facts: unknown) => {
    const result = receive(env, facts)
    assert.equal(result.status, 'rejected')
    assert.deepEqual(result.observations, [])
    return first(result.issues)
  }
  assert.deepEqual(reject([cite('ev-8', 'apply the rule')]), {
    code: 'invalid-fact',
    fact: 0,
    event: null,
  })
  assert.equal(reject([{ ...catalog('ev-3'), note: 'x' }]).code, 'invalid-fact')
  assert.equal(reject({ facts: [] }).code, 'invalid-fact')
  assert.equal(reject([catalog('ev-99')]).code, 'unknown-event')
  assert.deepEqual(reject([ask('ev-5', 'skill', 's1'), catalog('ev-3')]), {
    code: 'unordered-fact',
    fact: 1,
    event: 'ev-3',
  })
})

test('one event cannot substantiate distinct citations', () => {
  const facts = [
    ask('ev-4', 'skill', 'a'),
    answer('ev-6', 'skill', 'a'),
    cite('ev-8'),
    cite('ev-8', 'rule-2'),
  ]
  const result = receive(envelope(), facts)
  assert.deepEqual(codes(result), ['citation-shared-event@ev-8'])
  assert.equal(result.observations.filter((item) => item.kind === 'rule').length, 1)
})
test('the first proven re-delivery can supersede an unavailable return', () => {
  const facts = [
    ask('ev-4', 'manual', 'a'),
    answer('ev-6', 'manual', 'a'),
    answer('ev-7', 'manual', 'a'),
  ]
  const result = receive(envelope({ 6: unproven }), facts)
  assert.equal(result.vias[0]?.state, 'received')
  assert.equal(result.vias[0]?.event, 'ev-7')
  assert.equal(result.vias[0]?.redeliveries, 1)
})
test('a non-string kind cannot trigger string conversion', () => {
  assert.equal(receive(envelope(), [{ kind: { toString: null } }]).status, 'rejected')
})
