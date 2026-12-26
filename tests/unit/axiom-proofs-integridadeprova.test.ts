/* A retest is only worth what its origin still proves, and each link opens the right proof. */
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'

import type { AgentCase } from '../../src/modules/axiom/missions/agent-model.js'
import type { Missions } from '../../src/modules/axiom/missions/engine.js'
import { sha256 } from '../../src/modules/axiom/missions/store.js'
import {
  exportDelivery,
  exportProposal,
  proposalOptions,
  proposalsOf,
  propose,
  rerunRegression,
  resetDelivery,
  retestComparison,
  reviewProposal,
  saveDelivery,
} from '../../src/modules/axiom/proofs/delivery.js'
import { missionDelivery } from '../../src/modules/axiom/views/delivery.js'
import { Workspace } from '../../src/modules/axiom/workspace.js'
import { double, type Script, single } from '../support/agents.js'
import { delivered, delivery, retested } from '../support/axiom-deliveries.js'

const answer = (...cases: AgentCase[]) => ({ summary: 'Casos.', cases })
/** A second failure of the ticket, with another amount. */
const larger: AgentCase = {
  ...double,
  title: 'Dois cancelamentos de uma venda maior',
  steps: double.steps.map((step) =>
    step.action === 'create-sale' ? { ...step, cents: 32_000 } : step,
  ),
}

function change(folder: string, file: string, sql: string, ...values: string[]): void {
  const db = new DatabaseSync(join(folder, file))
  try {
    assert.ok(Number(db.prepare(sql).run(...values).changes) > 0, sql)
  } finally {
    db.close()
  }
}
const alterResult = (folder: string, attempt: string, caseId: string) =>
  change(
    folder,
    'missions.db',
    "UPDATE results SET evidence=replace(evidence,'estorno: 2','estorno: 1') WHERE attempt=? AND caseId=?",
    attempt,
    caseId,
  )

/** An investigation that failed and its retest on the fixed version. */
async function pair(t: TestContext, script: Script = {}) {
  const bench = await delivered(t, script)
  const retest = await retested(bench.missions, bench.id)
  return { ...bench, retest }
}
const save = (missions: Missions, id: string, text = delivery(missions, id).text) =>
  saveDelivery(missions, id, { text, attachments: [], digest: delivery(missions, id).digest })
const compared = (missions: Missions, id: string) => {
  const found = retestComparison(missions, id)
  assert.ok(found)
  return found
}

test('a saved correction stops being exportable when only its origin is altered', async (t) => {
  const { missions, id, retest, folder } = await pair(t)
  const saved = save(missions, retest)
  assert.match(saved.text, /agora passou, com o mesmo teste e dados novos: CT-02/)
  await exportDelivery(missions, retest, 'summary', saved.digest)
  alterResult(folder, id, 'CT-02')

  const view = delivery(missions, retest)
  assert.equal(view.outdated, true)
  assert.notEqual(view.digest, saved.digest)
  assert.equal(view.verdict, 'unknown')
  assert.match(view.blockers.join(), /CT-02 na investigação original.*4\.18\.2.*foi alterada/)
  assert.doesNotMatch(view.headline, /agora passou/)
  // The other tab still has the earlier page, and the new page is refused as well.
  for (const digest of [saved.digest, view.digest])
    for (const format of ['summary', 'word', 'pdf', 'zip'] as const)
      await assert.rejects(exportDelivery(missions, retest, format, digest), /mudou|foi alterada/)
  const stale = { text: 'Corrigido.', attachments: [], digest: saved.digest }
  assert.throws(() => saveDelivery(missions, retest, stale), /mudou desde/)
  assert.throws(() => resetDelivery(missions, retest, saved.digest), /mudou desde/)

  // Reading and saving again renews the review, and never the evidence that was lost.
  const again = save(missions, retest, 'Corrigido.')
  assert.equal(again.outdated, false)
  await assert.rejects(exportDelivery(missions, retest, 'summary', again.digest), /foi alterada/)
  const reset = resetDelivery(missions, retest, again.digest)
  assert.doesNotMatch(reset.text, /agora passou|achado adicional/i)
})

