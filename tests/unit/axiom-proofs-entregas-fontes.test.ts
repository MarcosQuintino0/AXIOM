import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { exportDelivery } from '../../src/modules/axiom/proofs/delivery.js'
import { readZipped } from '../../src/modules/axiom/unzip.js'
import { agentBench, investigate } from '../support/agents.js'
import { delivered, delivery } from '../support/axiom-deliveries.js'
import { prepareImpactSources } from '../support/axiom-impact-sources.js'

test('the report names what the sources reach and never shows their code', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'axiom-entregas-fontes-'))
  t.after(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }))
  const impactProfile = prepareImpactSources(join(folder, 'colecao')).file
  const proofs = { product: 'mercado-demo', capture: undefined, impactProfile }
  const { missions } = await agentBench(t, {}, { proofs })
  const id = investigate(missions, 'moderate')
  await missions.idle()

  const view = delivery(missions, id)
  assert.ok(view.sources)
  assert.ok(view.sources.repositories.length > 0)
  assert.match(view.sources.reached.join('\n'), /alcança .* \(ligação (direta|indireta)\)/)
  assert.ok(view.sources.gaps.length > 0)

  const file = await exportDelivery(missions, id, 'word', view.digest)
  const [body = ''] = readZipped(file.body, 'word/document.xml')
  assert.match(body, /Lacunas das fontes/)
  assert.match(body, /ligação (direta|indireta)/)
  for (const text of [body, JSON.stringify(view)]) {
    assert.doesNotMatch(text, /Promise\.race|setTimeout|gateway\.enviar/)
    assert.ok(!text.includes(folder) && !text.includes(JSON.stringify(folder).slice(1, -1)))
  }
})

test('without authorized sources the report does not mention them', async (t) => {
  const { missions, id } = await delivered(t)
  const view = delivery(missions, id)
  assert.equal(view.sources, undefined)
  const file = await exportDelivery(missions, id, 'word', view.digest)
  assert.doesNotMatch(readZipped(file.body, 'word/document.xml')[0] ?? '', /Lacunas das fontes/)
})
