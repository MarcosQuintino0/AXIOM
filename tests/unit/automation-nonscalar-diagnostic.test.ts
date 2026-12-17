import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { reconcile } from '../../src/modules/automation/diagnostics/attempts.js'
import { diagnoseDoctor } from '../../src/modules/automation/diagnostics/doctor.js'
import { diagnoseForensics } from '../../src/modules/automation/diagnostics/forensics.js'
import { diagnosticsCommand } from '../../src/modules/automation/diagnostics/index.js'
import type {
  Batch,
  DoctorInput,
  ForensicsInput,
  Observation,
  ObservedValue,
  Scalar,
  Scope,
  Subject,
  Terminal,
  TraceEvent,
} from '../../src/modules/automation/diagnostics/types.js'
import {
  isDiagnosticBatch,
  requireDoctorInput,
  requireForensicsInput,
} from '../../src/modules/automation/diagnostics/validation.js'

const scope: Scope = {
  organization: 'example',
  product: 'calendar',
  environment: 'isolated-lab',
  project: 'calendar-api',
  profile: 'api',
  testRevision: 'spec-v1',
}
const reference = { source: 'requirements/calendar', revision: 'v1' }
const result: Subject = { stage: 'api', target: 'response', field: 'blockedDays' }
const previous: Subject = { stage: 'api', target: '/calendar/rules', field: 'blockedDays' }
const readback: Subject = { ...previous, stage: 'persistence' }
const request: Subject = { stage: 'request', target: 'save', field: 'blockedDays' }
const entity = { field: 'calendarId', value: 'calendar-7' }
const object = { kind: 'object' } as const
const array = { kind: 'array' } as const

function observation(sequence: number, subject: Subject, value: ObservedValue): Observation {
  return { kind: 'observation', sequence, subject, value }
}

function comparison(sequence: number, actual: number, value: Scalar = 4): TraceEvent {
  return { kind: 'comparison', sequence, actual, expected: { kind: 'literal', value } }
}

function batch(events: TraceEvent[], terminal: Terminal, delivery = 'contrast'): Batch {
  const attempt = { caseId: 'CAL-11', run: delivery, repeat: 0, retry: 0 }
  return {
    scope,
    delivery,
    expected: [attempt],
    traces: [{ scope, delivery, attempt, events, terminal }],
  }
}

function doctor(contrast: Batch, subject = result, preceding: TraceEvent[] = []): DoctorInput {
  const sequence = preceding.length + 1
  return {
    schema: 1,
    reference,
    effect: { subject, expected: 4 },
    baseline: batch(
      [...preceding, observation(sequence, subject, 4), comparison(sequence + 1, sequence)],
      { kind: 'passed' },
      'baseline',
    ),
    contrast,
  }
}

function forensics(contrast: Batch, subject = result, expected: Scalar = 4): ForensicsInput {
  return { schema: 1, reference, checkpoints: [{ subject, expected }], batch: contrast }
}

test('The diagnostic commands accept redacted object and array failures against a scalar literal', async (context) => {
  const root = await mkdtemp(join(tmpdir(), 'qa-nonscalar-diagnostics-'))
  context.after(() => rm(root, { recursive: true, force: true }))
  for (const marker of [object, array]) {
    const recorded = observation(1, result, marker)
    const contrast = batch([recorded, comparison(2, 1)], { kind: 'failed', sequence: 2 })
    await writeFile(join(root, 'doctor.json'), JSON.stringify(doctor(contrast)))
    await writeFile(join(root, 'forensics.json'), JSON.stringify(forensics(contrast)))

    const efficacy = await diagnosticsCommand(root, ['doctor', 'doctor.json'])
    assert.equal(efficacy.mode === 'doctor' && efficacy.verdict, 'demonstrated')
    const diagnosis = await diagnosticsCommand(root, ['forensics', 'forensics.json'])
    assert.equal(diagnosis.mode, 'forensics')
    assert.deepEqual(diagnosis.attempts[0], {
      traceIndex: 0,
      attempt: contrast.expected[0],
      verdict: 'divergence',
      checkpoint: { subject: result, expected: 4 },
      observed: recorded,
      verified: [],
    })
  }
})

