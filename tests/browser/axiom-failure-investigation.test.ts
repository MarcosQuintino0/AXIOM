import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'

import { type Agent, AgentFailure } from '../../src/modules/axiom/claude-agent.js'
import { type FailureLab, openFailureLab } from '../../src/modules/axiom/failure-lab/lab.js'
import { diagnosis, scripted, shortPatience } from '../support/failure-lab.js'

/** The suite runs once. Each test investigates its failures with an agent of its own. */
let lab: FailureLab
let folder = ''
let current: Agent = () => Promise.reject(new Error('Each test sets its agent'))
before(async () => {
  folder = mkdtempSync(join(tmpdir(), 'axiom-failure-lab-'))
  const agent: Agent = (call, signal) => current(call, signal)
  lab = openFailureLab({ folder, allowAssistant: true, agent, patience: shortPatience })
  lab.execute()
  await lab.idle()
})
after(async () => {
  await lab.close()
  rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

async function investigated(name: string, agent: Agent) {
  current = agent
  const failure = lab.failures().find((item) => item.spec.id === name)
  assert.ok(failure)
  const id = lab.investigate(failure.id)
  assert.equal(lab.investigate(failure.id), id, 'a second click opens the same investigation')
  assert.throws(() => lab.review(id), /encerrada/)
  await lab.idle()
  const view = lab.investigation(id)
  assert.ok(view)
  return view
}

test('a renamed field is proved on a copy and the original stays as it was', async () => {
  const { agent, contexts } = scripted(diagnosis('automation', 'saldo-atual'), ['previous-screen'])
  const view = await investigated('saldo-apos-cancelamento', agent)
  assert.equal(view.status, 'done')
  assert.equal(view.correction?.state, 'validated')
  assert.equal(view.correction.original.before, view.correction.original.after)
  assert.notEqual(view.correction.copy?.digest, view.correction.original.before)
  assert.deepEqual(
    view.correction.runs.map((run) => run.status),
    ['passed', 'passed'],
  )
  const sales = view.correction.runs.map((run) => run.sale)
  assert.equal(new Set(sales).size, 2, 'each run uses a sale of its own')
  assert.equal(view.correction.control?.kind, 'different-value')
  assert.equal(view.conclusion?.cause, 'automation')
  assert.equal(view.conclusion.agrees, true)
  assert.equal(view.checks.find((item) => item.check === 'previous-screen')?.matches, true)
  assert.match(contexts[1] ?? '', /verificacoesExecutadas/)
  assert.equal(view.answers[1]?.raw, JSON.stringify(diagnosis('automation', 'saldo-atual')))
})

test('a review is recorded once and keeps its first time', async () => {
  const view = await investigated('saldo-apos-cancelamento', scripted({ cause: 'other' }).agent)
  assert.equal(view.readAt, undefined)
  lab.review(view.id)
  const first = lab.investigation(view.id)?.readAt
  assert.ok(first)
  lab.review(view.id)
  assert.equal(lab.investigation(view.id)?.readAt, first)
})

test('a field that always shows zero does not pass as a correction', async () => {
  const { agent } = scripted(diagnosis('automation', 'desconto-aplicado'))
  const view = await investigated('saldo-apos-cancelamento', agent)
  assert.deepEqual(
    view.correction?.runs.map((run) => run.status),
    ['passed', 'passed'],
  )
  assert.equal(view.correction?.control?.status, 'passed')
  assert.equal(view.correction.state, 'rejected')
  assert.equal(view.conclusion?.cause, 'inconclusive')
  assert.equal(view.conclusion.agrees, false)
})

test('a product defect is never hidden by a change in the test', async () => {
  const change = { step: 'conferir', from: 'pedidos-encontrados', to: 'texto-busca' }
  const { agent, contexts } = scripted({ ...diagnosis('automation'), change })
  const view = await investigated('busca-sem-diferenciar-letras', agent)
  for (const question of contexts) {
    assert.match(question, /"observacao"\s*:\s*"[^"]*PORTARIA/i)
    assert.match(question, /"text"\s*:\s*"portaria"/)
  }
  assert.equal(view.correction?.state, 'refused')
  assert.equal(view.correction.copy, undefined)
  assert.equal(view.conclusion?.cause, 'product')
  assert.equal(view.conclusion.agrees, false)
})

test('a failed call ends the investigation without a conclusion', async () => {
  const down: Agent = () => Promise.reject(new AgentFailure('Limite atingido.', 0.1))
  const view = await investigated('saldo-apos-cancelamento', down)
  assert.equal(view.status, 'failed')
  assert.equal(view.problem, 'Limite atingido.')
  assert.equal(view.answers[0]?.costUsd, 0.1)
  assert.equal(view.conclusion, undefined)
})

test('an invalid answer stays in full next to what was already proved', async () => {
  const view = await investigated('saldo-apos-cancelamento', scripted({ cause: 'other' }).agent)
  assert.equal(view.status, 'failed')
  assert.equal(view.answers[1]?.state, 'rejected')
  assert.equal(view.answers[1].raw, '{"cause":"other"}')
  assert.equal(view.checks.length, 3)
})
