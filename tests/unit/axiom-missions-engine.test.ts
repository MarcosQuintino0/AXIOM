import assert from 'node:assert/strict'
import { test } from 'node:test'

import { Refusal } from '../../src/modules/axiom/missions/model.js'
import { teamOf } from '../../src/modules/axiom/missions/team.js'
import { begin, bench, defect, type FakeCase, repeated, until, view } from '../support/missions.js'

const withQuestion: FakeCase[] = [{ id: 'CT-1' }, { id: 'CT-Q', question: true }, { id: 'CT-2' }]

test('a repeated failure ends as failed and keeps both plan versions', async (t) => {
  const { missions } = await bench(t)
  const id = begin(missions)
  await missions.idle()

  const attempt = view(missions, id)
  assert.equal(attempt.status, 'ended')
  assert.equal(attempt.outcome, 'failed')
  assert.equal(attempt.review, 'none')
  assert.deepEqual(
    attempt.plans.map((plan) => plan.version),
    [1, 2],
  )
  assert.equal(attempt.cases[0]?.results.length, 2)
  assert.deepEqual(attempt.counts, { passed: 1, failed: 1, unknown: 0, total: 2 })
  assert.ok(attempt.limits.some((limit) => limit.startsWith('Sem revisor')))
  assert.ok(attempt.limits.some((limit) => limit.startsWith('Fora do teste')))
})

test('a double start returns the same attempt and a skipped number is refused', async (t) => {
  const { missions } = await bench(t)
  const id = begin(missions)

  assert.equal(missions.start('4521-1', 1, teamOf('light')), id)
  assert.throws(() => missions.start('4521-1', 3, teamOf('light')), Refusal)
  await missions.idle()
  assert.equal(missions.attempts().length, 1)
})

test('real clients are refused unless the operator enabled them', async (t) => {
  const { missions } = await bench(t)
  missions.receive('one')

  const team = teamOf('light', { executor: 'claude' })
  assert.throws(() => missions.start('4521-1', 1, team), Refusal)
  assert.equal(missions.attempts().length, 0)
})

test('two workers at most and one writer per base', async (t) => {
  const { missions, lab } = await bench(t)
  let mostRunning = 0
  lab.onExecute = () => {
    const running = missions.attempts().filter((entry) => entry.status === 'running').length
    mostRunning = Math.max(mostRunning, running)
  }
  missions.receive('batch')
  missions.startAll(teamOf('light'))
  await missions.idle()

  assert.ok(mostRunning <= 2)
  const writers = lab.executed
    .filter((entry) => entry.base === 'A')
    .map((entry) => entry.key.split(':')[0])
  const changes = writers.filter((writer, index) => writer !== writers[index - 1])
  assert.equal(changes.length, 2)
  assert.ok(missions.attempts().every((entry) => entry.status === 'ended'))
})

test('reading phases progress while the base is busy', async (t) => {
  const { missions, lab } = await bench(t)
  const held = lab.hold()
  missions.receive('batch')
  const [first, second] = missions.startAll(teamOf('light'))
  await held.reached
  await until(() => view(missions, second ?? '').waitingFor === 'base')

  assert.deepEqual(view(missions, second ?? '').done, ['ticket', 'sources', 'impact', 'plan'])
  assert.equal(view(missions, first ?? '').status, 'running')
  held.release()
  await missions.idle()
})

test('pause and cancel apply at the boundary and resume continues', async (t) => {
  const { missions, lab } = await bench(t)
  const held = lab.hold()
  const id = begin(missions)
  await held.reached
  missions.pause(id)
  assert.equal(view(missions, id).wish, 'pause')
  held.release()
  await missions.idle()
  assert.equal(view(missions, id).status, 'paused')
  assert.equal(view(missions, id).cases[0]?.results.length, 1)

  missions.resume(id)
  await missions.idle()
  assert.equal(view(missions, id).outcome, 'failed')
  assert.throws(() => missions.cancel(id), Refusal)

  const again = lab.hold()
  const next = missions.start('4521-1', 2, teamOf('light'))
  await again.reached
  missions.cancel(next)
  again.release()
  await missions.idle()
  assert.equal(view(missions, next).status, 'cancelled')
  assert.equal(view(missions, next).outcome, undefined)
})

test('a changed environment ends without conclusion and drops the step', async (t) => {
  const { missions, lab } = await bench(t)
  lab.onExecute = () => {
    lab.onExecute = undefined
    lab.install('A', '1.0.0')
  }
  const id = begin(missions)
  await missions.idle()

  const attempt = view(missions, id)
  assert.equal(attempt.reason, 'environment-changed')
  assert.equal(attempt.outcome, 'unknown')
  assert.equal(attempt.cases[0]?.results.length, 0)
})

for (const effort of ['light', 'moderate', 'high', 'maximum'] as const) {
  test(`no time ends a simulated attempt and its real duration is kept: ${effort}`, async (t) => {
    const day = 24 * 60 * 60_000
    let time = Date.parse('2026-01-01T00:00:00Z')
    const { missions, lab } = await bench(t, { clock: () => time })
    lab.onExecute = () => {
      time += day
    }
    const id = begin(missions, teamOf(effort))
    await missions.idle()

    const attempt = view(missions, id)
    assert.equal(attempt.status, 'ended')
    assert.equal(attempt.reason, '')
    assert.equal(attempt.outcome, 'failed')
    assert.deepEqual(attempt.counts, { passed: 1, failed: 1, unknown: 0, total: 2 })
    assert.equal(attempt.usedMs, lab.executed.length * day)
    assert.ok(!('limitMinutes' in attempt.team))
  })
}

