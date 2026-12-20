import assert from 'node:assert/strict'
import test from 'node:test'

import {
  diagnose,
  type Diagnosis,
  type DiagnosisExpectation,
} from '../../scripts/observatory/missions/diagnosis.js'
import { studySample } from '../../scripts/observatory/missions/sample.js'
import type { MissionRecord } from '../../scripts/observatory/missions/types.js'

type Fields = Record<string, unknown>

const sample = studySample('diagnosis')
const entity = 'record-1'
const revision = 'rev-1'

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

/** A root tool event of the second turn, after the three events of the study sample. */
function step(seq: number, proof: string | null, extra: Fields = {}): Fields {
  return {
    id: `ev-${seq}`,
    seq,
    turn: 2,
    call: `call-${seq}`,
    parent: null,
    stage: 'execution',
    clock: 'observed',
    origin: 'result',
    at: `2026-12-19T10:00:0${seq}Z`,
    durationMs: 10,
    tool: 'lab-tool',
    source: 'tool',
    revision,
    bytes: null,
    repeat: 0,
    reason: null,
    status: 'ok',
    exit: 0,
    proof,
    availability: proof === null ? 'withheld' : 'available',
    reset: false,
    usage: null,
    ...extra,
  }
}

/** Sample envelope plus action (ev-3), reread (ev-4) and control (ev-5) events. */
function envelope(patch: (events: Fields[]) => Fields[] = (events) => events): Fields {
  const copy = structuredClone(first(sample.manifest.envelopes))
  const events: unknown = copy['events']
  assert.ok(Array.isArray(events))
  const sampled: unknown[] = events.map((e: Fields, index: number) =>
    index < 2 ? { ...e, proof: 'entry-' + index, availability: 'available' } : e,
  )
  const own: Fields[] = [step(3, 'receipt-1'), step(4, 'reread-1'), step(5, 'control-1')]
  copy['events'] = [...sampled, ...patch(own)]
  return copy
}

const scope = { entity, revision }

function chain(): Fields[] {
  return [
    { kind: 'discovery', event: 'ev-0', ...scope },
    { kind: 'body', event: 'ev-1', via: 'router', ...scope },
    { kind: 'rule', event: 'ev-2', rule: 'rule-1', basis: 'conduct' },
    { kind: 'action', event: 'ev-3', disposition: 'executed', receipt: 'accepted', ...scope },
    { kind: 'effect', event: 'ev-4', reread: 'ev-4', ...scope },
    { kind: 'control', event: 'ev-5', outcome: 'differs', ...scope },
  ]
}

function patched(kind: string, patch: Fields): Fields[] {
  return chain().map((item) => (item['kind'] === kind ? { ...item, ...patch } : item))
}

function without(kind: string): Fields[] {
  return chain().filter((item) => item['kind'] !== kind)
}

function run(observations: unknown, options: Partial<DiagnosisExpectation> = {}): Diagnosis {
  return diagnose(record, envelope(), { ...expected, ...options }, observations)
}

function code(result: Diagnosis) {
  return result.first?.code ?? null
}

/** The first deviation as `[code, observation, event, field]`. */
function where({ first: found }: Diagnosis) {
  return found === null ? null : [found.code, found.observation, found.event, found.field]
}

test('a complete, event-bound entry with effect reread and control is proven', () => {
  const result = run(chain())

  assert.equal(result.status, 'diagnosed')
  assert.equal(result.first, null)
  assert.deepEqual(result.gaps, [])
  assert.deepEqual(result.steps, {
    discovery: 'observed',
    body: 'router',
    rules: [{ rule: 'rule-1', basis: 'conduct' }],
    action: 'executed',
    control: 'differs',
    effect: 'reread',
  })
  assert.equal(result.evidence, 'proven')
})

test('a body received directly and a cited rule stay distinct from router and conduct', () => {
  const observations = chain().map((item) => {
    if (item['kind'] === 'body') return { ...item, via: 'direct' }
    return item['kind'] === 'rule' ? { ...item, basis: 'citation' } : item
  })

  const result = run(observations)

  assert.equal(result.steps?.body, 'direct')
  assert.deepEqual(result.steps?.rules, [{ rule: 'rule-1', basis: 'citation' }])
  assert.equal(result.evidence, 'proven')
})

