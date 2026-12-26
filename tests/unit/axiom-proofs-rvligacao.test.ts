/* A finding of the reviewer keeps its link with the case of the plan that repeats it. */
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'

import type { AgentCase } from '../../src/modules/axiom/missions/agent-model.js'
import type { Missions } from '../../src/modules/axiom/missions/engine.js'
import {
  proposalsOf,
  propose,
  rerunRegression,
  reviewProposal,
} from '../../src/modules/axiom/proofs/delivery.js'
import { vaultOf } from '../../src/modules/axiom/proofs/delivery/material.js'
import {
  loadProposal,
  storeProposal,
} from '../../src/modules/axiom/proofs/delivery/proposal-store.js'
import { readRegression } from '../../src/modules/axiom/proofs/delivery/regression.js'
import { missionProof } from '../../src/modules/axiom/views/proof.js'
import { Workspace } from '../../src/modules/axiom/workspace.js'
import { double, single } from '../support/agents.js'
import { delivered, retested } from '../support/axiom-deliveries.js'

const answer = (...cases: AgentCase[]) => ({ summary: 'Casos.', cases })
const withCents = (item: AgentCase, title: string, cents: number): AgentCase => ({
  ...item,
  title,
  steps: item.steps.map((step) => (step.action === 'create-sale' ? { ...step, cents } : step)),
})
/** Found only by the reviewer of the origin. The retest repeats it as CT-03. */
const larger = withCents(double, 'Venda maior', 32_000)
/** The reviewer of the retest gives the number RV-01 to another test. */
const another = withCents(single, 'Outra venda', 47_000)

async function pair(t: TestContext) {
  let reviews = 0
  const bench = await delivered(t, {
    challenge: () => answer(reviews++ === 0 ? larger : another),
  })
  return { ...bench, retest: await retested(bench.missions, bench.id) }
}

const accept = (digest: string) => ({ decision: 'accepted', digest, note: '' }) as const
const wantedOf = (content: string) =>
  readRegression(content).versions.map(({ version, wanted }) => [version, wanted])

/** The comparison of each evidence page. The panel closes before the folder is removed. */
function comparisons(desk: Missions, folder: string, asked: [id: string, caseId: string][]) {
  const profile = {
    product: 'Mercado Demo',
    base: '',
    scopes: [],
    sources: { zoho: {}, ids: [], projects: [] },
  }
  const options = { folder, demo: true, allowAssistant: false, delay: 0, desk }
  const space = new Workspace(profile, options)
  try {
    return asked.map(([id, caseId]) => {
      const params = new URLSearchParams({ case: caseId })
      const html = missionProof({ space, key: 'csrf', id, view: 'mission-proof', params, desk })
      assert.match(html, /id="steps"/)
      const start = html.indexOf('id="comparison"')
      return start < 0 ? '' : html.slice(start, html.indexOf('</section>', start))
    })
  } finally {
    space.close()
  }
}
const linked = (block: string) =>
  [...block.matchAll(/view=mission-proof&amp;id=([\w-]+)&amp;case=([\w-]+)/g)].map(
    ([, attempt, caseId]) => [attempt, caseId],
  )

test('the test of a finding has to fail where the reviewer saw it', async (t) => {
  const { missions, retest } = await pair(t)
  assert.equal(
    missions.attempt(retest)?.cases.find((item) => item.spec.id === 'CT-03')?.status,
    'passed',
  )
  const proposal = propose(missions, retest, 'CT-03', 'regression')
  const both = [
    ['4.18.2', 'failed'],
    ['4.18.3', 'passed'],
  ]
  assert.deepEqual(wantedOf(proposal.content), both)
  const ran = await rerunRegression(missions, proposal.id)
  assert.deepEqual(
    ran.runs.map((run) => [run.version, run.status]),
    both,
  )
  assert.deepEqual(ran.blockers, [])
  assert.equal(reviewProposal(missions, ran.id, accept(ran.digest)).state, 'accepted')
})

test('a test that never failed in the origin is not told to fail there', async (t) => {
  const { missions, retest } = await pair(t)
  const { content } = propose(missions, retest, 'CT-01', 'regression')
  assert.deepEqual(wantedOf(content), [['4.18.3', 'passed']])
})

test('an older proposal that only ran where it passes has to run again', async (t) => {
  const { missions, retest } = await pair(t)
  const { id } = propose(missions, retest, 'CT-03', 'regression')
  await rerunRegression(missions, id)
  const stored = loadProposal(vaultOf(missions), id)
  assert.ok(stored)
  // Before the link existed, the version of the origin was never asked for.
  const runs = stored.runs.filter((run) => run.wanted === 'passed')
  storeProposal(vaultOf(missions), { ...stored, runs })
  const [old] = proposalsOf(missions, retest)
  assert.equal(old?.runs.length, 1)
  assert.match(old.blockers.join(' '), /não foi executado na versão 4\.18\.2/)
  assert.throws(() => reviewProposal(missions, id, accept(old.digest)), /Execute de novo/)
  assert.deepEqual((await rerunRegression(missions, id)).blockers, [])
})

test('the finding and its repetition open side by side in both ways', async (t) => {
  const { missions, id, retest, folder } = await pair(t)
  const [after = '', before = '', plannedAfter = '', plannedBefore = ''] = comparisons(
    missions,
    folder,
    [
      [retest, 'CT-03'],
      [id, 'RV-01'],
      [retest, 'CT-02'],
      [id, 'CT-02'],
    ],
  )
  assert.deepEqual(linked(after), [[id, 'RV-01']])
  assert.deepEqual(linked(before), [[retest, 'CT-03']])
  for (const block of [before, after]) {
    assert.match(block, /Antes · RV-01 · versão 4\.18\.2/)
    assert.match(block, /Reteste · CT-03 · versão 4\.18\.3/)
  }
  // A planned case keeps its number, and the page does not repeat it.
  assert.deepEqual(linked(plannedAfter), [[id, 'CT-02']])
  assert.deepEqual(linked(plannedBefore), [[retest, 'CT-02']])
  assert.match(plannedBefore, /Antes · versão 4\.18\.2/)
})

test('an equal number with another test is never a pair', async (t) => {
  const { missions, id, retest, folder } = await pair(t)
  const numbers = (attempt: string) =>
    missions.attempt(attempt)?.reviewCases?.map((item) => [item.spec.id, item.spec.title])
  assert.deepEqual(numbers(id), [['RV-01', larger.title]])
  assert.deepEqual(numbers(retest), [['RV-01', another.title]])
  assert.deepEqual(comparisons(missions, folder, [[retest, 'RV-01']]), [''])
})
