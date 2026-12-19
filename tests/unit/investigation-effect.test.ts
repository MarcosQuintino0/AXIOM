import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  buildReport,
  buildSlice,
  diagnoseLoss,
  type EffectPorts,
  investigateEffect,
  type InvestigationInput,
  parseReading,
  planInvestigation,
  runEffect,
} from '../../src/modules/investigation/effect/index.js'

type Script = (subject: string, time: number) => unknown

const present = (value: unknown) => ({ status: 'present', value })
const absent = { status: 'absent' }

function input(overrides: Partial<InvestigationInput> = {}): InvestigationInput {
  return {
    mode: 'open',
    rule: 'A paid order becomes settled',
    steps: ['Open order 1', 'Pay order 1'],
    impact: 'The customer sees an unpaid order',
    target: { subject: 'order.1.status', expected: 'settled' },
    control: { subject: 'order.2.status', expected: 'open' },
    deadlineMs: 1_000,
    pollMs: 250,
    alternative: 'The ledger job has not run yet',
    ...overrides,
  }
}

function harness(
  script: Script,
  act: () => Promise<unknown> = async () => ({ httpStatus: 200 }),
  overshootMs = 0,
) {
  let time = 0
  let acted = 0
  const ports: EffectPorts = {
    clock: {
      now: () => time,
      sleep: async (ms) => {
        time += ms + overshootMs
      },
    },
    reader: { read: async (subject) => script(subject, time) },
    act: async () => {
      acted += 1
      return act()
    },
  }
  return { ports, elapsed: () => time, acted: () => acted }
}

function world(target: (time: number) => unknown, extra: Record<string, unknown> = {}): Script {
  return (subject, time) => {
    if (subject === 'order.2.status') return present('open')
    if (subject === 'order.1.status') return target(time)
    return extra[subject]
  }
}

test('http success with a wrong state is a defect only after the deadline', async () => {
  const { ports, elapsed } = harness(world(() => present('pending')))
  const { outcome, slice, report } = await investigateEffect(input(), ports)
  assert.equal(outcome.verdict, 'defect')
  assert.equal(elapsed(), 1_000)
  assert.equal(outcome.observations.filter(({ role }) => role === 'target').at(-1)?.atMs, 1_000)
  const targetFacts = slice.facts.filter(({ subject }) => subject === 'order.1.status')
  assert.deepEqual(
    targetFacts.map(({ atMs, value }) => [atMs, value]),
    [
      [0, 'pending'],
      [1_000, 'pending'],
    ],
  )
  assert.deepEqual(slice.hypotheses, [
    { id: 'wrong-state', status: 'supported' },
    { id: 'late-update', status: 'open' },
    { id: 'missing-source', status: 'refuted' },
  ])
  assert.match(report.observed, /^HTTP 200; order\.1\.status = "pending" \(string\)/)
  assert.deepEqual(report.cause, { status: 'not-investigated', statement: null })
  assert.match(report.nextStep, /confirmar a causa/)
})

test('a late update within the deadline is expected and stops waiting at once', async () => {
  const { ports, elapsed } = harness(world((time) => present(time >= 500 ? 'settled' : 'pending')))
  const { outcome, report, slice } = await investigateEffect(input(), ports)
  assert.equal(outcome.verdict, 'expected')
  assert.equal(outcome.settledAtMs, 500)
  assert.equal(outcome.late, true)
  assert.equal(elapsed(), 500)
  assert.match(report.observed, /atualização tardia/)
  assert.ok(slice.hypotheses.every(({ status }) => status === 'refuted'))
})

test('an immediate match needs no wait', async () => {
  const { ports, elapsed } = harness(world(() => present('settled')))
  const { outcome, report } = await investigateEffect(input(), ports)
  assert.deepEqual([outcome.verdict, outcome.late, elapsed()], ['expected', false, 0])
  assert.equal(report.nextStep, 'Encerrar a hipótese como refutada')
})

test('an update after the deadline is not credited', async () => {
  const { ports } = harness(world((time) => present(time > 1_000 ? 'settled' : 'pending')))
  assert.equal((await investigateEffect(input(), ports)).outcome.verdict, 'defect')
})

