import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'

import type { Agent } from '../../src/modules/axiom/claude-agent.js'
import { openFailureLab } from '../../src/modules/axiom/failure-lab/lab.js'
import { digestOf, suite } from '../../src/modules/axiom/failure-lab/specs.js'
import { diagnosis, openLab, scripted, shortPatience } from '../support/failure-lab.js'

test('the suite really fails in the browser and keeps its history and evidence', async (t) => {
  const { lab } = openLab(t)
  assert.deepEqual(lab.pipelines(), [])
  assert.equal(lab.execute(), 2)
  assert.equal(lab.busy(), true)
  await lab.idle()
  assert.deepEqual(
    lab.pipelines().map((run) => [run.id, run.ref, run.status]),
    [
      [2, 'tela-42', 'failed'],
      [1, 'tela-41', 'failed'],
    ],
  )
  const [balance, search, ...others] = lab.failures()
  assert.equal(others.length, 0, 'the note test passes')
  assert.equal(balance?.run.kind, 'missing-field')
  assert.equal(balance.run.truth?.matches, true)
  assert.deepEqual(
    balance.history.map((item) => [item.screen, item.status]),
    [[41, 'passed']],
  )
  assert.equal(search?.run.kind, 'different-value')
  assert.equal(search.run.observed, '0')
  assert.equal(search.run.truth?.matches, false)
  const print = lab.evidence(balance.run.screenshot)
  assert.equal(print?.mime, 'image/png')
  assert.equal(print.body.subarray(1, 4).toString(), 'PNG')
  const detail = await lab.source.detail('mercado-demo/automacao-web', 2, true)
  assert.deepEqual(
    detail.tests?.map((item) => item.status),
    ['failed', 'failed', 'passed'],
  )
  assert.match(await lab.source.log('', balance.job), /FALHOU · Saldo zerado/)
  assert.equal(lab.failureOf(2, balance.spec.title)?.id, balance.id)
})

test('a correction of an old failure is proved against the specification that failed', async (t) => {
  const { lab: first, folder } = openLab(t)
  first.execute()
  await first.idle()
  await first.close()
  const changed = suite()
  const [spec] = changed
  assert.ok(spec)
  const digest = digestOf(spec)
  spec.steps.length = 1
  spec.steps.push({ id: 'conferir', action: 'expect', field: 'valor-pago', expected: 'R$ 1' })
  const { agent } = scripted(diagnosis('automation', 'saldo-atual'))
  const options = { folder, allowAssistant: true, patience: shortPatience }
  const lab = openFailureLab({ ...options, agent, suite: changed })
  try {
    const id = lab.investigate('2-saldo-apos-cancelamento')
    await lab.idle()
    const { correction, conclusion } = lab.investigation(id) ?? {}
    assert.equal(correction?.state, 'validated')
    assert.equal(correction.original.before, digest)
    assert.equal(correction.original.after, digest)
    assert.equal(conclusion?.cause, 'automation')
  } finally {
    await lab.close()
  }
})

test('without a browser the failure belongs to the environment', async (t) => {
  const browser = () => Promise.reject(new Error('no browser'))
  const { agent } = scripted(diagnosis('environment'))
  const { lab } = openLab(t, { agent, browser })
  lab.execute()
  await lab.idle()
  const [failure] = lab.failures()
  assert.equal(failure?.run.kind, 'environment')
  const id = lab.investigate(failure.id)
  await lab.idle()
  assert.equal(lab.investigation(id)?.conclusion?.cause, 'environment')
})

test('investigations need permission, can be cancelled and never resume by themselves', async (t) => {
  const waiting: Agent = (_, signal) =>
    new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('aborted')))
    })
  const { lab, folder } = openLab(t, { agent: waiting })
  lab.execute()
  await lab.idle()
  const [first, second] = lab.failures()
  assert.ok(first && second)
  const asked = async (id: string) => {
    while (lab.investigation(id)?.answers.length !== 1) await pause(20)
  }
  const cancelled = lab.investigate(first.id)
  await asked(cancelled)
  lab.cancel(cancelled)
  await lab.idle()
  assert.equal(lab.investigation(cancelled)?.status, 'cancelled')
  assert.throws(() => lab.cancel(cancelled), /já terminou/)
  const closed = lab.investigate(second.id)
  await asked(closed)
  await lab.close()
  const again = openFailureLab({ folder, allowAssistant: false })
  try {
    assert.equal(again.investigation(closed)?.status, 'interrupted')
    assert.equal(again.busy(), false)
    assert.throws(() => again.investigate(first.id), /AXIOM_AGENTS=1/)
  } finally {
    await again.close()
  }
})