test('Persistence records a redacted type mismatch with a prior scalar value and a proven entity', () => {
  const preceding = [
    observation(1, { ...previous, field: entity.field }, entity.value),
    observation(2, previous, 2),
    observation(3, { ...readback, field: entity.field }, entity.value),
  ]
  const recorded = observation(4, readback, array)
  const contrast = batch([...preceding, recorded, comparison(5, 4)], {
    kind: 'failed',
    sequence: 5,
  })
  const input = doctor(contrast, readback, preceding)
  requireDoctorInput(input)
  const diagnosis = diagnoseDoctor(input, 2, entity)
  assert.equal(diagnosis.verdict, 'demonstrated')
  const [pair] = diagnosis.pairs
  assert.equal(pair?.verdict, 'demonstrated')
  assert.deepEqual(pair.contrastValue, recorded)
})

test('A redacted terminal result cannot supply the scalar precondition or an entity identity', () => {
  const initialFailure = batch([observation(1, previous, object), comparison(2, 1, 2)], {
    kind: 'failed',
    sequence: 2,
  })
  const baselineInitial = [observation(1, previous, 2)]
  const initial = diagnoseDoctor(doctor(initialFailure, readback, baselineInitial), 2)
  assert.equal(initial.verdict === 'inconclusive' && initial.reason, 'initial-state-unproven')

  const idSubject = { ...result, field: entity.field }
  const entityFailure = batch([observation(1, idSubject, array), comparison(2, 1, entity.value)], {
    kind: 'failed',
    sequence: 2,
  })
  const baselineIdentity = [observation(1, idSubject, entity.value)]
  const identity = diagnoseDoctor(
    doctor(entityFailure, result, baselineIdentity),
    undefined,
    entity,
  )
  assert.equal(identity.verdict === 'inconclusive' && identity.reason, 'entity-unproven')
})

test('Forensics locates the type mismatch after a verified request independently of the scalar value', () => {
  const submitted = observation(1, request, 4)
  const recorded = observation(2, result, object)
  const contrast = batch([submitted, recorded, comparison(3, 2)], { kind: 'failed', sequence: 3 })
  const input = forensics(contrast, result, null)
  input.checkpoints.unshift({ subject: request, expected: 4 })

  const outcome = diagnoseForensics(input)
  assert.deepEqual(outcome.attempts[0], {
    traceIndex: 0,
    attempt: contrast.expected[0],
    verdict: 'divergence',
    checkpoint: { subject: result, expected: null },
    observed: recorded,
    verified: [submitted],
  })
})

test('A redacted business value requires a unique observation at the terminal scalar comparison', () => {
  const marked = observation(1, result, object)
  const scalar = observation(1, result, 4)
  const extra = observation(2, request, 4)
  const anotherResult = observation(2, result, array)
  const failed = { kind: 'failed', sequence: 3 } as const
  const rejected = [
    batch([marked, comparison(2, 1)], { kind: 'passed' }),
    batch([marked], { kind: 'interrupted', code: 'comparison-not-reached' }),
    batch([marked, extra, comparison(3, 1)], failed),
    batch([marked, extra, comparison(3, 2, 3)], failed),
    batch([observation(1, result, 5), anotherResult, comparison(3, 2)], failed),
    batch([marked, anotherResult, comparison(3, 2)], failed),
    batch([scalar, observation(2, request, array), comparison(3, 2)], failed),
    batch([observation(1, { ...result, stage: 'ui' }, array), comparison(2, 1)], {
      kind: 'failed',
      sequence: 2,
    }),
  ]
  for (const contrast of rejected) {
    assert.equal(reconcile(contrast).report.attempts[0]?.state, 'invalid')
    assert.equal(diagnoseDoctor(doctor(contrast)).verdict, 'inconclusive')
    assert.deepEqual(diagnoseForensics(forensics(contrast)).attempts, [])
  }
})

