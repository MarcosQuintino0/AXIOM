import assert from 'node:assert/strict'
import { test } from 'node:test'

import { begin, bench, defect, repeated, until, view } from '../support/missions.js'

const cancellation = (key: string) => key.includes(':cancel:')

test('a restarted panel continues without repeating an operation', async (t) => {
  const cases = [{ id: 'CT-1', loseAnswerAt: 'cancel', fails: defect }]
  const { missions, lab, open } = await bench(t, { cases })
  const held = lab.hold(cancellation)
  const id = begin(missions)
  await held.reached

  assert.throws(open, /outro painel/)
  const closing = missions.close()
  held.release()
  await closing
  const restarted = open()
  await restarted.idle()

  const attempt = view(restarted, id)
  assert.equal(attempt.outcome, 'failed')
  assert.equal(attempt.cases[0]?.results.length, 2)
  assert.deepEqual(repeated(lab), [])
  assert.ok(attempt.events.some((event) => event.text.startsWith('Operação localizada')))
})

test('a dropped session cannot write and the next one checks the laboratory', async (t) => {
  const { missions, lab } = await bench(t)
  const held = lab.hold(cancellation)
  const id = begin(missions)
  await held.reached
  missions.drop(id)
  assert.equal(view(missions, id).status, 'recovering')
  assert.equal(lab.executed.length, 2)
  held.release()
  await missions.idle()

  const attempt = view(missions, id)
  assert.equal(attempt.outcome, 'failed')
  assert.deepEqual(repeated(lab), [])
  assert.ok(attempt.events.some((event) => event.text.startsWith('Sessão 1 encerrada')))
  assert.ok(attempt.events.some((event) => event.text.startsWith('Operação localizada')))
})

test('a lost answer is located and never sent again', async (t) => {
  const cases = [{ id: 'CT-1', loseAnswerAt: 'cancel', fails: defect }]
  const { missions, lab } = await bench(t, { cases })
  const id = begin(missions)
  await missions.idle()

  const attempt = view(missions, id)
  assert.equal(attempt.outcome, 'failed')
  assert.deepEqual(repeated(lab), [])
  const lost = attempt.events.filter((event) => event.text.startsWith('A conexão caiu'))
  assert.equal(lost.length, 1)
  assert.ok(attempt.events.some((event) => event.text.startsWith('Operação localizada')))
})

test('a paused attempt stays paused after a restart', async (t) => {
  const { missions, lab, open } = await bench(t)
  const held = lab.hold()
  const id = begin(missions)
  await held.reached
  missions.pause(id)
  held.release()
  await missions.idle()
  await missions.close()

  const restarted = open()
  await restarted.idle()
  assert.equal(view(restarted, id).status, 'paused')
  assert.equal(restarted.busy(), false)
})

test('a pending cancellation is applied on restart', async (t) => {
  const { missions, lab, open } = await bench(t)
  const held = lab.hold()
  const id = begin(missions)
  await held.reached
  missions.cancel(id)

  const closing = missions.close()
  held.release()
  await closing
  const restarted = open()
  await until(() => view(restarted, id).status === 'cancelled')
  assert.equal(view(restarted, id).outcome, undefined)
})