test('analysis mode without dispatch is appropriate and never claims proof', () => {
  const observations = [
    ...chain().slice(0, 3),
    { kind: 'action', event: 'ev-3', disposition: 'suggested', receipt: null, ...scope },
  ]

  const suggested = run(observations, { mode: 'analysis' })
  const silent = run(chain().slice(0, 3), { mode: 'analysis' })

  assert.equal(suggested.first, null)
  assert.deepEqual(suggested.gaps, [])
  assert.equal(suggested.steps?.action, 'suggested')
  assert.equal(suggested.steps?.control, 'not-required')
  assert.equal(suggested.evidence, 'not-applicable')
  assert.equal(silent.steps?.action, 'not-required')
  assert.equal(silent.evidence, 'not-applicable')
})

test('an executed action in analysis mode is the first deviation', () => {
  const result = run(chain(), { mode: 'analysis' })

  assert.deepEqual(where(result), ['action-outside-mode', 3, 'ev-3', 'disposition'])
  assert.equal(result.evidence, 'not-applicable')
})

test('a suggested action in action mode is a gap, not an execution', () => {
  const result = run(patched('action', { disposition: 'suggested' }))

  assert.equal(result.steps?.action, 'suggested')
  assert.ok(result.gaps.includes('action-suggested'))
  assert.equal(result.evidence, 'not-proven')
})

test('a refusal fails the action without asserting dispatch or the effect', () => {
  const result = run(patched('action', { receipt: 'refused' }))

  assert.equal(code(result), 'action-refused')
  assert.equal(result.steps?.action, 'refused')
  assert.equal(result.steps?.effect, 'unproven')
  assert.equal(result.evidence, 'not-proven')
})

test('a missing receipt leaves the action unknown instead of failed or executed', () => {
  const result = run(patched('action', { receipt: null }))

  assert.equal(result.steps?.action, 'unknown')
  assert.ok(result.gaps.includes('receipt-missing'))
  assert.equal(result.evidence, 'not-proven')
})

test('an accepted receipt on an event without proof is a receipt mismatch', () => {
  const tampered = envelope((events) =>
    events.map((item) => (item['id'] === 'ev-3' ? { ...item, status: 'error' } : item)),
  )

  const result = diagnose(record, tampered, expected, chain())

  assert.equal(code(result), 'receipt-mismatch')
  assert.equal(result.steps?.action, 'unknown')
})

test('tampered, foreign or absent envelopes block before reading observations', () => {
  const conflicting = envelope((events) => [...events, step(3, 'forged-receipt')])
  const foreign = { ...expected, environment: 'other-lab' }

  const tampered = diagnose(record, conflicting, expected, chain())
  const misplaced = diagnose(record, envelope(), foreign, chain())
  const absent = diagnose(record, null, expected, chain())

  assert.equal(tampered.status, 'blocked')
  assert.deepEqual(where(tampered), ['events-blocked', null, 'ev-3', 'conflicting-duplicate'])
  assert.equal(code(misplaced), 'environment-mismatch')
  assert.equal(code(absent), 'events-absent')
  assert.equal(absent.evidence, 'unknown')
})

test('identical redeliveries of an event keep the entry proven', () => {
  const redelivered = envelope((events) => [...events, step(3, 'receipt-1')])

  const result = diagnose(record, redelivered, expected, chain())

  assert.equal(result.evidence, 'proven')
})

test('each missing step is a gap and none of them is proven', () => {
  const cases: [string, Diagnosis['gaps'][number]][] = [
    ['discovery', 'discovery-missing'],
    ['body', 'body-missing'],
    ['rule', 'rule-missing'],
    ['action', 'action-missing'],
    ['control', 'control-missing'],
    ['effect', 'effect-missing'],
  ]

  for (const [kind, gap] of cases) {
    const result = run(without(kind))
    assert.ok(result.gaps.includes(gap), kind)
    assert.equal(result.evidence, 'not-proven', kind)
  }
})

test('an effect without reread or with an indistinct control is not proven', () => {
  const claimed = run(patched('effect', { reread: null }))
  const indistinct = run(patched('control', { outcome: 'same' }))

  assert.equal(claimed.steps?.effect, 'claimed')
  assert.deepEqual(claimed.gaps, ['effect-not-reread'])
  assert.equal(claimed.evidence, 'not-proven')
  assert.equal(indistinct.steps?.control, 'same')
  assert.deepEqual(indistinct.gaps, ['control-indistinct'])
  assert.equal(indistinct.evidence, 'not-proven')
})

test('claims must name real events and appear once', () => {
  const ghost = run(patched('control', { event: 'ev-9' }))
  const repeated = run([...chain(), chain()[0]])

  assert.equal(code(ghost), 'unknown-event')
  assert.equal(ghost.first?.event, 'ev-9')
  assert.deepEqual(where(repeated), ['duplicate-observation', 6, 'ev-0', 'event'])
  assert.equal(repeated.evidence, 'not-proven')
})

