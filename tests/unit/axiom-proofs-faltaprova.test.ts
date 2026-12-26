/* A conclusion falls when part of its evidence is lost, in the investigation and in its retest. */
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'

import type { AgentCase } from '../../src/modules/axiom/missions/agent-model.js'
import type { Missions } from '../../src/modules/axiom/missions/engine.js'
import {
  deliveryView,
  exportDelivery,
  exportProposal,
  proposalOptions,
  proposalsOf,
  propose,
  rerunRegression,
  retestComparison,
  reviewProposal,
  saveDelivery,
} from '../../src/modules/axiom/proofs/delivery.js'
import type { DeliveryDesk } from '../../src/modules/axiom/proofs/delivery/model.js'
import { double, type Script, single } from '../support/agents.js'
import { delivered, delivery, retested } from '../support/axiom-deliveries.js'

const answer = (...cases: AgentCase[]) => ({ summary: 'Casos.', cases })
const larger: AgentCase = {
  ...double,
  title: 'Dois cancelamentos de uma venda maior',
  steps: double.steps.map((step) =>
    step.action === 'create-sale' ? { ...step, cents: 32_000 } : step,
  ),
}
const accept = (digest: string) => ({ decision: 'accepted', digest, note: '' }) as const

function change(folder: string, file: string, sql: string, ...values: string[]): void {
  const db = new DatabaseSync(join(folder, file))
  try {
    assert.ok(Number(db.prepare(sql).run(...values).changes) > 0, sql)
  } finally {
    db.close()
  }
}
const removal = {
  'every repetition':
    "DELETE FROM results WHERE attempt=? AND caseId=? AND (round>1 OR role<>'executor')",
  'the first execution':
    "DELETE FROM results WHERE attempt=? AND caseId=? AND round=1 AND role='executor'",
  'the reviewer only': "DELETE FROM results WHERE attempt=? AND caseId=? AND role='reviewer'",
  everything: 'DELETE FROM results WHERE attempt=? AND caseId=?',
}
const repetition = 'DELETE FROM results WHERE attempt=? AND caseId=? AND round=2'
const noProofs = 'DELETE FROM proofs WHERE attempt=? AND caseId=?'

/** Read and save again, as a person would, and then try to take the delivery away. */
async function refuseAfterSaving(missions: Missions, id: string): Promise<void> {
  const { digest, text } = delivery(missions, id)
  const saved = saveDelivery(missions, id, { text, attachments: [], digest })
  assert.equal(saved.outdated, false)
  for (const format of ['summary', 'word', 'pdf', 'zip'] as const)
    await assert.rejects(exportDelivery(missions, id, format, saved.digest), /incompleta/)
}

async function pair(t: TestContext, script: Script = {}) {
  const bench = await delivered(t, script)
  return { ...bench, retest: await retested(bench.missions, bench.id) }
}

for (const [name, sql] of Object.entries(removal))
  test(`an investigation that lost ${name} of a failure confirms nothing`, async (t) => {
    const { missions, id, folder } = await delivered(t)
    const known = [
      propose(missions, id, 'CT-02', 'regression'),
      propose(missions, id, 'CT-02', 'library'),
    ]
    await rerunRegression(missions, known[0]?.id ?? '')
    change(folder, 'missions.db', sql, id, 'CT-02')

    const view = delivery(missions, id)
    assert.equal(view.verdict, 'unknown')
    assert.match(view.blockers.join(), /A evidência de CT-02 .*incompleta/)
    for (const text of [view.headline, view.text]) assert.doesNotMatch(text, /Falha confirmada/)
    assert.equal(view.cases.find((item) => item.id === 'CT-02')?.standing, 'inconclusive')
    // The case that kept its evidence is still told, with its files.
    assert.equal(view.cases.find((item) => item.id === 'CT-01')?.standing, 'passed')
    assert.ok(view.attachments.some((item) => item.caseId === 'CT-01' && item.available))
    await refuseAfterSaving(missions, id)

    const { regression, library } = proposalOptions(missions, id)
    assert.ok([...regression, ...library].every((item) => item.caseId !== 'CT-02'))
    const lost = /não está mais confirmada/
    for (const proposal of proposalsOf(missions, id)) {
      assert.match(proposal.blockers.join(), lost)
      assert.throws(() => reviewProposal(missions, proposal.id, accept(proposal.digest)), lost)
      assert.throws(() => exportProposal(missions, proposal.id), lost)
    }
    await assert.rejects(rerunRegression(missions, known[0]?.id ?? ''), lost)
  })

