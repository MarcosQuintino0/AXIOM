/* A permanent test of a defect is only accepted after it passes on a version that fixed it. */
import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { AgentCase } from '../../src/modules/axiom/missions/agent-model.js'
import {
  exportProposal,
  proposalsOf,
  propose,
  rerunRegression,
  reviewProposal,
} from '../../src/modules/axiom/proofs/delivery.js'
import type { DeliveryDesk, Proposal } from '../../src/modules/axiom/proofs/delivery/model.js'
import { double, single } from '../support/agents.js'
import { delivered, delivery, retested } from '../support/axiom-deliveries.js'

const [create] = single.steps
assert.ok(create)
const answer = (...cases: AgentCase[]) => ({ summary: 'Casos.', cases })
/** A real defect of every version, which has nothing to do with the ticket. */
const side: AgentCase = {
  ...single,
  title: 'Busca em minúsculas',
  steps: [create, { action: 'edit-note', sale: 'venda1', note: 'Loja Sul' }],
  checks: [{ check: 'found-by-search', sale: 'venda1', text: 'loja sul', expected: true }],
}
const accept = (digest: string) => ({ decision: 'accepted', digest, note: '' }) as const
const runs = (proposal: Proposal) =>
  proposal.runs.map(({ version, wanted, status }) => [version, wanted, status])

test('a side failure of the fixed version is kept, and never accepted without a correction', async (t) => {
  let reviews = 0
  const { missions, id } = await delivered(t, {
    challenge: () => answer(reviews++ === 0 ? double : side),
  })
  const retest = await retested(missions, id)
  const found = delivery(missions, retest).cases.find((item) => item.id === 'RV-01')
  assert.equal(found?.standing, 'additional')

  const proposal = propose(missions, retest, 'RV-01', 'regression')
  const ran = await rerunRegression(missions, proposal.id)
  assert.deepEqual(runs(ran), [['4.18.3', 'failed', 'failed']])
  assert.match(ran.blockers.join(), /falha na versão 4\.18\.3.*não passou em uma versão corrigida/)
  assert.throws(
    () => reviewProposal(missions, proposal.id, accept(ran.digest)),
    /não passou em uma versão corrigida/,
  )
  // The suggestion stays, and it still leaves as a pending file.
  assert.equal(proposalsOf(missions, retest)[0]?.state, 'pending')
  const file = JSON.parse(exportProposal(missions, proposal.id).body.toString()) as object
  assert.equal('state' in file && file.state, 'pending')
  const rejected = { ...accept(ran.digest), decision: 'rejected' } as const
  assert.equal(reviewProposal(missions, proposal.id, rejected).state, 'rejected')
})

test('a proposal without a corrected version gets one when it is released', async (t) => {
  const { missions, id } = await delivered(t)
  // The same desk, before the correction existed.
  const before: DeliveryDesk = {
    proofs: missions.proofs,
    attempt: (wanted) => missions.attempt(wanted),
    catalog: { ...missions.catalog, fixedVersion: '4.18.2' },
  }
  const proposal = propose(before, id, 'CT-02', 'regression')
  const alone = await rerunRegression(before, proposal.id)
  assert.deepEqual(runs(alone), [['4.18.2', 'failed', 'failed']])
  assert.throws(() => reviewProposal(before, proposal.id, accept(alone.digest)), /corrigida/)
  // The release alone proves nothing: the test has to run again.
  assert.throws(() => reviewProposal(missions, proposal.id, accept(alone.digest)), /corrigida/)
  const ran = await rerunRegression(missions, proposal.id)
  assert.deepEqual(runs(ran), [
    ['4.18.2', 'failed', 'failed'],
    ['4.18.3', 'passed', 'passed'],
  ])
  assert.equal(reviewProposal(missions, proposal.id, accept(ran.digest)).state, 'accepted')
})