for (const [decision, status] of [
  ['keep', 'unknown'],
  ['decide', 'passed'],
  ['silence', 'unknown'],
] as const) {
  test(`an open question affects only its case: ${decision}`, async (t) => {
    const { missions, lab } = await bench(t, { cases: withQuestion })
    const held = lab.hold()
    const id = begin(missions)
    await held.reached
    assert.equal(view(missions, id).questionOpen, true)
    if (decision !== 'silence') missions.answer(id, decision)
    held.release()
    await missions.idle()

    const attempt = view(missions, id)
    assert.deepEqual(
      attempt.cases.map((entry) => entry.status),
      ['passed', status, 'passed'],
    )
    assert.equal(attempt.question?.state === 'expired', decision === 'silence')
    assert.equal(attempt.questionOpen, false)
  })
}

test('guidance is received at the next step and a gap is declared', async (t) => {
  const { missions, lab } = await bench(t)
  const held = lab.hold()
  const id = begin(missions)
  await held.reached
  missions.guide(id, 'Conferir o extrato mensal')
  assert.equal(view(missions, id).guidance[0]?.received, '')
  held.release()
  await missions.idle()

  const attempt = view(missions, id)
  assert.equal(attempt.guidance[0]?.phase, 'run')
  assert.ok(attempt.limits.some((limit) => limit.startsWith('Orientação sem cenário executável')))
})

test('raising during the run adds a reviewer and keeps the evidence', async (t) => {
  const { missions, lab } = await bench(t)
  const held = lab.hold()
  const id = begin(missions)
  await held.reached
  missions.raise(id, 'simulated')
  held.release()
  await missions.idle()

  const attempt = view(missions, id)
  assert.equal(attempt.team.effort, 'moderate')
  assert.equal(attempt.review, 'confirmed')
  assert.equal(attempt.cases[0]?.results.length, 3)
})

test('raising after the verdict reopens only the review', async (t) => {
  const { missions } = await bench(t)
  const id = begin(missions)
  await missions.idle()
  missions.raise(id, 'simulated')
  await missions.idle()

  assert.equal(view(missions, id).review, 'confirmed')
  assert.equal(view(missions, id).outcome, 'failed')
  assert.equal(missions.publication(id, 'report')?.state, 'draft')
})

test('a diverging reviewer leaves the disputed case without conclusion', async (t) => {
  const cases: FakeCase[] = [
    { id: 'CT-1', fails: (version, role) => defect(version) && role === 'executor' },
  ]
  const { missions } = await bench(t, { cases })
  const id = begin(missions, teamOf('moderate'))
  await missions.idle()

  const attempt = view(missions, id)
  assert.equal(attempt.review, 'diverged')
  assert.equal(attempt.outcome, 'unknown')
  assert.equal(missions.publication(id, 'report'), undefined)
})

test('a failed advisor is visible and the review stays pending', async (t) => {
  const advisor = () => Promise.reject(new Error('Sem resposta.'))
  const { missions } = await bench(t, { advisor, allowAssistant: true })
  const id = begin(missions, teamOf('moderate', { reviewer: 'claude' }))
  await missions.idle()

  const attempt = view(missions, id)
  assert.equal(attempt.review, 'pending')
  assert.equal(attempt.advice.find((entry) => entry.role.kind === 'reviewer')?.state, 'failed')
  assert.ok(attempt.limits.some((limit) => limit.includes('Sem resposta.')))
})

test('restarting without permission blocks clients selected before shutdown', async (t) => {
  let calls = 0
  const advisor = async () => {
    calls += 1
    return 'unexpected'
  }
  const { missions, open } = await bench(t, { advisor, allowAssistant: true })
  const id = begin(missions, teamOf('light', { executor: 'codex' }))
  await missions.close()
  const restarted = open(false)
  await restarted.idle()
  assert.equal(calls, 0)
  assert.equal(view(restarted, id).advice[0]?.state, 'failed')
  assert.match(view(restarted, id).advice[0]?.text ?? '', /bloqueada/)
})

test('an interrupted advisor is not asked again', async (t) => {
  let calls = 0
  const advisor = (_client: string, _context: string, signal: AbortSignal) => {
    calls += 1
    return new Promise<string>((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('Cancelada.')), { once: true })
    })
  }
  const { missions, open } = await bench(t, { advisor, allowAssistant: true })
  const id = begin(missions, teamOf('light', { executor: 'claude' }))
  await until(() => calls === 1)
  await missions.close()
  const restarted = open()
  await restarted.idle()

  assert.equal(calls, 1)
  assert.equal(view(restarted, id).advice[0]?.state, 'interrupted')
  assert.equal(view(restarted, id).status, 'ended')
})

test('a simultaneous step runs both requests once', async (t) => {
  const { missions, lab } = await bench(t, { cases: [{ id: 'CT-1', twice: true }] })
  const id = begin(missions)
  await missions.idle()

  assert.equal(view(missions, id).outcome, 'passed')
  assert.equal(lab.executed.length, 3)
  assert.deepEqual(repeated(lab), [])
})