test('one altered failure of the origin takes every correction away', async (t) => {
  const { missions, id, retest, folder } = await pair(t, {
    plan: () => answer(single, double, larger),
    challenge: () => answer(double, larger),
  })
  const intact = compared(missions, retest)
  assert.equal(intact.comparable, true)
  assert.match(intact.summary, /agora passou.*: CT-02 e CT-03/)
  alterResult(folder, id, 'CT-02')
  const { cases, comparable, summary } = compared(missions, retest)
  assert.equal(comparable, false)
  // The reviewer repeated CT-02, and that repetition proves no correction by itself.
  assert.deepEqual(cases.map((item) => item.caseId).sort(), ['CT-01', 'CT-02', 'CT-03', 'RV-01'])
  assert.ok(cases.every((item) => item.verdict === 'not-comparable'))
  assert.match(summary, /não prova nenhuma correção/)
  assert.doesNotMatch(summary, /agora passou/)
})

test('a changed proof or a removed result of the origin blocks the retest too', async (t) => {
  for (const [file, sql] of [
    [
      'proofs/proofs.db',
      "UPDATE proofs SET body=replace(body,'estorno: 2','estorno: 1') WHERE attempt=? AND caseId=?",
    ],
    ['missions.db', 'DELETE FROM results WHERE attempt=? AND caseId=?'],
  ] as const) {
    const { missions, id, retest, folder } = await pair(t)
    const { digest } = delivery(missions, retest)
    change(folder, file, sql, id, 'CT-02')
    const view = delivery(missions, retest)
    assert.notEqual(view.digest, digest, file)
    assert.match(view.blockers.join(), /investigação original/, file)
    assert.equal(compared(missions, retest).comparable, false, file)
  }
})

test('proposals of a retest need an origin that was not altered', async (t) => {
  const { missions, id, retest, folder } = await pair(t)
  const regression = propose(missions, retest, 'CT-02', 'regression')
  propose(missions, retest, 'CT-02', 'library')
  assert.deepEqual((await rerunRegression(missions, regression.id)).blockers, [])
  alterResult(folder, id, 'CT-02')
  assert.deepEqual(proposalOptions(missions, retest), { regression: [], library: [] })
  assert.throws(() => propose(missions, retest, 'CT-02', 'library'), /investigação original/)
  const known = proposalsOf(missions, retest)
  assert.equal(known.length, 2)
  for (const { id: proposal, digest, blockers } of known) {
    assert.match(blockers.join(), /investigação original/)
    const accept = { decision: 'accepted', digest, note: '' } as const
    assert.throws(() => reviewProposal(missions, proposal, accept), /investigação original/)
    assert.throws(() => exportProposal(missions, proposal), /investigação original/)
  }
  await assert.rejects(rerunRegression(missions, regression.id), /investigação original/)
})

/** Write a draft as the earlier version did, with a basis that ignores the origin. */
function keepOldDraft(missions: Missions, id: string): void {
  const attempt = missions.attempt(id)
  assert.ok(attempt)
  const proofs = missions.proofs?.of(id) ?? []
  const cases = [...attempt.cases, ...(attempt.reviewCases ?? [])].map((view) => [
    view.spec.id,
    view.status,
    view.results.map(({ digest, role, round }) => [
      digest,
      proofs.find(
        (proof) =>
          proof.caseId === view.spec.id &&
          proof.role === role &&
          proof.round === round &&
          proof.evidenceDigest === digest,
      )?.id,
    ]),
  ])
  const { status, outcome, review, limits } = attempt
  const basis = sha256(JSON.stringify([id, status, outcome, review, limits, cases]))
  const body = JSON.stringify({ text: 'Texto antigo.', attachments: [], basis })
  missions.proofs?.keep('deliveries', `${id}.draft`, body)
}