test('a match read after an overshooting sleep is neither credited nor blamed', async () => {
  const late = world((time) => present(time > 1_000 ? 'settled' : 'pending'))
  const { ports, elapsed } = harness(late, undefined, 10)
  const { outcome, slice, report } = await investigateEffect(input(), ports)
  assert.equal(elapsed(), 1_010)
  assert.deepEqual(
    [outcome.verdict, outcome.reason, outcome.settledAtMs, outcome.late],
    ['preparation-error', 'clock-overshoot', null, false],
  )
  assert.ok(slice.facts.some(({ atMs, value }) => atMs === 1_010 && value === 'settled'))
  assert.ok(slice.hypotheses.every(({ status }) => status === 'open'))
  assert.match(report.nextStep, /nada se conclui do produto/)
})

test('a wrong state read after an overshooting sleep is still a defect', async () => {
  const { ports } = harness(
    world(() => present('pending')),
    undefined,
    10,
  )
  const { outcome, slice } = await investigateEffect(input(), ports)
  assert.equal(outcome.verdict, 'defect')
  const last = slice.facts.filter(({ subject }) => subject === 'order.1.status').at(-1)
  assert.equal(last?.atMs, 1_010)
})

test('a match within an overshooting clock is credited at its reading time', async () => {
  const early = world((time) => present(time >= 500 ? 'settled' : 'pending'))
  const { outcome } = await investigateEffect(input(), harness(early, undefined, 10).ports)
  assert.deepEqual([outcome.verdict, outcome.settledAtMs], ['expected', 520])
})

test('value and type are compared exactly', async () => {
  const target = { subject: 'order.1.status', expected: 10 }
  const { ports } = harness(world(() => present('10')))
  const { outcome, slice } = await investigateEffect(input({ target }), ports)
  assert.equal(outcome.verdict, 'defect')
  assert.ok(slice.facts.some(({ value, type }) => value === '10' && type === 'string'))
})

test('a verifiable absence differs from a missing source', async () => {
  const absence = await investigateEffect(input(), harness(world(() => absent)).ports)
  assert.equal(absence.outcome.verdict, 'absence')
  assert.equal(absence.slice.absences.length, 2)
  assert.deepEqual(
    absence.slice.facts
      .filter((fact) => absence.slice.absences.includes(fact.id))
      .map((fact) => fact.atMs),
    [0, 1000],
  )
  assert.match(absence.report.observed, /ausente \(a fonte respondeu\)/)
  const failing = () => {
    throw new Error('offline')
  }
  const gap = await investigateEffect(input(), harness(world(failing)).ports)
  assert.deepEqual(
    [gap.outcome.verdict, gap.outcome.reason],
    ['preparation-error', 'source-unavailable'],
  )
  assert.deepEqual(gap.slice.absences, [])
  assert.ok(gap.slice.facts.some(({ kind }) => kind === 'gap'))
  assert.deepEqual(gap.slice.hypotheses.at(-1), { id: 'missing-source', status: 'supported' })
  assert.match(gap.report.nextStep, /nada se conclui do produto/)
})

test('an unhealthy control stops before the action', async () => {
  const { ports, acted } = harness(() => present('closed'))
  const { outcome } = await investigateEffect(input(), ports)
  assert.deepEqual(
    [outcome.verdict, outcome.reason, acted()],
    ['preparation-error', 'control-unhealthy', 0],
  )
})

test('a control that drifts during the window voids the verdict', async () => {
  const script: Script = (subject, time) =>
    subject === 'order.2.status' ? present(time > 0 ? 'closed' : 'open') : present('pending')
  const { outcome } = await investigateEffect(input(), harness(script).ports)
  assert.equal(outcome.reason, 'control-drift')
})

test('a failed or malformed action is a preparation error', async () => {
  const reject = async () => Promise.reject(new Error('down'))
  for (const act of [reject, async () => ({ httpStatus: 99 }), async () => ({ status: 200 })]) {
    const { outcome } = await investigateEffect(
      input(),
      harness(
        world(() => absent),
        act,
      ).ports,
    )
    assert.equal(outcome.reason, 'action-failed')
  }
})

