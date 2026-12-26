import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'

import { catalog } from '../../src/modules/axiom/missions/catalog.js'
import {
  editProposal,
  exportProposal,
  proposalOptions,
  proposalsOf,
  propose,
  rerunRegression,
  reviewProposal,
} from '../../src/modules/axiom/proofs/delivery.js'
import { readRegression } from '../../src/modules/axiom/proofs/delivery/regression.js'
import { single } from '../support/agents.js'
import { delivered, delivery } from '../support/axiom-deliveries.js'

const accept = (digest: string) => ({ decision: 'accepted', digest, note: '' }) as const

test('a confirmed failure becomes a test that fails and passes where it should', async (t) => {
  const { missions, id } = await delivered(t)
  const bases = () => [missions.installation('A'), missions.installation('B')]
  const before = bases()
  const proposal = propose(missions, id, 'CT-02', 'regression')
  assert.equal(proposal.state, 'pending')
  assert.throws(
    () => reviewProposal(missions, proposal.id, accept(proposal.digest)),
    /Execute o teste antes/,
  )

  const ran = await rerunRegression(missions, proposal.id)
  assert.deepEqual(
    ran.runs.map(({ version, wanted, status }) => [version, wanted, status]),
    [
      ['4.18.2', 'failed', 'failed'],
      ['4.18.3', 'passed', 'passed'],
    ],
  )
  assert.deepEqual(ran.blockers, [])
  assert.deepEqual(bases(), before)
  assert.deepEqual(readdirSync(missions.proofs?.area('deliveries') ?? ''), [])
  // The decision covers the runs, so an older reading is refused.
  assert.throws(() => reviewProposal(missions, proposal.id, accept(proposal.digest)), /mudou/)
  const accepted = reviewProposal(missions, proposal.id, accept(ran.digest))
  assert.equal(accepted.state, 'accepted')
  assert.throws(() => reviewProposal(missions, proposal.id, accept(accepted.digest)), /decidida/)
  await assert.rejects(rerunRegression(missions, proposal.id), /decidida/)
})

test('the exported test is data that can be read again, and nothing else is accepted', async (t) => {
  const { missions, id } = await delivered(t)
  const proposal = propose(missions, id, 'CT-02', 'regression')
  const file = exportProposal(missions, proposal.id)
  const exported = JSON.parse(file.body.toString()) as Record<string, unknown>
  assert.equal(exported['state'], 'pending')
  const content = JSON.stringify(exported['conteudo'])
  assert.equal(readRegression(content).program?.steps.length, 2)
  assert.throws(() => readRegression(content.replace('cancel-sale', 'run-script')))
  assert.throws(() => readRegression(content.replace('axiom.regressao/1', 'outro')))
})

test('only a repeated conclusion may become a proposal', async (t) => {
  const { missions, id } = await delivered(t)
  const options = proposalOptions(missions, id)
  assert.ok(options.regression.some((item) => item.caseId === 'CT-02'))
  // It passed once, so there is no second execution to confirm it.
  assert.ok(!options.regression.some((item) => item.caseId === 'CT-01'))
  assert.throws(() => propose(missions, id, 'CT-01', 'regression'), /duas execuções iguais/)
  assert.throws(() => propose(missions, id, 'CT-99', 'library'), /duas execuções iguais/)
})

test('a difference that the rules do not back stays visible and is never proposed', async (t) => {
  // The product keeps one receipt for each one sent, so nobody may ask for nine.
  const wrong = { ...single, checks: [{ check: 'receipt-count', sale: 'venda1', expected: 9 }] }
  const { missions, id } = await delivered(t, {
    challenge: () => ({ summary: 'Pedido sem regra.', cases: [wrong] }),
  })
  const view = delivery(missions, id)
  const found = view.cases.find((item) => item.id === 'RV-01')
  assert.match(
    found?.result ?? '',
    /^Sem conclusão: Os valores foram diferentes nas duas execuções\. .*o que as regras pedem$/,
  )
  assert.match(view.text, /RV-01: .*não sustenta conclusão/)
  const { regression, library } = proposalOptions(missions, id)
  assert.ok([...regression, ...library].every((item) => item.caseId !== 'RV-01'))
  assert.throws(() => propose(missions, id, 'RV-01', 'regression'), /duas execuções iguais/)
})

test('a suggestion for the library keeps the approved rule and waits for a person', async (t) => {
  const { missions, id } = await delivered(t)
  const rules = JSON.stringify(catalog.rules('4521'))
  const first = propose(missions, id, 'CT-02', 'library')
  assert.match(first.text, /A regra FIN-018 continua como está/)
  assert.equal(propose(missions, id, 'CT-02', 'library').id, first.id)
  const edited = editProposal(missions, first.id, { text: 'Novo exemplo.', digest: first.digest })
  assert.throws(
    () => editProposal(missions, first.id, { text: 'x', digest: first.digest }),
    /mudou/,
  )
  const rejected = reviewProposal(missions, first.id, {
    decision: 'rejected',
    digest: edited.digest,
    note: 'Já existe.',
  })
  assert.equal(rejected.note, 'Já existe.')
  const second = propose(missions, id, 'CT-02', 'library')
  assert.notEqual(second.id, first.id)
  assert.equal(second.state, 'pending')
  assert.equal(proposalsOf(missions, id).length, 2)
  assert.equal(reviewProposal(missions, second.id, accept(second.digest)).state, 'accepted')
  assert.equal(JSON.stringify(catalog.rules('4521')), rules)
})

test('a proposal loses its support when the evidence changes', async (t) => {
  const { missions, id, folder } = await delivered(t)
  const proposal = propose(missions, id, 'CT-02', 'library')
  const lasting = propose(missions, id, 'CT-02', 'regression')
  const db = new DatabaseSync(join(folder, 'missions.db'))
  db.exec("UPDATE results SET digest='alterado'")
  db.close()
  assert.match(proposalsOf(missions, id)[0]?.blockers[0] ?? '', /não está mais confirmada/)
  assert.throws(
    () => reviewProposal(missions, proposal.id, accept(proposal.digest)),
    /não está mais confirmada/,
  )
  for (const { id: lost } of [proposal, lasting])
    assert.throws(() => exportProposal(missions, lost), /não está mais confirmada/)
  await assert.rejects(rerunRegression(missions, lasting.id), /não está mais confirmada/)
  assert.throws(() => exportProposal(missions, '../../missions'), /Não encontrei/)
})
