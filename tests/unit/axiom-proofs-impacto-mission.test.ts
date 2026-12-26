import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'

import type { Missions } from '../../src/modules/axiom/missions/engine.js'
import { readDossier } from '../../src/modules/axiom/proofs/impact.js'
import { agentBench, investigate } from '../support/agents.js'
import { prepareImpactSources } from '../support/axiom-impact-sources.js'
import { begin, view } from '../support/missions.js'

function profileOf(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-impact-'))
  t.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }))
  return prepareImpactSources(join(folder, 'colecao')).file
}
const options = (impactProfile?: string) => ({
  proofs: { product: 'mercado-demo', capture: undefined, impactProfile },
})
const told = (missions: Missions, id: string) =>
  view(missions, id).events.filter((event) => event.source === 'Fontes locais')

test('real agents receive the same bounded signals and the mission records the source', async (t) => {
  const { missions, calls } = await agentBench(t, {}, options(profileOf(t)))
  const id = investigate(missions, 'moderate')
  await missions.idle()

  const attempt = view(missions, id)
  assert.equal(attempt.outcome, 'failed')
  assert.equal(attempt.impact?.score !== undefined, true, 'the score of the engine is kept')
  assert.equal(told(missions, id).length, 1)
  const reading = missions.proofs && readDossier(missions.proofs, id)
  assert.equal(reading?.state, 'kept')
  assert.equal(reading.dossier.attempt, id)
  assert.equal(reading.dossier.version, attempt.version)

  const received = calls.map((call) => JSON.stringify(call.data['sinaisDasFontes']))
  assert.equal(received.length, 5)
  assert.equal(new Set(received).size, 1)
  assert.match(received[0] ?? '', /estorno\.ts/)
  for (const call of calls) {
    assert.doesNotMatch(call.context, /Promise\.race|setTimeout|gateway\.enviar/)
    assert.doesNotMatch(call.system, /sinaisDasFontes/, 'the instructions did not change')
  }
})

test('the simulation also keeps the sources, and its plan stays the one of the catalog', async (t) => {
  const { missions } = await agentBench(t, {}, options(profileOf(t)))
  const id = begin(missions)
  await missions.idle()
  assert.equal(told(missions, id).length, 1)
  assert.deepEqual(
    view(missions, id).plans.map((plan) => plan.cases.length),
    [5, 6],
  )
  assert.ok(missions.proofs && readDossier(missions.proofs, id))
})

test('proofs without a profile leave the mission and the context of the agents as before', async (t) => {
  const { missions, calls } = await agentBench(t, {}, options())
  const id = investigate(missions, 'light')
  await missions.idle()
  assert.deepEqual(told(missions, id), [])
  assert.equal(missions.proofs && readDossier(missions.proofs, id), undefined)
  for (const call of calls) assert.ok(!('sinaisDasFontes' in call.data))
})

test('an unreadable profile is told and never stops the investigation', async (t) => {
  const { missions, calls } = await agentBench(t, {}, options(join(tmpdir(), 'axiom-nada.json')))
  const id = investigate(missions, 'light')
  await missions.idle()
  assert.equal(view(missions, id).outcome, 'failed')
  assert.match(told(missions, id)[0]?.text ?? '', /sem análise/)
  for (const call of calls) assert.ok(!('sinaisDasFontes' in call.data))
})