test('a retest confirms nothing when a repetition of its origin was lost', async (t) => {
  const { missions, id, retest, folder } = await pair(t)
  const proposal = propose(missions, retest, 'CT-02', 'regression')
  const { digest } = await rerunRegression(missions, proposal.id)
  change(folder, 'missions.db', removal['every repetition'], id, 'CT-02')
  await refuseAfterSaving(missions, retest)
  const compared = retestComparison(missions, retest)
  assert.equal(compared?.comparable, false)
  assert.ok(compared.cases.every((item) => item.verdict === 'not-comparable'))
  assert.throws(() => reviewProposal(missions, proposal.id, accept(digest)), /incompleta/)
  assert.throws(() => exportProposal(missions, proposal.id), /incompleta/)
})

test('a case of the reviewer without its repetition stays in the comparison', async (t) => {
  let reviews = 0
  const { missions, id, retest, folder } = await pair(t, {
    challenge: () => answer(...(reviews++ === 0 ? [larger] : [single, larger])),
  })
  assert.equal(retestComparison(missions, retest)?.cases[1]?.verdict, 'fixed')
  change(folder, 'missions.db', repetition, id, 'RV-01')
  const compared = retestComparison(missions, retest)
  const lost = compared?.cases.find((item) => item.caseId === 'RV-01')
  assert.equal(lost?.verdict, 'not-comparable')
  assert.match(lost.reason, /incompleta/)
  // The retest repeated the finding as a case of its own plan.
  assert.equal(lost.proof.caseId, 'CT-03')
  assert.match(compared?.summary ?? '', /RV-01 na investigação original.*não prova nenhuma/)
  await refuseAfterSaving(missions, retest)
  assert.match(delivery(missions, id).blockers.join(), /RV-01/)

  // An older retest has no such case. Its reviewer happened to write the same test again.
  const desk: DeliveryDesk = {
    catalog: missions.catalog,
    proofs: missions.proofs,
    attempt: (wanted) => {
      const view = missions.attempt(wanted)
      if (view?.id !== retest) return view
      return { ...view, cases: view.cases.filter((item) => item.spec.id !== 'CT-03') }
    },
  }
  const older = retestComparison(desk, retest)?.cases.find((item) => item.caseId === 'RV-01')
  assert.equal(older?.verdict, 'not-comparable')
  assert.match(older.reason, /incompleta/)
  assert.equal(older.proof.caseId, 'RV-02')
})

test('a result lost together with its proof is missed by the number of executions', async (t) => {
  const { missions, id, folder } = await delivered(t, { challenge: () => answer(larger) })
  for (const caseId of ['CT-02', 'RV-01']) {
    change(folder, 'proofs/proofs.db', noProofs, id, caseId)
    // Without the proof the results still sustain the case.
    assert.doesNotMatch(delivery(missions, id).blockers.join(), new RegExp(caseId))
    change(folder, 'missions.db', repetition, id, caseId)
    assert.match(delivery(missions, id).blockers.join(), new RegExp(caseId))
  }
})

test('a retest that lost its own executions does not show a correction', async (t) => {
  const { missions, retest, folder } = await pair(t)
  change(folder, 'missions.db', repetition, retest, 'CT-02')
  const view = delivery(missions, retest)
  assert.equal(view.verdict, 'unknown')
  assert.doesNotMatch(view.headline, /agora passou/)
  await refuseAfterSaving(missions, retest)
})

test('a changed proof of the investigation itself blocks its export', async (t) => {
  const { missions, id, folder } = await delivered(t)
  const sql =
    "UPDATE proofs SET body=replace(body,'estorno: 2','estorno: 1') WHERE attempt=? AND caseId=?"
  change(folder, 'proofs/proofs.db', sql, id, 'CT-02')
  assert.equal(delivery(missions, id).verdict, 'unknown')
  await refuseAfterSaving(missions, id)
})

test('losing only the media takes no conclusion away', async (t) => {
  const { missions, id, retest } = await pair(t)
  for (const attempt of [id, retest]) missions.proofs?.discard(attempt)
  for (const attempt of [id, retest]) {
    const view = delivery(missions, attempt)
    assert.deepEqual(view.blockers, [])
    await exportDelivery(missions, attempt, 'summary', view.digest)
  }
  assert.equal(delivery(missions, id).verdict, 'failed')
  assert.equal(retestComparison(missions, retest)?.comparable, true)
})

test('an investigation that still runs is not called incomplete', async (t) => {
  const { missions, id, folder } = await delivered(t)
  change(folder, 'missions.db', removal['every repetition'], id, 'CT-02')
  // The same records in the middle of the execution, when a result is still on its way.
  const desk: DeliveryDesk = {
    catalog: missions.catalog,
    proofs: missions.proofs,
    attempt: (wanted) => {
      const found = missions.attempt(wanted)
      return found && { ...found, status: 'running' }
    },
  }
  assert.deepEqual(deliveryView(desk, id)?.blockers, [
    'Espere a investigação terminar para exportar.',
  ])
})