test('A redacted type cannot be used as or compared to another observed expectation', () => {
  const earlier = { ...result, field: 'separateField' }
  for (const [first, second] of [
    [object, object],
    [object, array],
    [4, array],
    [object, 4],
  ] as const) {
    const contrast = batch(
      [
        observation(1, earlier, first),
        observation(2, result, second),
        { kind: 'comparison', sequence: 3, actual: 2, expected: { kind: 'observed', sequence: 1 } },
      ],
      first === second ? { kind: 'passed' } : { kind: 'failed', sequence: 3 },
    )
    assert.equal(reconcile(contrast).report.attempts[0]?.state, 'invalid')
  }
})

test('Manifest validation requires exact type markers and scalar expectations', () => {
  const valid = batch([observation(1, result, object), comparison(2, 1)], {
    kind: 'failed',
    sequence: 2,
  })
  assert.equal(isDiagnosticBatch(valid), true)
  for (const value of [{ ...object, total: 4 }, { kind: 'array', items: [4] }, { total: 4 }, [4]]) {
    const events = [{ kind: 'observation', sequence: 1, subject: result, value }, comparison(2, 1)]
    const malformed = { ...valid, traces: [{ ...valid.traces[0], events }] }
    assert.equal(isDiagnosticBatch(malformed), false)
  }
  const eventWithExpectedMarker = {
    kind: 'comparison',
    sequence: 2,
    actual: 1,
    expected: { kind: 'literal', value: object },
  }
  const markedExpected = {
    ...valid,
    traces: [
      { ...valid.traces[0], events: [observation(1, result, object), eventWithExpectedMarker] },
    ],
  }
  assert.equal(isDiagnosticBatch(markedExpected), false)

  const markedEffect = { subject: result, expected: object }
  assert.throws(() => requireDoctorInput({ ...doctor(valid), effect: markedEffect }))
  assert.throws(() => requireForensicsInput({ ...forensics(valid), checkpoints: [markedEffect] }))
})

test('Doctor leaves a redacted failure against a different literal inconclusive', () => {
  const contrast = batch([observation(1, result, array), comparison(2, 1, 5)], {
    kind: 'failed',
    sequence: 2,
  })
  const diagnosis = diagnoseDoctor(doctor(contrast))
  const [pair] = diagnosis.pairs
  assert.equal(diagnosis.verdict, 'inconclusive')
  assert.equal(pair?.verdict === 'inconclusive' && pair.reason, 'inconsistent-effect-comparison')
})

test('A business response field can be named httpStatus', () => {
  const subject = { ...result, field: 'httpStatus' }
  const contrast = batch([observation(1, subject, object), comparison(2, 1)], {
    kind: 'failed',
    sequence: 2,
  })
  assert.equal(diagnoseDoctor(doctor(contrast, subject)).verdict, 'demonstrated')
})

test('The diagnostic commands reject a marker with two conflicting kind fields', async (context) => {
  const root = await mkdtemp(join(tmpdir(), 'qa-nonscalar-diagnostics-'))
  context.after(() => rm(root, { recursive: true, force: true }))
  const contrast = batch([observation(1, result, object), comparison(2, 1)], {
    kind: 'failed',
    sequence: 2,
  })
  for (const [mode, input] of [
    ['doctor', doctor(contrast)],
    ['forensics', forensics(contrast)],
  ] as const) {
    const text = JSON.stringify(input).replace(
      '{"kind":"object"}',
      '{"kind":"object","kind":"array"}',
    )
    await writeFile(join(root, 'manifest.json'), text)
    await assert.rejects(
      diagnosticsCommand(root, [mode, 'manifest.json']),
      /Repeated automation JSON field/,
    )
  }
})