test('a withdrawn proof is not credited', async () => {
  let reads = 0
  const flicker = () => {
    reads += 1
    return present(reads === 1 ? 'settled' : 'pending')
  }
  const { outcome, report, slice } = await investigateEffect(input(), harness(world(flicker)).ports)
  assert.deepEqual([outcome.verdict, outcome.withdrawn], ['defect', true])
  assert.match(report.observed, /apareceu e foi retirado/)
  assert.ok(slice.facts.some(({ value }) => value === 'settled'))
})

test('a stalled or failing clock ends the run without a verdict', async () => {
  const stalled = harness(world(() => present('pending'))).ports
  stalled.clock.sleep = async () => undefined
  assert.equal((await investigateEffect(input(), stalled)).outcome.reason, 'clock-stalled')
  const broken = harness(world(() => present('pending'))).ports
  broken.clock.sleep = async () => Promise.reject(new Error('timer'))
  assert.equal((await investigateEffect(input(), broken)).outcome.reason, 'clock-stalled')
})

const cause = {
  statement: 'The ledger rejected the payment',
  check: { subject: 'ledger.1', expected: 'rejected' },
  alternative: { subject: 'job.ledger', expected: 'pending' },
}

test('a cause is confirmed only when the alternative is excluded', async () => {
  const pending = () => present('pending')
  const cases: [Record<string, unknown>, string][] = [
    [{ 'ledger.1': present('rejected'), 'job.ledger': present('done') }, 'confirmed'],
    [{ 'ledger.1': present('rejected'), 'job.ledger': present('pending') }, 'hypothesis'],
    [{ 'ledger.1': present('rejected') }, 'hypothesis'],
    [{ 'ledger.1': present('accepted'), 'job.ledger': absent }, 'hypothesis'],
  ]
  for (const [extra, status] of cases) {
    const { report } = await investigateEffect(
      input({ cause }),
      harness(world(pending, extra)).ports,
    )
    assert.equal(report.cause.status, status)
  }
})

test('a cause is not assessed when the effect is absent', async () => {
  const { outcome } = await investigateEffect(
    input({ cause }),
    harness(world(() => present('settled'))).ports,
  )
  assert.deepEqual(outcome.cause, { status: 'not-applicable', statement: cause.statement })
})

test('guided reproduction tests only the claim', async () => {
  assert.throws(() => planInvestigation(input({ mode: 'guided' })), /Missing claim/)
  const claim = 'Paying keeps the order pending'
  const plan = planInvestigation(input({ mode: 'guided', claim }))
  assert.deepEqual(
    plan.hypotheses.map(({ id }) => id),
    ['claim'],
  )
  assert.ok(plan.refutation.some((text) => text.includes(plan.alternative)))
  const outcome = await runEffect(plan, harness(world(() => present('pending'))).ports)
  assert.deepEqual(buildSlice(plan, outcome).hypotheses, [{ id: 'claim', status: 'supported' }])
})

test('invalid plans are rejected by field', () => {
  const target = { subject: 'order.1.status', expected: 'settled' }
  const cases: [Partial<InvestigationInput>, RegExp][] = [
    [{ control: target }, /Control must differ/],
    [{ deadlineMs: 120_001 }, /deadlineMs/],
    [{ deadlineMs: 1.5 }, /deadlineMs/],
    [{ pollMs: 0 }, /pollMs/],
    [{ steps: [] }, /Missing steps/],
    [{ steps: [' '] }, /steps\[0\]/],
    [{ rule: '' }, /Missing rule/],
    [{ target: { subject: ' x', expected: 1 } }, /target\.subject/],
    [{ target: { subject: 'x', expected: Number.NaN } }, /target\.expected/],
    [{ cause: { ...cause, check: target } }, /apart from the effect/],
    [{ cause: { ...cause, check: { subject: 'order.2.status', expected: 1 } } }, /the control/],
    [{ cause: { ...cause, alternative: target } }, /Invalid cause\.alternative/],
    [{ cause: { ...cause, alternative: cause.check } }, /differ from cause\.check/],
    [{ cause: { ...cause, statement: '' } }, /cause\.statement/],
  ]
  for (const [overrides, message] of cases) {
    assert.throws(() => planInvestigation(input(overrides)), message)
  }
  const closed = input()
  Reflect.set(closed, 'mode', 'closed')
  assert.throws(() => planInvestigation(closed), /Invalid mode/)
})