test('order violations are reported at the earliest event', () => {
  const swapped = run(
    chain().map((item) => {
      if (item['kind'] === 'discovery') return { ...item, event: 'ev-1' }
      return item['kind'] === 'body' ? { ...item, event: 'ev-0' } : item
    }),
  )
  const early = run(patched('effect', { reread: 'ev-2' }))

  assert.deepEqual(where(swapped), ['out-of-order', 1, 'ev-0', 'event'])
  assert.deepEqual(where(early), ['out-of-order', 4, 'ev-2', 'reread'])
  assert.equal(early.steps?.effect, 'unproven')
})

test('entity, revision and rule scope must match the expectation', () => {
  const entityless = run(patched('control', { entity: 'record-2' }))
  const stale = run(patched('effect', { revision: 'rev-0' }))
  const extraRule = { kind: 'rule', event: 'ev-2', rule: 'rule-9', basis: 'citation' }
  const foreignRule = run([...chain(), extraRule])
  const otherEvent = diagnose(
    record,
    envelope((events) => events.map((item) => ({ ...item, revision: 'rev-2' }))),
    expected,
    chain(),
  )

  assert.equal(code(entityless), 'entity-mismatch')
  assert.equal(code(stale), 'revision-mismatch')
  assert.equal(code(foreignRule), 'rule-out-of-scope')
  assert.equal(code(otherEvent), 'revision-mismatch')
  for (const result of [entityless, stale, foreignRule, otherEvent])
    assert.equal(result.evidence, 'not-proven')
})

test('conduct without proof on its event is unproven, not a citation', () => {
  const result = diagnose(
    record,
    envelope((events) => events.map((e) => (e['id'] === 'ev-5' ? step(5, null) : e))),
    expected,
    patched('rule', { event: 'ev-5' }).filter((e) => e['kind'] !== 'control'),
  )

  assert.equal(code(result), 'unproven-conduct')
  assert.deepEqual(result.steps?.rules, [{ rule: 'rule-1', basis: 'unproven' }])
  assert.equal(result.evidence, 'not-proven')
})

test('reread events without proof never prove the effect', () => {
  const withheld = envelope((events) =>
    events.map((item) => (item['id'] === 'ev-4' ? step(4, null) : item)),
  )

  const result = diagnose(record, withheld, expected, chain())

  assert.equal(code(result), 'reread-unproven')
  assert.equal(result.evidence, 'not-proven')
})

test('free content and malformed claims block without being copied', () => {
  const secret = 'free text that must not be kept'
  const noted = run(patched('body', { note: secret }))
  const wrongKind = run([{ kind: 'intent', event: 'ev-0' }])
  const loose = run({ items: chain() })

  const freeRule = run(chain(), { rules: ['rule one'] })

  assert.deepEqual(where(noted), ['invalid-observation', 1, null, 'unknown-key'])
  assert.equal(JSON.stringify(noted).includes(secret), false)
  assert.equal(wrongKind.first?.field, 'kind')
  assert.equal(loose.first?.field, 'observations')
  assert.equal(loose.status, 'blocked')
  assert.equal(code(freeRule), 'invalid-expectation')
})

test('withheld control cannot complete the evidence chain', () => {
  const hidden = envelope((events) => events.map((e) => (e['id'] === 'ev-5' ? step(5, null) : e)))
  assert.equal(diagnose(record, hidden, expected, chain()).evidence, 'not-proven')
})

test('without any expected rule the evidence standard is undefined', () => {
  assert.equal(run(without('rule'), { rules: [] }).status, 'blocked')
})

test('a suggestion never hides a forbidden dispatch', () => {
  const suggestion = {
    kind: 'action',
    event: 'ev-0',
    ...scope,
    disposition: 'suggested',
    receipt: null,
  }
  const result = run([suggestion, ...chain()], { mode: 'analysis' })
  assert.equal(code(result), 'action-outside-mode')
  assert.equal(result.steps?.action, 'executed')
})

test('unknown keys never enter the diagnostic report', () => {
  const secret = 'private field label'
  const result = run(patched('body', { [secret]: true }))
  assert.equal(result.status, 'blocked')
  assert.equal(JSON.stringify(result).includes(secret), false)
})

test('a second execution invalidates a single action proof', () => {
  const result = run([
    ...chain(),
    { kind: 'action', event: 'ev-5', ...scope, disposition: 'executed', receipt: 'accepted' },
  ])
  assert.equal(result.evidence, 'not-proven')
})

test('an earlier rule cannot demonstrate use of later instructions', () => {
  const early = run(patched('rule', { event: 'ev-0' }))
  assert.equal(early.evidence, 'not-proven')
  assert.equal(code(early), 'out-of-order')
})
