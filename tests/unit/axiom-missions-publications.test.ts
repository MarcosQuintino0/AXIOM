import assert from 'node:assert/strict'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'

import { Refusal } from '../../src/modules/axiom/missions/model.js'
import { needs } from '../../src/modules/axiom/views/mission-needs.js'
import { begin, bench, type BenchOptions, view } from '../support/missions.js'

async function reported(t: TestContext, options: BenchOptions = {}) {
  const context = await bench(t, options)
  const id = begin(context.missions)
  await context.missions.idle()
  const report = context.missions.publication(id, 'report')
  assert.ok(report)
  return { ...context, id, report }
}

/** A correction that passed the retest, with the note that an older version had prepared. */
async function olderNote(t: TestContext, state: string) {
  const context = await reported(t)
  const { missions, folder, id, report } = context
  missions.approve(report.id, report.digest, false)
  missions.install(id)
  const retest = missions.retest(id, 2)
  await missions.idle()
  const db = new DatabaseSync(join(folder, 'missions.db'))
  db.prepare('INSERT INTO publications VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(
    ...[`${retest}-note`, 'note', retest, '4521', '1.0.1', 'Portal', 'Texto antigo', '[]'],
    ...['resumo', state, '', ''],
  )
  db.close()
  const note = missions.publication(retest, 'note')
  assert.ok(note)
  return { ...context, retest, note }
}

for (const state of ['draft', 'uncertain', 'confirmed'])
  test(`an older ${state} note is kept, and nobody edits, approves or sends it`, async (t) => {
    const { missions, retest, note, destination } = await olderNote(t, state)
    const sent = destination.deliveries
    const refused = /criada a partir do chamado/
    assert.throws(() => missions.edit(note.id, 'Outro texto'), refused)
    assert.throws(() => missions.approve(note.id, note.digest, false), refused)
    assert.throws(() => missions.check(note.id), refused)
    assert.equal(destination.deliveries, sent)
    // A note of the old flow does not block a new review, which also leaves it alone.
    missions.raise(retest, 'simulated')
    await missions.idle()
    assert.equal(view(missions, retest).outcome, 'passed')
    assert.deepEqual(missions.publication(retest, 'note'), note)
  })

test('an older note asks for nothing: only the result of the retest waits', async (t) => {
  const { missions, retest } = await olderNote(t, 'uncertain')
  const own = () => needs(missions).filter((need) => need.attempt.id === retest)
  assert.deepEqual(
    own().map((need) => need.title),
    ['Resultado para revisar'],
  )
  missions.read(retest)
  assert.deepEqual(own(), [])
})

test('a changed evidence record blocks approval of a prepared report', async (t) => {
  const { missions, folder, report, destination } = await reported(t)
  const db = new DatabaseSync(join(folder, 'missions.db'))
  try {
    db.exec("UPDATE results SET digest='alterado'")
    assert.throws(() => missions.approve(report.id, report.digest, false), /evidência mudou/)
    db.exec('DELETE FROM results')
    assert.throws(() => missions.approve(report.id, report.digest, false), /evidência mudou/)
  } finally {
    db.close()
  }
  assert.equal(destination.deliveries, 0)
})

test('a cancelled retest can be replaced without reusing its results', async (t) => {
  const { missions, id, report } = await reported(t)
  missions.approve(report.id, report.digest, false)
  missions.install(id)
  const first = missions.retest(id, 2)
  missions.cancel(first)
  await missions.idle()
  assert.equal(view(missions, first).status, 'cancelled')
  const next = missions.retest(id, 3)
  assert.notEqual(next, first)
  await missions.idle()
  assert.equal(view(missions, next).outcome, 'passed')
})

test('the report is built from the evidence and approval is bound to its digest', async (t) => {
  const { missions, destination, report } = await reported(t)
  assert.match(report.target, /#4521$/)
  assert.match(report.text, /Observado: Dois estornos/)
  assert.equal(report.attachments.length, 2)

  const edited = missions.edit(report.id, 'Relato revisado.')
  assert.notEqual(edited.digest, report.digest)
  assert.throws(() => missions.approve(report.id, report.digest, false), Refusal)
  const first = missions.approve(report.id, edited.digest, false)
  const second = missions.approve(report.id, edited.digest, false)
  assert.equal(first.state, 'confirmed')
  assert.equal(second.receipt, first.receipt)
  assert.equal(destination.deliveries, 1)
  assert.throws(() => missions.edit(report.id, 'Outro'), Refusal)
})

test('a lost receipt is checked at the destination before any resend', async (t) => {
  const { missions, destination, report } = await reported(t)
  assert.equal(missions.approve(report.id, report.digest, true).state, 'uncertain')
  assert.throws(() => missions.approve(report.id, report.digest, false), Refusal)

  const checked = missions.check(report.id)
  assert.equal(checked.state, 'confirmed')
  assert.equal(destination.deliveries, 1)
})

test('a send interrupted by a restart is uncertain and returns to draft', async (t) => {
  const { missions, folder, open, id, report } = await reported(t)
  await missions.close()
  const db = new DatabaseSync(join(folder, 'missions.db'))
  db.prepare("UPDATE publications SET state='sending' WHERE id=?").run(report.id)
  db.close()

  const restarted = open()
  assert.equal(restarted.publication(id, 'report')?.state, 'uncertain')
  assert.equal(restarted.check(report.id).state, 'draft')
})

test('a retest needs a confirmed report and a corrected version', async (t) => {
  const { missions, id, report } = await reported(t)
  assert.throws(() => missions.install(id), Refusal)
  assert.throws(() => missions.retest(id, 2), Refusal)
  missions.approve(report.id, report.digest, false)
  assert.throws(() => missions.retest(id, 2), Refusal)

  const installed = missions.install(id)
  assert.equal(installed.version, '1.0.1')
  assert.equal(missions.install(id).generation, installed.generation)
})

test('a passing retest prepares no text at all', async (t) => {
  const { missions, id, report } = await reported(t)
  missions.approve(report.id, report.digest, false)
  missions.install(id)
  const retest = missions.retest(id, 2)
  assert.equal(missions.retest(id, 2), retest)
  await missions.idle()

  const attempt = view(missions, retest)
  assert.equal(attempt.kind, 'retest')
  assert.equal(attempt.origin, id)
  assert.equal(attempt.outcome, 'passed')
  assert.equal(attempt.cases[0]?.results.length, 2)
  assert.equal(attempt.version, '1.0.1')
  assert.equal(missions.publication(retest, 'note'), undefined)
  assert.equal(missions.publication(retest, 'report'), undefined)
})

test('a failing retest prepares no release note', async (t) => {
  const cases = [{ id: 'CT-1', fails: () => true }]
  const { missions, id, report } = await reported(t, { cases })
  missions.approve(report.id, report.digest, false)
  missions.install(id)
  const retest = missions.retest(id, 2)
  await missions.idle()

  assert.equal(view(missions, retest).outcome, 'failed')
  assert.equal(missions.publication(retest, 'note'), undefined)
  assert.ok(missions.publication(retest, 'report'))
})