test('malformed untrusted input is rejected by field, not by a TypeError', () => {
  for (const value of [null, [], 'open']) {
    assert.throws(() => planInvestigation(value as unknown as InvestigationInput), /Invalid input/)
  }
  for (const field of ['target', 'control']) {
    const broken = input()
    Reflect.deleteProperty(broken, field)
    assert.throws(() => planInvestigation(broken), new RegExp(`Missing ${field}`))
  }
  for (const field of ['check', 'alternative']) {
    const broken = input({ cause: { ...cause } })
    Reflect.set(broken.cause ?? {}, field, null)
    assert.throws(() => planInvestigation(broken), new RegExp(`Missing cause\\.${field}`))
  }
  const listed = input()
  Reflect.set(listed, 'cause', [])
  assert.throws(() => planInvestigation(listed), /Invalid cause/)
})

test('the plan keeps its own copy of the cause probe', () => {
  const probe = { ...cause, check: { ...cause.check }, alternative: { ...cause.alternative } }
  const plan = planInvestigation(input({ cause: probe }))
  probe.check.expected = 'accepted'
  probe.alternative.subject = 'order.1.status'
  assert.deepEqual(plan.cause, cause)
})

test('readings are accepted only in their exact form', () => {
  const getter = Object.defineProperty({}, 'status', { get: () => 'absent', enumerable: true })
  const rejected = [
    { status: 'present' },
    { status: 'present', value: Number.POSITIVE_INFINITY },
    { status: 'present', value: { nested: true } },
    { status: 'absent', extra: 1 },
    { status: 'gone' },
    getter,
    'absent',
    null,
  ]
  for (const value of rejected) assert.deepEqual(parseReading(value), { status: 'unavailable' })
  assert.deepEqual(parseReading(present(null)), { status: 'present', value: null })
  assert.deepEqual(parseReading(absent), { status: 'absent' })
})

test('a loss in the report is diagnosed apart from a loss in the slice', async () => {
  const plan = planInvestigation(input())
  const outcome = await runEffect(plan, harness(world(() => absent)).ports)
  const slice = buildSlice(plan, outcome)
  const report = buildReport(plan, outcome, slice)
  assert.deepEqual(diagnoseLoss(report, slice), { report: [], slice: [] })
  const lastId = slice.facts.at(-1)?.id ?? ''

  const trimmedSlice = { ...slice, facts: slice.facts.slice(0, -1) }
  assert.deepEqual(diagnoseLoss(report, trimmedSlice), {
    report: [],
    slice: ['slice-digest', `slice-missing:${lastId}`],
  })

  const trimmedProof = { ...report.proof, facts: report.proof.facts.slice(0, -1) }
  assert.deepEqual(diagnoseLoss({ ...report, proof: trimmedProof }, slice), {
    report: ['report-digest', `report-missing:${lastId}`],
    slice: [],
  })

  const blank = { ...report, observed: ' ', steps: [] }
  assert.deepEqual(diagnoseLoss(blank, slice).report, [
    'report-digest',
    'report-field:observed',
    'report-field:steps',
  ])
})

test('a field removed or set to null is diagnosed, not thrown', async () => {
  const plan = planInvestigation(input())
  const outcome = await runEffect(plan, harness(world(() => absent)).ports)
  const slice = buildSlice(plan, outcome)
  const report = buildReport(plan, outcome, slice)
  const without = (value: object, key: string) => {
    const copy: Record<string, unknown> = { ...value }
    Reflect.deleteProperty(copy, key)
    return copy
  }
  const asReport = (value: object) => value as Parameters<typeof diagnoseLoss>[0]
  const asSlice = (value: object) => value as Parameters<typeof diagnoseLoss>[1]
  const noProof = ['report-digest', 'report-missing:proof']
  const reportCases: [object, string[]][] = [
    [without(report, 'observed'), ['report-digest', 'report-field:observed']],
    [{ ...report, steps: null }, ['report-digest', 'report-field:steps']],
    [{ ...report, rule: null, cause: null }, ['report-digest', 'report-field:rule']],
    [without(report, 'proof'), [...noProof, 'report-slice']],
    [{ ...report, proof: without(report.proof, 'facts') }, noProof],
    [{ ...report, proof: { ...report.proof, facts: null } }, noProof],
  ]
  for (const [damaged, loss] of reportCases) {
    assert.deepEqual(diagnoseLoss(asReport(damaged), slice), { report: loss, slice: [] })
  }
  const sliceCases: [object, string[]][] = [
    [without(slice, 'facts'), ['slice-digest', 'slice-missing:facts']],
    [{ ...slice, facts: null }, ['slice-digest', 'slice-missing:facts']],
    [without(slice, 'digest'), ['slice-digest']],
  ]
  for (const [damaged, loss] of sliceCases) {
    assert.deepEqual(diagnoseLoss(report, asSlice(damaged)), { report: [], slice: loss })
  }
})