test('an old draft of a retest asks for a new reading, and one of an investigation stays', async (t) => {
  const { missions, id, retest } = await pair(t)
  for (const attempt of [id, retest]) keepOldDraft(missions, attempt)
  assert.equal(delivery(missions, id).outdated, false)
  const view = delivery(missions, retest)
  assert.equal(view.text, 'Texto antigo.')
  assert.equal(view.outdated, true)
  await assert.rejects(exportDelivery(missions, retest, 'summary', view.digest), /Revise o texto/)
  const { digest } = save(missions, retest)
  await exportDelivery(missions, retest, 'summary', digest)
})

/** The delivery page, as the panel renders it. The missions close with it. */
async function pageOf(desk: Missions, folder: string, id: string): Promise<string> {
  const sources = { zoho: {}, ids: [], projects: [] }
  const profile = { product: 'Mercado Demo', base: '', scopes: [], sources }
  const options = { folder, demo: true, allowAssistant: false, delay: 0, desk }
  const space = new Workspace(profile, options)
  try {
    const params = new URLSearchParams()
    return missionDelivery({ space, key: 'csrf', id, view: 'mission-delivery', params, desk })
  } finally {
    await space.close()
  }
}

/** Leave a retest as the ones recorded before the findings of the reviewer entered the plan. */
function withoutFindings(folder: string, retest: string, caseIds: string[]): void {
  for (const caseId of caseIds) {
    const plan = `UPDATE plans SET body=json_remove(body, (SELECT fullkey FROM
      json_each(plans.body, '$.cases') WHERE json_extract(value, '$.id')=?)) WHERE attempt=?`
    change(folder, 'missions.db', plan, caseId, retest)
    for (const table of ['cases', 'results'])
      change(
        folder,
        'missions.db',
        `DELETE FROM ${table} WHERE attempt=? AND caseId=?`,
        retest,
        caseId,
      )
    const proofs = 'DELETE FROM proofs WHERE attempt=? AND caseId=?'
    change(folder, 'proofs/proofs.db', proofs, retest, caseId)
  }
}

test('a case of the reviewer opens its real counterpart, or the proof of the origin', async (t) => {
  let reviews = 0
  const { missions, id, retest, folder } = await pair(t, {
    challenge: () =>
      reviews++ === 0 ? answer(larger, { ...larger, basis: 'aceite-1' }) : answer(single, larger),
  })
  const repeated = compared(missions, retest)
  assert.equal(repeated.comparable, true)
  assert.deepEqual(
    repeated.cases.map(({ caseId, verdict, proof }) => [
      caseId,
      verdict,
      proof.attempt,
      proof.caseId,
    ]),
    [
      ['CT-02', 'fixed', retest, 'CT-02'],
      ['RV-01', 'fixed', retest, 'CT-03'],
      ['RV-02', 'fixed', retest, 'CT-04'],
      ['CT-01', 'kept', retest, 'CT-01'],
    ],
  )

  withoutFindings(folder, retest, ['CT-03', 'CT-04'])
  const { cases, summary, comparable } = compared(missions, retest)
  assert.equal(comparable, false)
  assert.deepEqual(
    cases.map(({ caseId, proof }) => [caseId, proof]),
    [
      ['CT-02', { attempt: retest, caseId: 'CT-02', version: '4.18.3' }],
      ['RV-01', { attempt: retest, caseId: 'RV-02', version: '4.18.3' }],
      ['RV-02', { attempt: id, caseId: 'RV-02', version: '4.18.2' }],
      ['CT-01', { attempt: retest, caseId: 'CT-01', version: '4.18.3' }],
    ],
  )
  assert.equal(cases[2]?.verdict, 'not-comparable')
  assert.match(summary, /não pôde ser comparado: RV-02 da versão 4\.18\.2/)

  const html = await pageOf(missions, folder, retest)
  const start = html.indexOf('id="retest"')
  const block = html.slice(start, html.indexOf('</section>', start))
  const links = [...block.matchAll(/view=mission-proof&amp;id=([\w-]+)&amp;case=([\w-]+)/g)]
  assert.deepEqual(
    links.map(([, attempt, caseId]) => [attempt, caseId]),
    cases.map(({ proof }) => [proof.attempt, proof.caseId]),
  )
  assert.match(block, /Abre a prova de RV-02 na versão 4\.18\.2/)
})