/** Each reading takes `delayMs` on the injected clock; the value is fixed when the reading starts. */
function slowPorts(target: (time: number) => unknown, delayMs: number): EffectPorts {
  const { ports } = harness(world(target))
  const read = ports.reader.read
  ports.reader.read = async (subject) => {
    const value = await read(subject)
    await ports.clock.sleep(delayMs)
    return value
  }
  return ports
}

test('a slow reading that crosses the deadline is reread before a defect is claimed', async () => {
  const ports = slowPorts(() => present('pending'), 100)
  const { outcome } = await investigateEffect(input({ pollMs: 300 }), ports)
  const targets = outcome.observations.filter(({ role }) => role === 'target')
  assert.deepEqual(
    targets.map(({ atMs }) => atMs),
    [100, 500, 900, 1_000],
  )
  assert.equal(outcome.verdict, 'defect')
})

test('a match first read on the reread after the deadline is not blamed', async () => {
  const late = (time: number) => present(time >= 950 ? 'settled' : 'pending')
  const { outcome } = await investigateEffect(input({ pollMs: 300 }), slowPorts(late, 100))
  assert.deepEqual(
    [outcome.verdict, outcome.reason, outcome.settledAtMs],
    ['preparation-error', 'clock-overshoot', null],
  )
})

test('a reread that still starts before the deadline means the clock went back', async () => {
  let time = 0
  let swinging = false
  let ahead = false
  const script = world(() => present('pending'))
  const ports: EffectPorts = {
    clock: {
      // From the reading at 750 on, the clock alternates between 1000 and 750.
      now: () => {
        if (!swinging) return time
        ahead = !ahead
        return ahead ? 1_000 : time
      },
      sleep: async (ms) => {
        time += ms
      },
    },
    reader: {
      read: async (subject) => {
        swinging ||= subject === 'order.1.status' && time === 750
        return script(subject, time)
      },
    },
    act: async () => ({ httpStatus: 200 }),
  }
  const { outcome } = await investigateEffect(input(), ports)
  assert.deepEqual([outcome.verdict, outcome.reason], ['preparation-error', 'clock-stalled'])
  const targets = outcome.observations.filter(({ role }) => role === 'target')
  assert.deepEqual(
    targets.map(({ atMs }) => atMs),
    [0, 250, 500, 750, 750],
  )
})

test('the report seal covers its body and binds it to the cited slice', async () => {
  const run = async (target: () => unknown) => {
    const plan = planInvestigation(input())
    const outcome = await runEffect(plan, harness(world(target)).ports)
    const slice = buildSlice(plan, outcome)
    return { slice, report: buildReport(plan, outcome, slice) }
  }
  const absence = await run(() => absent)
  const defect = await run(() => present('pending'))
  assert.equal(absence.report.proof.slice, absence.slice.digest)
  assert.deepEqual(
    absence.report.proof.facts,
    defect.report.proof.facts,
    'both runs cite the same fact IDs',
  )
  assert.deepEqual(diagnoseLoss(defect.report, absence.slice), {
    report: ['report-slice'],
    slice: [],
  })
  const { report, slice } = defect
  for (const tampered of [
    { ...report, verdict: 'expected' as const },
    { ...report, cause: { status: 'confirmed' as const, statement: 'x' } },
    { ...report, refutation: [] },
  ]) {
    assert.deepEqual(diagnoseLoss(tampered, slice), { report: ['report-digest'], slice: [] })
  }
})
